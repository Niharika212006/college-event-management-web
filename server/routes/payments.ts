import crypto from 'node:crypto'
import { Router } from 'express'
import { getDb } from '../db.js'
import { requireAuth, requireRole } from '../auth.js'
import { generateTicketCode, signTicket } from '../qr.js'

const router = Router()

function genTxRef(): string {
  return `PAY-${crypto.randomBytes(3).toString('hex').toUpperCase()}-${Date.now().toString(36).toUpperCase().slice(-4)}`
}

function luhnCheck(digits: string): boolean {
  let sum = 0
  let alt = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i])
    if (alt) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    alt = !alt
  }
  return sum % 10 === 0
}

router.get('/config', (_req, res) => {
  const db = getDb()
  const promos = db
    .prepare('SELECT code, discount_percent AS discountPercent, description FROM promo_codes WHERE active = 1')
    .all()

  res.json({
    stripeEnabled: Boolean(process.env.STRIPE_SECRET_KEY),
    campusPayEnabled: true,
    currency: 'INR',
    promos,
  })
})

router.post('/validate-promo', requireAuth, (req, res) => {
  const { code, eventId } = req.body ?? {}
  if (typeof code !== 'string' || !code.trim()) {
    res.status(400).json({ error: 'Enter a promo code.' })
    return
  }

  const db = getDb()
  const promo = db
    .prepare(
      `SELECT id, code, discount_percent, description, max_uses, used_count, active
       FROM promo_codes WHERE UPPER(code) = UPPER(?)`
    )
    .get(code.trim()) as
    | {
        id: number
        code: string
        discount_percent: number
        description: string
        max_uses: number
        used_count: number
        active: number
      }
    | undefined

  if (!promo || !promo.active || promo.used_count >= promo.max_uses) {
    res.status(404).json({ error: 'Promo code is invalid or expired.' })
    return
  }

  let subtotalCents = 0
  if (eventId) {
    const ev = db.prepare('SELECT fee_cents FROM events WHERE id = ?').get(Number(eventId)) as
      | { fee_cents: number }
      | undefined
    subtotalCents = ev?.fee_cents ?? 0
  }

  const discountCents = Math.round((subtotalCents * promo.discount_percent) / 100)
  const finalCents = Math.max(0, subtotalCents - discountCents)

  res.json({
    valid: true,
    code: promo.code,
    discountPercent: promo.discount_percent,
    description: promo.description,
    subtotalCents,
    discountCents,
    finalCents,
  })
})

