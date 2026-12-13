import { Router } from 'express'
import { getDb } from '../db.js'
import { requireAuth, requireRole } from '../auth.js'
import { buildQrPayload, generateTicketCode, renderQrSvg, signTicket, verifyTicketSignature } from '../qr.js'

const router = Router()

router.get('/mine', requireAuth, (req, res) => {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT
        r.id, r.event_id AS eventId, r.ticket_code AS ticketCode, r.status,
        r.team_name AS teamName, r.team_members_json AS teamMembersJson,
        r.notes, r.checked_in_at AS checkedInAt, r.created_at AS createdAt,
        e.title AS eventTitle, e.category, e.start_at AS startAt, e.end_at AS endAt,
        e.banner_theme AS bannerTheme, e.certificate_enabled AS certificateEnabled,
        e.is_team_event AS isTeamEvent,
        v.name AS venueName, v.building AS venueBuilding,
        c.name AS clubName
      FROM registrations r
      JOIN events e ON e.id = r.event_id
      LEFT JOIN venues v ON v.id = e.venue_id
      LEFT JOIN clubs c ON c.id = e.club_id
      WHERE r.user_id = ? AND r.status != 'cancelled'
      ORDER BY datetime(e.start_at) ASC`
    )
    .all(req.user!.id)

  res.json({ registrations: rows })
})

router.post('/', requireAuth, (req, res) => {
  const { eventId, teamName, teamMembers, notes } = req.body ?? {}
  const parsedEventId = Number(eventId)
  if (!Number.isFinite(parsedEventId)) {
    res.status(400).json({ error: 'Valid eventId is required.' })
    return
  }

  const db = getDb()
  const event = db
    .prepare(
      `SELECT id, title, status, capacity, fee_cents, start_at, end_at, registration_deadline,
              is_team_event, min_team_size, max_team_size
       FROM events WHERE id = ?`
    )
    .get(parsedEventId) as
    | {
        id: number
        title: string
        status: string
        capacity: number
        fee_cents: number
        start_at: string
        end_at: string
        registration_deadline: string
        is_team_event: number
        min_team_size: number
        max_team_size: number
      }
    | undefined

  if (!event) {
    res.status(404).json({ error: 'Event not found.' })
    return
  }
  if (event.status !== 'approved') {
    res.status(400).json({ error: 'Registration is only open for approved events.' })
    return
  }
  if (new Date(event.end_at) < new Date()) {
    res.status(400).json({ error: 'This event has already ended.' })
    return
  }

  const membersList = Array.isArray(teamMembers)
    ? teamMembers.map((m) => String(m).trim()).filter(Boolean)
    : []
  const cleanTeamName = typeof teamName === 'string' ? teamName.trim() : ''

  if (event.is_team_event) {
    if (!cleanTeamName) {
      res.status(400).json({ error: 'Team name is required for this team event.' })
      return
    }
    if (membersList.length < event.min_team_size || membersList.length > event.max_team_size) {
      res.status(400).json({
        error: `Team size must be between ${event.min_team_size} and ${event.max_team_size} members.`,
      })
      return
    }
  }

  try {
    db.exec('BEGIN IMMEDIATE;')

    const existing = db
      .prepare('SELECT id, status FROM registrations WHERE event_id = ? AND user_id = ?')
      .get(parsedEventId, req.user!.id) as { id: number; status: string } | undefined

    if (existing && existing.status !== 'cancelled') {
      db.exec('ROLLBACK;')
      res.status(409).json({ error: 'You are already registered for this event.' })
      return
    }

    const countRow = db
      .prepare("SELECT COUNT(*) AS count FROM registrations WHERE event_id = ? AND status = 'confirmed'")
      .get(parsedEventId) as { count: number }

    if (event.fee_cents > 0 && countRow.count < event.capacity) {
      db.exec('ROLLBACK;')
      res.status(402).json({
        error: 'Payment required for this event. Use checkout to complete registration.',
        requiresPayment: true,
      })
      return
    }

    const assignedStatus: 'confirmed' | 'waitlisted' =
      countRow.count < event.capacity ? 'confirmed' : 'waitlisted'

    const ticketCode = generateTicketCode()
    const qrSignature = signTicket(ticketCode, parsedEventId, req.user!.id)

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
        assignedStatus,
        cleanTeamName,
        JSON.stringify(membersList),
        typeof notes === 'string' ? notes.trim().slice(0, 300) : '',
        existing.id
      )
      regId = existing.id
    } else {
      const insertRes = db
        .prepare(
          `INSERT INTO registrations (event_id, user_id, ticket_code, qr_signature, status, team_name, team_members_json, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          parsedEventId,
          req.user!.id,
          ticketCode,
          qrSignature,
          assignedStatus,
          cleanTeamName,
          JSON.stringify(membersList),
          typeof notes === 'string' ? notes.trim().slice(0, 300) : ''
        )
      regId = Number(insertRes.lastInsertRowid)
    }

    db.prepare(
      `INSERT INTO notifications (user_id, title, message, type, link_event_id)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      req.user!.id,
      assignedStatus === 'confirmed'
        ? `Confirmed: ${event.title}`
        : `Waitlisted: ${event.title}`,
      assignedStatus === 'confirmed'
        ? `Your digital QR pass (${ticketCode}) is ready in My Hub.`
        : `Event capacity is full. You are on the waitlist (${ticketCode}) and will be auto-promoted if a spot opens.`,
      'ticket',
      parsedEventId
    )

    db.exec('COMMIT;')

    res.status(201).json({
      registration: {
        id: regId,
        eventId: parsedEventId,
        ticketCode,
        status: assignedStatus,
      },
    })
  } catch (err) {
    try {
      db.exec('ROLLBACK;')
    } catch {
      // ignore rollback errors
    }
    throw err
  }
})

router.delete('/:id', requireAuth, (req, res) => {
  const regId = Number(req.params.id)
  const db = getDb()

  const reg = db
    .prepare(
      `SELECT r.id, r.event_id, r.user_id, r.status, e.title AS event_title, e.organizer_id
       FROM registrations r
       JOIN events e ON e.id = r.event_id
       WHERE r.id = ?`
    )
    .get(regId) as
    | {
        id: number
        event_id: number
        user_id: number
        status: string
        event_title: string
        organizer_id: number
      }
    | undefined

  if (!reg) {
    res.status(404).json({ error: 'Registration not found.' })
    return
  }

  const canCancel =
    reg.user_id === req.user!.id ||
    req.user!.role === 'admin' ||
    (req.user!.role === 'organizer' && reg.organizer_id === req.user!.id)

  if (!canCancel) {
    res.status(403).json({ error: 'Not authorized to cancel this registration.' })
    return
  }

  let promotedUserId: number | null = null

  try {
    db.exec('BEGIN IMMEDIATE;')

    db.prepare("UPDATE registrations SET status = 'cancelled' WHERE id = ?").run(regId)

    const paidTx = db
      .prepare("SELECT id, transaction_ref, amount_cents FROM payments WHERE registration_id = ? AND status = 'paid'")
      .get(regId) as { id: number; transaction_ref: string; amount_cents: number } | undefined

    if (paidTx) {
      db.prepare("UPDATE payments SET status = 'refunded', refunded_at = datetime('now') WHERE id = ?").run(
        paidTx.id
      )
      if (paidTx.amount_cents > 0) {
        db.prepare(
          `INSERT INTO notifications (user_id, title, message, type, link_event_id)
           VALUES (?, ?, ?, 'info', ?)`
        ).run(
          reg.user_id,
          `Refund Processed: ${reg.event_title}`,
          `₹${(paidTx.amount_cents / 100).toFixed(2)} for receipt ${paidTx.transaction_ref} has been marked refunded.`,
          reg.event_id
        )
      }
    }

    // Auto-promote oldest waitlisted registration if a confirmed seat was freed
    if (reg.status === 'confirmed') {
      const nextWaitlisted = db
        .prepare(
          `SELECT id, user_id, ticket_code
           FROM registrations
           WHERE event_id = ? AND status = 'waitlisted'
           ORDER BY datetime(created_at) ASC, id ASC
           LIMIT 1`
        )
        .get(reg.event_id) as { id: number; user_id: number; ticket_code: string } | undefined

      if (nextWaitlisted) {
        db.prepare("UPDATE registrations SET status = 'confirmed' WHERE id = ?").run(
          nextWaitlisted.id
        )
        promotedUserId = nextWaitlisted.user_id
        db.prepare(
          `INSERT INTO notifications (user_id, title, message, type, link_event_id)
           VALUES (?, ?, ?, ?, ?)`
        ).run(
          nextWaitlisted.user_id,
          `Spot Confirmed: ${reg.event_title}`,
          `Great news! You have been automatically promoted from the waitlist. Your pass ${nextWaitlisted.ticket_code} is active.`,
          'ticket',
          reg.event_id
        )
      }
    }

    db.exec('COMMIT;')
  } catch (err) {
    try {
      db.exec('ROLLBACK;')
    } catch {
      // ignore
    }
    throw err
  }

  res.json({ cancelled: true, promotedWaitlistUserId: promotedUserId })
})

router.get('/:id/ticket', requireAuth, async (req, res) => {
  const regId = Number(req.params.id)
  const db = getDb()

  const row = db
    .prepare(
      `SELECT
        r.*,
        u.name AS attendee_name, u.email AS attendee_email, u.department, u.roll_number,
        e.title AS event_title, e.category, e.start_at, e.end_at, e.organizer_id,
        e.banner_theme, e.certificate_enabled,
        v.name AS venue_name, v.building AS venue_building,
        c.name AS club_name
      FROM registrations r
      JOIN users u ON u.id = r.user_id
      JOIN events e ON e.id = r.event_id
      LEFT JOIN venues v ON v.id = e.venue_id
      LEFT JOIN clubs c ON c.id = e.club_id
      WHERE r.id = ?`
    )
    .get(regId) as Record<string, unknown> | undefined

  if (!row) {
    res.status(404).json({ error: 'Ticket not found.' })
    return
  }

  const isAllowed =
    Number(row.user_id) === req.user!.id ||
    req.user!.role === 'admin' ||
    (req.user!.role === 'organizer' && Number(row.organizer_id) === req.user!.id)

  if (!isAllowed) {
    res.status(403).json({ error: 'Not authorized to access this pass.' })
    return
  }

  const payload = buildQrPayload(
    String(row.ticket_code),
    Number(row.event_id),
    String(row.qr_signature)
  )
  const qrSvg = await renderQrSvg(payload)

  res.json({
    ticket: {
      id: row.id,
      ticketCode: row.ticket_code,
      status: row.status,
      attendeeName: row.attendee_name,
      attendeeEmail: row.attendee_email,
      department: row.department,
      rollNumber: row.roll_number,
      teamName: row.team_name,
      teamMembers: JSON.parse(String(row.team_members_json || '[]')),
      checkedInAt: row.checked_in_at,
      eventId: row.event_id,
      eventTitle: row.event_title,
      category: row.category,
      startAt: row.start_at,
      endAt: row.end_at,
      venueName: row.venue_name ?? 'TBA',
      venueBuilding: row.venue_building ?? '',
      clubName: row.club_name ?? 'CampusPulse',
      bannerTheme: row.banner_theme,
      certificateEnabled: Boolean(row.certificate_enabled),
      qrPayload: payload,
      qrSvg,
    },
  })
})

router.post('/verify-checkin', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const { codeOrPayload, eventId } = req.body ?? {}
  if (typeof codeOrPayload !== 'string' || !codeOrPayload.trim()) {
    res.status(400).json({ error: 'Provide a ticket code or scanned QR payload.' })
    return
  }

  let ticketCode = codeOrPayload.trim()
  let parsedSig: string | null = null
  let parsedEventId: number | null = eventId ? Number(eventId) : null

  if (ticketCode.startsWith('{')) {
    try {
      const parsed = JSON.parse(ticketCode) as { code?: string; eventId?: number; sig?: string }
      if (parsed.code) ticketCode = parsed.code.trim()
      if (parsed.sig) parsedSig = parsed.sig
      if (parsed.eventId && !parsedEventId) parsedEventId = Number(parsed.eventId)
    } catch {
      res.status(400).json({ error: 'Malformed QR code payload.' })
      return
    }
  }

  ticketCode = ticketCode.toUpperCase()
  const db = getDb()

  const reg = db
    .prepare(
      `SELECT r.*, u.name AS attendee_name, u.email AS attendee_email, u.department, u.roll_number,
              e.title AS event_title, e.organizer_id, e.certificate_enabled
       FROM registrations r
       JOIN users u ON u.id = r.user_id
       JOIN events e ON e.id = r.event_id
       WHERE UPPER(r.ticket_code) = ?`
    )
    .get(ticketCode) as
    | {
        id: number
        event_id: number
        user_id: number
        ticket_code: string
        status: string
        team_name: string
        checked_in_at: string | null
        attendee_name: string
        attendee_email: string
        department: string
        roll_number: string
        event_title: string
        organizer_id: number
        certificate_enabled: number
      }
    | undefined

  if (!reg) {
    res.status(404).json({ error: `Ticket "${ticketCode}" was not found.` })
    return
  }

  if (parsedEventId && Number(reg.event_id) !== parsedEventId) {
    res.status(400).json({
      error: `Ticket ${ticketCode} belongs to "${reg.event_title}", not the selected event.`,
    })
    return
  }

  if (req.user!.role !== 'admin' && Number(reg.organizer_id) !== req.user!.id) {
    res.status(403).json({ error: 'You are not the organizer for this event.' })
    return
  }

  if (parsedSig && !verifyTicketSignature(ticketCode, Number(reg.event_id), Number(reg.user_id), parsedSig)) {
    res.status(400).json({ error: 'QR signature verification failed (tampered pass).' })
    return
  }

  if (reg.status !== 'confirmed') {
    res.status(400).json({
      error: `Ticket ${ticketCode} has status "${reg.status}" and cannot be checked in.`,
    })
    return
  }

  if (reg.checked_in_at) {
    res.json({
      alreadyCheckedIn: true,
      message: `${reg.attendee_name} was already checked in at ${new Date(String(reg.checked_in_at)).toLocaleTimeString()}.`,
      attendee: {
        ticketCode: reg.ticket_code,
        name: reg.attendee_name,
        email: reg.attendee_email,
        department: reg.department,
        rollNumber: reg.roll_number,
        teamName: reg.team_name,
        eventTitle: reg.event_title,
        checkedInAt: reg.checked_in_at,
      },
    })
    return
  }

  const checkedInAt = new Date().toISOString()
  db.prepare('UPDATE registrations SET checked_in_at = ?, checked_in_by = ? WHERE id = ?').run(
    checkedInAt,
    req.user!.id,
    reg.id
  )

  if (reg.certificate_enabled) {
    db.prepare(
      `INSERT INTO notifications (user_id, title, message, type, link_event_id)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      reg.user_id,
      `Checked In & Certificate Unlocked`,
      `You are checked in for ${reg.event_title}. Your verified certificate is now available in My Hub.`,
      'certificate',
      reg.event_id
    )
  }

  res.json({
    alreadyCheckedIn: false,
    message: `Checked in ${reg.attendee_name} (${reg.ticket_code})!`,
    attendee: {
      ticketCode: reg.ticket_code,
      name: reg.attendee_name,
      email: reg.attendee_email,
      department: reg.department,
      rollNumber: reg.roll_number,
      teamName: reg.team_name,
      eventTitle: reg.event_title,
      checkedInAt,
    },
  })
})