router.post('/create-checkout', requireAuth, async (req, res) => {
  const { eventId, promoCode, teamName, teamMembers, notes, provider = 'campuspay', originUrl } =
    req.body ?? {}
  const parsedEventId = Number(eventId)
  if (!Number.isFinite(parsedEventId)) {
    res.status(400).json({ error: 'Valid eventId is required.' })
    return
  }

  const db = getDb()
  const event = db
    .prepare(
      `SELECT id, title, status, capacity, fee_cents, end_at, is_team_event, min_team_size, max_team_size
       FROM events WHERE id = ?`
    )
    .get(parsedEventId) as
    | {
        id: number
        title: string
        status: string
        capacity: number
        fee_cents: number
        end_at: string
        is_team_event: number
        min_team_size: number
        max_team_size: number
      }
    | undefined

  if (!event) {
    res.status(404).json({ error: 'Event not found.' })
    return
  }
  if (event.status !== 'approved' || new Date(event.end_at) < new Date()) {
    res.status(400).json({ error: 'Registration is not open for this event.' })
    return
  }

  const existing = db
    .prepare("SELECT id FROM registrations WHERE event_id = ? AND user_id = ? AND status != 'cancelled'")
    .get(parsedEventId, req.user!.id)
  if (existing) {
    res.status(409).json({ error: 'You are already registered for this event.' })
    return
  }

  const confirmed = db
    .prepare("SELECT COUNT(*) AS count FROM registrations WHERE event_id = ? AND status = 'confirmed'")
    .get(parsedEventId) as { count: number }

  if (confirmed.count >= event.capacity) {
    res.status(409).json({
      error: 'Event is currently full. Join the free waitlist instead — payment only applies when a seat is confirmed.',
      waitlistOnly: true,
    })
    return
  }

  const membersList = Array.isArray(teamMembers)
    ? teamMembers.map((m) => String(m).trim()).filter(Boolean)
    : []
  const cleanTeamName = typeof teamName === 'string' ? teamName.trim() : ''

  if (event.is_team_event) {
    if (!cleanTeamName) {
      res.status(400).json({ error: 'Team name is required for this event.' })
      return
    }
    if (membersList.length < event.min_team_size || membersList.length > event.max_team_size) {
      res.status(400).json({
        error: `Team size must be between ${event.min_team_size} and ${event.max_team_size} members.`,
      })
      return
    }
  }

  let discountCents = 0
  let appliedPromo = ''
  if (typeof promoCode === 'string' && promoCode.trim()) {
    const promo = db
      .prepare(
        `SELECT code, discount_percent, active, used_count, max_uses
         FROM promo_codes WHERE UPPER(code) = UPPER(?)`
      )
      .get(promoCode.trim()) as
      | { code: string; discount_percent: number; active: number; used_count: number; max_uses: number }
      | undefined

    if (!promo || !promo.active || promo.used_count >= promo.max_uses) {
      res.status(400).json({ error: 'Invalid or expired promo code.' })
      return
    }
    appliedPromo = promo.code
    discountCents = Math.round((event.fee_cents * promo.discount_percent) / 100)
  }

  const finalCents = Math.max(0, event.fee_cents - discountCents)
  const txRef = genTxRef()

  // 100% discounted or free -> confirm immediately
  if (finalCents === 0) {
    const regId = finalizePaidRegistration(db, {
      eventId: parsedEventId,
      eventTitle: event.title,
      eventCapacity: event.capacity,
      userId: req.user!.id,
      teamName: cleanTeamName,
      teamMembers: membersList,
      notes: typeof notes === 'string' ? notes.trim() : '',
      provider: 'campuspay',
      paymentMethod: appliedPromo ? 'promo_waiver' : 'free',
      txRef,
      subtotalCents: event.fee_cents,
      discountCents,
      amountCents: 0,
      promoCode: appliedPromo,
      cardLast4: '',
      stripeSessionId: '',
    })

    res.status(201).json({
      mode: 'instant',
      registration: regId,
      transactionRef: txRef,
      message: 'Registration confirmed with promo waiver!',
    })
    return
  }

  const insertPay = db.prepare(
    `INSERT INTO payments (
      event_id, user_id, provider, transaction_ref, payment_method,
      subtotal_cents, discount_cents, amount_cents, promo_code, currency, status,
      team_name, team_members_json, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'INR', 'pending', ?, ?, ?)`
  )

  // Live Stripe Checkout when configured and requested
  const stripeKey = process.env.STRIPE_SECRET_KEY
  if (provider === 'stripe' && stripeKey) {
    const baseReturn = typeof originUrl === 'string' && originUrl.startsWith('http')
      ? originUrl.replace(/\/$/, '')
      : `${req.protocol}://${req.get('host')}`

    const form = new URLSearchParams()
    form.set('mode', 'payment')
    form.set('success_url', `${baseReturn}/?stripe_session_id={CHECKOUT_SESSION_ID}`)
    form.set('cancel_url', `${baseReturn}/?stripe_cancelled=1`)
    form.set('line_items[0][price_data][currency]', 'inr')
    form.set('line_items[0][price_data][unit_amount]', String(finalCents))
    form.set('line_items[0][price_data][product_data][name]', `${event.title} Pass`)
    form.set('line_items[0][quantity]', '1')
    form.set('client_reference_id', txRef)

    const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    })

    const stripeJson = (await stripeRes.json()) as { id?: string; url?: string; error?: { message?: string } }
    if (!stripeRes.ok || !stripeJson.id || !stripeJson.url) {
      res.status(502).json({
        error: stripeJson.error?.message || 'Stripe Checkout session creation failed.',
      })
      return
    }

    const payRes = insertPay.run(
      parsedEventId,
      req.user!.id,
      'stripe',
      txRef,
      'stripe_checkout',
      event.fee_cents,
      discountCents,
      finalCents,
      appliedPromo,
      cleanTeamName,
      JSON.stringify(membersList),
      typeof notes === 'string' ? notes.trim() : ''
    )
    db.prepare('UPDATE payments SET stripe_session_id = ? WHERE id = ?').run(
      stripeJson.id,
      Number(payRes.lastInsertRowid)
    )

    res.status(201).json({
      mode: 'stripe',
      checkoutUrl: stripeJson.url,
      paymentId: Number(payRes.lastInsertRowid),
      transactionRef: txRef,
    })
    return
  }

  // CampusPay Built-in Gateway (works 100% locally & on every deployment)
  const payRes = insertPay.run(
    parsedEventId,
    req.user!.id,
    'campuspay',
    txRef,
    'card',
    event.fee_cents,
    discountCents,
    finalCents,
    appliedPromo,
    cleanTeamName,
    JSON.stringify(membersList),
    typeof notes === 'string' ? notes.trim() : ''
  )

  res.status(201).json({
    mode: 'campuspay',
    payment: {
      id: Number(payRes.lastInsertRowid),
      transactionRef: txRef,
      eventId: parsedEventId,
      eventTitle: event.title,
      subtotalCents: event.fee_cents,
      discountCents,
      amountCents: finalCents,
      promoCode: appliedPromo,
      currency: 'INR',
    },
  })
})

router.post('/complete', requireAuth, (req, res) => {
  const { paymentId, paymentMethod = 'card', cardNumber, cardExpiry, cardCvc, upiId, bankName } =
    req.body ?? {}
  const id = Number(paymentId)
  if (!Number.isFinite(id)) {
    res.status(400).json({ error: 'Valid paymentId is required.' })
    return
  }

  let cardLast4 = ''
  if (paymentMethod === 'card') {
    const digits = String(cardNumber || '').replace(/\D/g, '')
    if (digits.length < 13 || digits.length > 19 || !luhnCheck(digits)) {
      res.status(400).json({ error: 'Enter a valid payment card number.' })
      return
    }
    const exp = String(cardExpiry || '').trim()
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(exp)) {
      res.status(400).json({ error: 'Enter expiry in MM/YY format.' })
      return
    }
    const cvc = String(cardCvc || '').trim()
    if (!/^\d{3,4}$/.test(cvc)) {
      res.status(400).json({ error: 'Enter a valid 3 or 4 digit security code.' })
      return
    }
    cardLast4 = digits.slice(-4)
  } else if (paymentMethod === 'upi') {
    if (typeof upiId !== 'string' || !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upiId.trim())) {
      res.status(400).json({ error: 'Enter a valid UPI ID (e.g. student@okaxis).' })
      return
    }
    cardLast4 = 'UPI'
  } else if (paymentMethod === 'netbanking') {
    if (typeof bankName !== 'string' || !bankName.trim()) {
      res.status(400).json({ error: 'Select your bank for NetBanking.' })
      return
    }
    cardLast4 = bankName.trim().slice(0, 12).toUpperCase()
  } else if (paymentMethod === 'campus_wallet') {
    cardLast4 = 'WALLET'
  } else {
    res.status(400).json({ error: 'Unsupported payment method.' })
    return
  }

  const db = getDb()
  const pay = db
    .prepare(
      `SELECT p.*, e.title AS event_title, e.capacity AS event_capacity
       FROM payments p
       JOIN events e ON e.id = p.event_id
       WHERE p.id = ? AND p.user_id = ?`
    )
    .get(id, req.user!.id) as
    | {
        id: number
        event_id: number
        user_id: number
        transaction_ref: string
        subtotal_cents: number
        discount_cents: number
        amount_cents: number
        promo_code: string
        status: string
        team_name: string
        team_members_json: string
        notes: string
        event_title: string
        event_capacity: number
      }
    | undefined

  if (!pay) {
    res.status(404).json({ error: 'Payment session not found.' })
    return
  }
  if (pay.status === 'paid') {
    res.status(409).json({ error: 'This payment has already been completed.' })
    return
  }

  const reg = finalizeExistingPayment(db, pay, paymentMethod, cardLast4)
  res.json({
    paid: true,
    transactionRef: pay.transaction_ref,
    registration: reg,
  })
})