router.get('/:id/certificate', requireAuth, (req, res) => {
  const regId = Number(req.params.id)
  const db = getDb()

  const row = db
    .prepare(
      `SELECT
        r.id, r.ticket_code, r.user_id, r.checked_in_at, r.team_name,
        u.name AS attendee_name, u.department, u.roll_number,
        e.id AS event_id, e.title AS event_title, e.category, e.start_at, e.end_at, e.certificate_enabled,
        c.name AS club_name, org.name AS organizer_name
      FROM registrations r
      JOIN users u ON u.id = r.user_id
      JOIN events e ON e.id = r.event_id
      LEFT JOIN clubs c ON c.id = e.club_id
      LEFT JOIN users org ON org.id = e.organizer_id
      WHERE r.id = ?`
    )
    .get(regId) as Record<string, unknown> | undefined

  if (!row) {
    res.status(404).json({ error: 'Registration not found.' })
    return
  }
  if (Number(row.user_id) !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Not authorized.' })
    return
  }
  if (!row.certificate_enabled) {
    res.status(400).json({ error: 'Certificates are not enabled for this event.' })
    return
  }
  if (!row.checked_in_at) {
    res.status(400).json({ error: 'Certificate unlocks after event check-in verification.' })
    return
  }

  res.json({
    certificate: {
      certificateId: `CERT-${row.ticket_code}`,
      attendeeName: row.attendee_name,
      department: row.department,
      rollNumber: row.roll_number,
      teamName: row.team_name,
      eventTitle: row.event_title,
      category: row.category,
      clubName: row.club_name ?? 'CampusPulse University',
      organizerName: row.organizer_name ?? 'Dean of Student Affairs',
      eventDate: row.start_at,
      issuedAt: row.checked_in_at,
    },
  })
})

export default router