router.post('/verify-stripe', requireAuth, async (req, res) => {
  const { sessionId } = req.body ?? {}
  const stripeKey = process.env.STRIPE_SECRET_KEY
  if (!stripeKey || typeof sessionId !== 'string' || !sessionId) {
    res.status(400).json({ error: 'Stripe verification unavailable.' })
    return
  }

  const stripeRes = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    headers: { Authorization: `Bearer ${stripeKey}` },
  })
  const session = (await stripeRes.json()) as { payment_status?: string; id?: string }
  if (!stripeRes.ok || session.payment_status !== 'paid') {
    res.status(400).json({ error: 'Stripe payment has not been completed.' })
    return
  }

  const db = getDb()
  const pay = db
    .prepare(
      `SELECT p.*, e.title AS event_title, e.capacity AS event_capacity
       FROM payments p
       JOIN events e ON e.id = p.event_id
       WHERE p.stripe_session_id = ? AND p.user_id = ?`
    )
    .get(sessionId, req.user!.id) as
    | {
        id: number
        event_id: number
        user_id: number
        transaction_ref: string
        subtotal_cents: number
        discount_cents: number
        amount_cents: number
        promo_code: string
        status: string
        team_name: string
        team_members_json: string
        notes: string
        event_title: string
        event_capacity: number
      }
    | undefined

  if (!pay) {
    res.status(404).json({ error: 'Matching payment record not found.' })
    return
  }
  if (pay.status === 'paid') {
    res.json({ paid: true, alreadyProcessed: true })
    return
  }

  const reg = finalizeExistingPayment(db, pay, 'stripe_checkout', 'CARD')
  res.json({ paid: true, registration: reg })
})

router.get('/mine', requireAuth, (req, res) => {
  const db = getDb()
  const payments = db
    .prepare(
      `SELECT
        p.id, p.registration_id AS registrationId, p.event_id AS eventId,
        p.provider, p.transaction_ref AS transactionRef, p.payment_method AS paymentMethod,
        p.subtotal_cents AS subtotalCents, p.discount_cents AS discountCents,
        p.amount_cents AS amountCents, p.promo_code AS promoCode, p.currency,
        p.status, p.card_last4 AS cardLast4, p.paid_at AS paidAt, p.refunded_at AS refundedAt,
        p.created_at AS createdAt,
        e.title AS eventTitle, e.start_at AS startAt,
        r.ticket_code AS ticketCode
      FROM payments p
      JOIN events e ON e.id = p.event_id
      LEFT JOIN registrations r ON r.id = p.registration_id
      WHERE p.user_id = ?
      ORDER BY datetime(p.created_at) DESC, p.id DESC`
    )
    .all(req.user!.id)

  res.json({ payments })
})

router.get('/ledger', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const db = getDb()
  const isAdmin = req.user!.role === 'admin'
  const ledger = db
    .prepare(
      `SELECT
        p.id, p.transaction_ref AS transactionRef, p.payment_method AS paymentMethod,
        p.amount_cents AS amountCents, p.discount_cents AS discountCents, p.promo_code AS promoCode,
        p.status, p.paid_at AS paidAt, p.refunded_at AS refundedAt,
        e.title AS eventTitle, u.name AS attendeeName, u.email AS attendeeEmail
      FROM payments p
      JOIN events e ON e.id = p.event_id
      JOIN users u ON u.id = p.user_id
      ${isAdmin ? '' : 'WHERE e.organizer_id = ?'}
      ORDER BY datetime(p.created_at) DESC, p.id DESC
      LIMIT 100`
    )
    .all(...(isAdmin ? [] : [req.user!.id]))

  res.json({ ledger })
})

function finalizeExistingPayment(
  db: ReturnType<typeof getDb>,
  pay: {
    id: number
    event_id: number
    user_id: number
    transaction_ref: string
    amount_cents: number
    promo_code: string
    team_name: string
    team_members_json: string
    notes: string
    event_title: string
    event_capacity: number
  },
  paymentMethod: string,
  cardLast4: string
) {
  try {
    db.exec('BEGIN IMMEDIATE;')

    const confirmedCount = db
      .prepare("SELECT COUNT(*) AS count FROM registrations WHERE event_id = ? AND status = 'confirmed'")
      .get(pay.event_id) as { count: number }

    const regStatus: 'confirmed' | 'waitlisted' =
      confirmedCount.count < pay.event_capacity ? 'confirmed' : 'waitlisted'

    const ticketCode = generateTicketCode()
    const qrSignature = signTicket(ticketCode, pay.event_id, pay.user_id)

    const existing = db
      .prepare('SELECT id, status FROM registrations WHERE event_id = ? AND user_id = ?')
      .get(pay.event_id, pay.user_id) as { id: number; status: string } | undefined

    let regId: number
    if (existing && existing.status === 'cancelled') {
      db.prepare(
        `UPDATE registrations
         SET ticket_code = ?, qr_signature = ?, status = ?, team_name = ?, team_members_json = ?,
             notes = ?, checked_in_at = NULL, checked_in_by = NULL, created_at = datetime('now')
         WHERE id = ?`
      ).run(
        ticketCode,
        qrSignature,
        regStatus,
        pay.team_name,
        pay.team_members_json,
        pay.notes,
        existing.id
      )
      regId = existing.id
    } else {
      const ins = db
        .prepare(
          `INSERT INTO registrations (event_id, user_id, ticket_code, qr_signature, status, team_name, team_members_json, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          pay.event_id,
          pay.user_id,
          ticketCode,
          qrSignature,
          regStatus,
          pay.team_name,
          pay.team_members_json,
          pay.notes
        )
      regId = Number(ins.lastInsertRowid)
    }

    db.prepare(
      `UPDATE payments
       SET registration_id = ?, payment_method = ?, card_last4 = ?, status = 'paid', paid_at = datetime('now')
       WHERE id = ?`
    ).run(regId, paymentMethod, cardLast4, pay.id)

    if (pay.promo_code) {
      db.prepare('UPDATE promo_codes SET used_count = used_count + 1 WHERE UPPER(code) = UPPER(?)').run(
        pay.promo_code
      )
    }

    db.prepare(
      `INSERT INTO notifications (user_id, title, message, type, link_event_id)
       VALUES (?, ?, ?, 'ticket', ?)`
    ).run(
      pay.user_id,
      `Payment Confirmed: ${pay.event_title}`,
      `Receipt ${pay.transaction_ref} (₹${(pay.amount_cents / 100).toFixed(2)}) · QR Pass ${ticketCode} is active.`,
      pay.event_id
    )

    db.exec('COMMIT;')
    return { id: regId, eventId: pay.event_id, ticketCode, status: regStatus }
  } catch (err) {
    try {
      db.exec('ROLLBACK;')
    } catch {
      // ignore
    }
    throw err
  }
}

function finalizePaidRegistration(
  db: ReturnType<typeof getDb>,
  opts: {
    eventId: number
    eventTitle: string
    eventCapacity: number
    userId: number
    teamName: string
    teamMembers: string[]
    notes: string
    provider: 'campuspay' | 'stripe'
    paymentMethod: string
    txRef: string
    subtotalCents: number
    discountCents: number
    amountCents: number
    promoCode: string
    cardLast4: string
    stripeSessionId: string
  }
) {
  try {
    db.exec('BEGIN IMMEDIATE;')

    const confirmedCount = db
      .prepare("SELECT COUNT(*) AS count FROM registrations WHERE event_id = ? AND status = 'confirmed'")
      .get(opts.eventId) as { count: number }

    const regStatus: 'confirmed' | 'waitlisted' =
      confirmedCount.count < opts.eventCapacity ? 'confirmed' : 'waitlisted'
    const ticketCode = generateTicketCode()
    const qrSignature = signTicket(ticketCode, opts.eventId, opts.userId)

    const existing = db
      .prepare('SELECT id, status FROM registrations WHERE event_id = ? AND user_id = ?')
      .get(opts.eventId, opts.userId) as { id: number; status: string } | undefined

    let regId: number
    if (existing && existing.status === 'cancelled') {
      db.prepare(
        `UPDATE registrations
         SET ticket_code = ?, qr_signature = ?, status = ?, team_name = ?, team_members_json = ?,
             notes = ?, checked_in_at = NULL, checked_in_by = NULL, created_at = datetime('now')
         WHERE id = ?`
      ).run(
        ticketCode,
        qrSignature,
        regStatus,
        opts.teamName,
        JSON.stringify(opts.teamMembers),
        opts.notes,
        existing.id
      )
      regId = existing.id
    } else {
      const ins = db
        .prepare(
          `INSERT INTO registrations (event_id, user_id, ticket_code, qr_signature, status, team_name, team_members_json, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          opts.eventId,
          opts.userId,
          ticketCode,
          qrSignature,
          regStatus,
          opts.teamName,
          JSON.stringify(opts.teamMembers),
          opts.notes
        )
      regId = Number(ins.lastInsertRowid)
    }

    db.prepare(
      `INSERT INTO payments (
        registration_id, event_id, user_id, provider, transaction_ref, payment_method,
        subtotal_cents, discount_cents, amount_cents, promo_code, currency, status,
        team_name, team_members_json, notes, card_last4, stripe_session_id, paid_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'INR', 'paid', ?, ?, ?, ?, ?, datetime('now'))`
    ).run(
      regId,
      opts.eventId,
      opts.userId,
      opts.provider,
      opts.txRef,
      opts.paymentMethod,
      opts.subtotalCents,
      opts.discountCents,
      opts.amountCents,
      opts.promoCode,
      opts.teamName,
      JSON.stringify(opts.teamMembers),
      opts.notes,
      opts.cardLast4,
      opts.stripeSessionId
    )

    if (opts.promoCode) {
      db.prepare('UPDATE promo_codes SET used_count = used_count + 1 WHERE UPPER(code) = UPPER(?)').run(
        opts.promoCode
      )
    }

    db.prepare(
      `INSERT INTO notifications (user_id, title, message, type, link_event_id)
       VALUES (?, ?, ?, 'ticket', ?)`
    ).run(
      opts.userId,
      `Pass Confirmed: ${opts.eventTitle}`,
      `QR Pass ${ticketCode} is active (Promo ${opts.promoCode} applied).`,
      opts.eventId
    )

    db.exec('COMMIT;')
    return { id: regId, eventId: opts.eventId, ticketCode, status: regStatus }
  } catch (err) {
    try {
      db.exec('ROLLBACK;')
    } catch {
      // ignore
    }
    throw err
  }
}

export default router
