import { Router } from 'express'
import { getDb } from '../db.js'
import { optionalAuth, requireAuth, requireRole } from '../auth.js'

const router = Router()

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '')
      .slice(0, 64) || 'event'
  )
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function findVenueClash(
  venueId: number | null,
  startAt: string,
  endAt: string,
  excludeEventId?: number
): { id: number; title: string; start_at: string; end_at: string } | undefined {
  if (!venueId) return undefined
  const db = getDb()
  const sql = `
    SELECT id, title, start_at, end_at
    FROM events
    WHERE venue_id = ?
      AND status IN ('approved', 'pending')
      AND datetime(start_at) < datetime(?)
      AND datetime(end_at) > datetime(?)
      ${excludeEventId ? 'AND id != ?' : ''}
    LIMIT 1
  `
  const params = excludeEventId
    ? [venueId, endAt, startAt, excludeEventId]
    : [venueId, endAt, startAt]
  return db.prepare(sql).get(...params) as
    | { id: number; title: string; start_at: string; end_at: string }
    | undefined
}

function formatEventRow(row: Record<string, unknown>) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    summary: row.summary,
    description: row.description,
    category: row.category,
    clubId: row.club_id,
    clubName: row.club_name ?? 'Independent Campus Event',
    clubAccent: row.club_accent ?? '#4f46e5',
    venueId: row.venue_id,
    venueName: row.venue_name ?? 'TBA',
    venueBuilding: row.venue_building ?? '',
    venueCapacity: row.venue_capacity ?? null,
    organizerId: row.organizer_id,
    organizerName: row.organizer_name ?? '',
    startAt: row.start_at,
    endAt: row.end_at,
    registrationDeadline: row.registration_deadline,
    capacity: Number(row.capacity),
    confirmedCount: Number(row.confirmed_count ?? 0),
    waitlistedCount: Number(row.waitlisted_count ?? 0),
    checkedInCount: Number(row.checked_in_count ?? 0),
    isTeamEvent: Boolean(row.is_team_event),
    minTeamSize: Number(row.min_team_size ?? 1),
    maxTeamSize: Number(row.max_team_size ?? 1),
    feeCents: Number(row.fee_cents ?? 0),
    status: row.status,
    featured: Boolean(row.featured),
    bannerTheme: row.banner_theme,
    tags: safeParseJson<string[]>(String(row.tags || '[]'), []),
    agenda: safeParseJson<Array<{ time: string; title: string }>>(
      String(row.agenda_json || '[]'),
      []
    ),
    speakers: safeParseJson<Array<{ name: string; role: string }>>(
      String(row.speakers_json || '[]'),
      []
    ),
    certificateEnabled: Boolean(row.certificate_enabled),
    avgRating: row.avg_rating !== null && row.avg_rating !== undefined ? Number(row.avg_rating) : null,
    reviewCount: Number(row.review_count ?? 0),
    isBookmarked: Boolean(row.is_bookmarked),
    userRegistration: row.my_reg_id
      ? {
          id: row.my_reg_id,
          status: row.my_reg_status,
          ticketCode: row.my_ticket_code,
          checkedInAt: row.my_checked_in_at,
        }
      : null,
    createdAt: row.created_at,
  }
}

router.get('/', optionalAuth, (req, res) => {
  const { q, category, clubId, time = 'all', fee = 'all', status, sort = 'date_asc', bookmarked } =
    req.query

  const userId = req.user?.id ?? -1
  const role = req.user?.role

  const conditions: string[] = []
  const params: Array<string | number> = [userId, userId]

  if (role === 'admin' && typeof status === 'string' && status !== 'all') {
    conditions.push('e.status = ?')
    params.push(status)
  } else if (role === 'admin') {
    // admin sees all unless filtered
  } else if (role === 'organizer') {
    if (typeof status === 'string' && status !== 'all') {
      conditions.push('(e.status = ? AND (e.status = \'approved\' OR e.organizer_id = ?))')
      params.push(status, userId)
    } else {
      conditions.push("(e.status = 'approved' OR e.organizer_id = ?)")
      params.push(userId)
    }
  } else {
    conditions.push("e.status = 'approved'")
  }

  if (typeof q === 'string' && q.trim()) {
    const pattern = `%${q.trim().toLowerCase()}%`
    conditions.push(
      '(LOWER(e.title) LIKE ? OR LOWER(e.summary) LIKE ? OR LOWER(e.tags) LIKE ? OR LOWER(COALESCE(c.name, \'\')) LIKE ?)'
    )
    params.push(pattern, pattern, pattern, pattern)
  }

  if (typeof category === 'string' && category !== 'all') {
    conditions.push('e.category = ?')
    params.push(category)
  }

  if (typeof clubId === 'string' && clubId !== 'all' && Number.isFinite(Number(clubId))) {
    conditions.push('e.club_id = ?')
    params.push(Number(clubId))
  }

  if (time === 'upcoming') {
    conditions.push("datetime(e.end_at) >= datetime('now')")
  } else if (time === 'past') {
    conditions.push("datetime(e.end_at) < datetime('now')")
  }

  if (fee === 'free') {
    conditions.push('e.fee_cents = 0')
  } else if (fee === 'paid') {
    conditions.push('e.fee_cents > 0')
  }

  if (bookmarked === 'true' && userId > 0) {
    conditions.push('b.user_id IS NOT NULL')
  }

  const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  let orderSql = 'ORDER BY e.featured DESC, datetime(e.start_at) ASC'
  if (sort === 'popular') {
    orderSql = 'ORDER BY confirmed_count DESC, datetime(e.start_at) ASC'
  } else if (sort === 'newest') {
    orderSql = 'ORDER BY datetime(e.created_at) DESC'
  } else if (sort === 'date_desc') {
    orderSql = 'ORDER BY datetime(e.start_at) DESC'
  }

  const db = getDb()
  const rows = db
    .prepare(
      `SELECT
        e.*,
        c.name AS club_name,
        c.accent_color AS club_accent,
        v.name AS venue_name,
        v.building AS venue_building,
        v.capacity AS venue_capacity,
        u.name AS organizer_name,
        (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'confirmed') AS confirmed_count,
        (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'waitlisted') AS waitlisted_count,
        (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.checked_in_at IS NOT NULL) AS checked_in_count,
        (SELECT ROUND(AVG(f.rating), 1) FROM feedback f WHERE f.event_id = e.id) AS avg_rating,
        (SELECT COUNT(*) FROM feedback f WHERE f.event_id = e.id) AS review_count,
        CASE WHEN b.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_bookmarked,
        myreg.id AS my_reg_id,
        myreg.status AS my_reg_status,
        myreg.ticket_code AS my_ticket_code,
        myreg.checked_in_at AS my_checked_in_at
      FROM events e
      LEFT JOIN clubs c ON c.id = e.club_id
      LEFT JOIN venues v ON v.id = e.venue_id
      LEFT JOIN users u ON u.id = e.organizer_id
      LEFT JOIN bookmarks b ON b.event_id = e.id AND b.user_id = ?
      LEFT JOIN registrations myreg ON myreg.event_id = e.id AND myreg.user_id = ? AND myreg.status != 'cancelled'
      ${whereSql}
      ${orderSql}`
    )
    .all(...params) as Array<Record<string, unknown>>

  res.json({ events: rows.map(formatEventRow) })
})

router.get('/:id', optionalAuth, (req, res) => {
  const eventId = Number(req.params.id)
  if (!Number.isFinite(eventId)) {
    res.status(400).json({ error: 'Invalid event ID.' })
    return
  }

  const userId = req.user?.id ?? -1
  const db = getDb()

  const row = db
    .prepare(
      `SELECT
        e.*,
        c.name AS club_name,
        c.accent_color AS club_accent,
        v.name AS venue_name,
        v.building AS venue_building,
        v.capacity AS venue_capacity,
        v.amenities AS venue_amenities,
        v.accessibility_notes AS venue_accessibility,
        u.name AS organizer_name,
        (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'confirmed') AS confirmed_count,
        (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.status = 'waitlisted') AS waitlisted_count,
        (SELECT COUNT(*) FROM registrations r WHERE r.event_id = e.id AND r.checked_in_at IS NOT NULL) AS checked_in_count,
        (SELECT ROUND(AVG(f.rating), 1) FROM feedback f WHERE f.event_id = e.id) AS avg_rating,
        (SELECT COUNT(*) FROM feedback f WHERE f.event_id = e.id) AS review_count,
        CASE WHEN b.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_bookmarked,
        myreg.id AS my_reg_id,
        myreg.status AS my_reg_status,
        myreg.ticket_code AS my_ticket_code,
        myreg.checked_in_at AS my_checked_in_at
      FROM events e
      LEFT JOIN clubs c ON c.id = e.club_id
      LEFT JOIN venues v ON v.id = e.venue_id
      LEFT JOIN users u ON u.id = e.organizer_id
      LEFT JOIN bookmarks b ON b.event_id = e.id AND b.user_id = ?
      LEFT JOIN registrations myreg ON myreg.event_id = e.id AND myreg.user_id = ? AND myreg.status != 'cancelled'
      WHERE e.id = ?`
    )
    .get(userId, userId, eventId) as Record<string, unknown> | undefined

  if (!row) {
    res.status(404).json({ error: 'Event not found.' })
    return
  }

  if (
    row.status !== 'approved' &&
    req.user?.role !== 'admin' &&
    req.user?.id !== Number(row.organizer_id)
  ) {
    res.status(403).json({ error: 'This event is awaiting approval.' })
    return
  }

  const reviews = db
    .prepare(
      `SELECT f.id, f.rating, f.comment, f.created_at, u.name AS author_name, u.department
       FROM feedback f
       JOIN users u ON u.id = f.user_id
       WHERE f.event_id = ?
       ORDER BY datetime(f.created_at) DESC`
    )
    .all(eventId)

  const announcements = db
    .prepare(
      `SELECT a.id, a.title, a.message, a.priority, a.created_at, u.name AS author_name
       FROM announcements a
       JOIN users u ON u.id = a.author_id
       WHERE a.event_id = ?
       ORDER BY datetime(a.created_at) DESC`
    )
    .all(eventId)

  res.json({
    event: {
      ...formatEventRow(row),
      venueAmenities: row.venue_amenities ?? '',
      venueAccessibility: row.venue_accessibility ?? '',
    },
    reviews,
    announcements,
  })
})

router.post('/', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const {
    title,
    summary,
    description,
    category,
    clubId,
    venueId,
    startAt,
    endAt,
    registrationDeadline,
    capacity,
    isTeamEvent,
    minTeamSize,
    maxTeamSize,
    feeCents,
    featured,
    bannerTheme,
    tags,
    agenda,
    speakers,
    certificateEnabled,
  } = req.body ?? {}

  if (typeof title !== 'string' || title.trim().length < 4) {
    res.status(400).json({ error: 'Event title must be at least 4 characters.' })
    return
  }
  if (typeof summary !== 'string' || summary.trim().length < 10) {
    res.status(400).json({ error: 'Summary must be at least 10 characters.' })
    return
  }
  if (!startAt || !endAt || Number.isNaN(Date.parse(startAt)) || Number.isNaN(Date.parse(endAt))) {
    res.status(400).json({ error: 'Valid start and end date/time values are required.' })
    return
  }
  if (new Date(endAt) <= new Date(startAt)) {
    res.status(400).json({ error: 'End time must be after start time.' })
    return
  }

  const parsedCapacity = Number(capacity)
  if (!Number.isFinite(parsedCapacity) || parsedCapacity < 1 || parsedCapacity > 5000) {
    res.status(400).json({ error: 'Capacity must be between 1 and 5000.' })
    return
  }

  const parsedVenueId = venueId ? Number(venueId) : null
  const clash = findVenueClash(parsedVenueId, new Date(startAt).toISOString(), new Date(endAt).toISOString())
  if (clash) {
    res.status(409).json({
      error: `Venue clash detected with "${clash.title}" (${new Date(clash.start_at).toLocaleString()}). Choose another time or venue.`,
      clash,
    })
    return
  }

  const db = getDb()
  const baseSlug = slugify(title)
  const slug = `${baseSlug}-${Date.now().toString(36)}`
  const initialStatus = req.user!.role === 'admin' ? 'approved' : 'pending'

  const result = db
    .prepare(
      `INSERT INTO events (
        title, slug, summary, description, category, club_id, venue_id, organizer_id,
        start_at, end_at, registration_deadline, capacity, is_team_event, min_team_size, max_team_size,
        fee_cents, status, featured, banner_theme, tags, agenda_json, speakers_json, certificate_enabled
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      title.trim(),
      slug,
      summary.trim(),
      typeof description === 'string' && description.trim() ? description.trim() : summary.trim(),
      typeof category === 'string' && category.trim() ? category.trim() : 'Tech Talk',
      clubId ? Number(clubId) : null,
      parsedVenueId,
      req.user!.id,
      new Date(startAt).toISOString(),
      new Date(endAt).toISOString(),
      registrationDeadline && !Number.isNaN(Date.parse(registrationDeadline))
        ? new Date(registrationDeadline).toISOString()
        : new Date(startAt).toISOString(),
      parsedCapacity,
      isTeamEvent ? 1 : 0,
      Math.max(1, Number(minTeamSize || 1)),
      Math.max(1, Number(maxTeamSize || (isTeamEvent ? 4 : 1))),
      Math.max(0, Number(feeCents || 0)),
      initialStatus,
      req.user!.role === 'admin' && featured ? 1 : 0,
      typeof bannerTheme === 'string' ? bannerTheme : 'indigo',
      JSON.stringify(Array.isArray(tags) ? tags.slice(0, 8) : []),
      JSON.stringify(Array.isArray(agenda) ? agenda : []),
      JSON.stringify(Array.isArray(speakers) ? speakers : []),
      certificateEnabled === false ? 0 : 1
    )

  const newEventId = Number(result.lastInsertRowid)

  if (initialStatus === 'pending') {
    const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all() as Array<{ id: number }>
    for (const admin of admins) {
      db.prepare(
        `INSERT INTO notifications (user_id, title, message, type, link_event_id)
         VALUES (?, ?, ?, ?, ?)`
      ).run(
        admin.id,
        'New Event Pending Approval',
        `"${title.trim()}" submitted by ${req.user!.name} is awaiting review.`,
        'approval',
        newEventId
      )
    }
  }

  res.status(201).json({
    id: newEventId,
    status: initialStatus,
    message:
      initialStatus === 'approved'
        ? 'Event published to campus feed.'
        : 'Event submitted for Admin approval.',
  })
})

router.put('/:id', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const eventId = Number(req.params.id)
  const db = getDb()
  const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as
    | {
        id: number
        title: string
        summary: string
        description: string
        category: string
        club_id: number | null
        venue_id: number | null
        organizer_id: number
        start_at: string
        end_at: string
        registration_deadline: string
        capacity: number
        is_team_event: number
        min_team_size: number
        max_team_size: number
        fee_cents: number
        banner_theme: string
        tags: string
        agenda_json: string
        speakers_json: string
        certificate_enabled: number
      }
    | undefined
  if (!existing) {
    res.status(404).json({ error: 'Event not found.' })
    return
  }
  if (req.user!.role !== 'admin' && Number(existing.organizer_id) !== req.user!.id) {
    res.status(403).json({ error: 'Only the event organizer or an admin can edit this event.' })
    return
  }

  const {
    title,
    summary,
    description,
    category,
    clubId,
    venueId,
    startAt,
    endAt,
    registrationDeadline,
    capacity,
    isTeamEvent,
    minTeamSize,
    maxTeamSize,
    feeCents,
    bannerTheme,
    tags,
    agenda,
    speakers,
    certificateEnabled,
  } = req.body ?? {}

  const nextStart = startAt ? new Date(startAt).toISOString() : String(existing.start_at)
  const nextEnd = endAt ? new Date(endAt).toISOString() : String(existing.end_at)
  if (new Date(nextEnd) <= new Date(nextStart)) {
    res.status(400).json({ error: 'End time must be after start time.' })
    return
  }

  const nextVenueId = venueId !== undefined ? (venueId ? Number(venueId) : null) : (existing.venue_id as number | null)
  const clash = findVenueClash(nextVenueId, nextStart, nextEnd, eventId)
  if (clash) {
    res.status(409).json({
      error: `Venue clash detected with "${clash.title}". Choose another time or venue.`,
      clash,
    })
    return
  }

  db.prepare(
    `UPDATE events SET
      title = ?, summary = ?, description = ?, category = ?, club_id = ?, venue_id = ?,
      start_at = ?, end_at = ?, registration_deadline = ?, capacity = ?,
      is_team_event = ?, min_team_size = ?, max_team_size = ?, fee_cents = ?,
      banner_theme = ?, tags = ?, agenda_json = ?, speakers_json = ?,
      certificate_enabled = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    typeof title === 'string' && title.trim() ? title.trim() : existing.title,
    typeof summary === 'string' && summary.trim() ? summary.trim() : existing.summary,
    typeof description === 'string' ? description.trim() : existing.description,
    typeof category === 'string' ? category.trim() : existing.category,
    clubId !== undefined ? (clubId ? Number(clubId) : null) : existing.club_id,
    nextVenueId,
    nextStart,
    nextEnd,
    registrationDeadline ? new Date(registrationDeadline).toISOString() : existing.registration_deadline,
    capacity ? Math.max(1, Number(capacity)) : existing.capacity,
    isTeamEvent !== undefined ? (isTeamEvent ? 1 : 0) : existing.is_team_event,
    minTeamSize ? Math.max(1, Number(minTeamSize)) : existing.min_team_size,
    maxTeamSize ? Math.max(1, Number(maxTeamSize)) : existing.max_team_size,
    feeCents !== undefined ? Math.max(0, Number(feeCents)) : existing.fee_cents,
    typeof bannerTheme === 'string' ? bannerTheme : existing.banner_theme,
    Array.isArray(tags) ? JSON.stringify(tags) : existing.tags,
    Array.isArray(agenda) ? JSON.stringify(agenda) : existing.agenda_json,
    Array.isArray(speakers) ? JSON.stringify(speakers) : existing.speakers_json,
    certificateEnabled !== undefined ? (certificateEnabled ? 1 : 0) : existing.certificate_enabled,
    eventId
  )

  res.json({ message: 'Event updated successfully.' })
})

router.patch('/:id/status', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const eventId = Number(req.params.id)
  const { status } = req.body ?? {}
  if (!['approved', 'rejected', 'cancelled', 'pending'].includes(status)) {
    res.status(400).json({ error: 'Invalid status value.' })
    return
  }

  const db = getDb()
  const existing = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId) as
    | { id: number; title: string; organizer_id: number }
    | undefined
  if (!existing) {
    res.status(404).json({ error: 'Event not found.' })
    return
  }

  if (req.user!.role !== 'admin') {
    if (existing.organizer_id !== req.user!.id || status !== 'cancelled') {
      res.status(403).json({ error: 'Only admins can approve or reject events.' })
      return
    }
  }

  db.prepare("UPDATE events SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
    status,
    eventId
  )

  db.prepare(
    `INSERT INTO notifications (user_id, title, message, type, link_event_id)
     VALUES (?, ?, ?, ?, ?)`
  ).run(
    existing.organizer_id,
    `Event ${status.charAt(0).toUpperCase() + status.slice(1)}`,
    `Your event "${existing.title}" is now marked as ${status}.`,
    'approval',
    eventId
  )

  res.json({ id: eventId, status })
})

router.delete('/:id', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const eventId = Number(req.params.id)
  const db = getDb()
  const existing = db.prepare('SELECT organizer_id FROM events WHERE id = ?').get(eventId) as
    | { organizer_id: number }
    | undefined
  if (!existing) {
    res.status(404).json({ error: 'Event not found.' })
    return
  }
  if (req.user!.role !== 'admin' && existing.organizer_id !== req.user!.id) {
    res.status(403).json({ error: 'Not authorized to delete this event.' })
    return
  }

  db.prepare('DELETE FROM events WHERE id = ?').run(eventId)
  res.json({ deleted: true })
})

router.post('/:id/bookmark', requireAuth, (req, res) => {
  const eventId = Number(req.params.id)
  const db = getDb()
  const exists = db
    .prepare('SELECT 1 FROM bookmarks WHERE event_id = ? AND user_id = ?')
    .get(eventId, req.user!.id)

  if (exists) {
    db.prepare('DELETE FROM bookmarks WHERE event_id = ? AND user_id = ?').run(eventId, req.user!.id)
    res.json({ bookmarked: false })
  } else {
    db.prepare('INSERT INTO bookmarks (event_id, user_id) VALUES (?, ?)').run(eventId, req.user!.id)
    res.json({ bookmarked: true })
  }
})

router.get('/:id/attendees', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const eventId = Number(req.params.id)
  const db = getDb()
  const event = db.prepare('SELECT id, title, organizer_id FROM events WHERE id = ?').get(eventId) as
    | { id: number; title: string; organizer_id: number }
    | undefined

  if (!event) {
    res.status(404).json({ error: 'Event not found.' })
    return
  }
  if (req.user!.role !== 'admin' && event.organizer_id !== req.user!.id) {
    res.status(403).json({ error: 'Not authorized to view attendees for this event.' })
    return
  }

  const attendees = db
    .prepare(
      `SELECT
        r.id, r.ticket_code AS ticketCode, r.status, r.team_name AS teamName,
        r.team_members_json AS teamMembersJson, r.notes, r.checked_in_at AS checkedInAt,
        r.created_at AS createdAt,
        u.name AS userName, u.email AS userEmail, u.department, u.roll_number AS rollNumber
       FROM registrations r
       JOIN users u ON u.id = r.user_id
       WHERE r.event_id = ? AND r.status != 'cancelled'
       ORDER BY CASE r.status WHEN 'confirmed' THEN 0 ELSE 1 END, datetime(r.created_at) ASC`
    )
    .all(eventId)

  res.json({ eventTitle: event.title, attendees })
})

router.get('/:id/attendees.csv', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const eventId = Number(req.params.id)
  const db = getDb()
  const event = db.prepare('SELECT id, title, organizer_id FROM events WHERE id = ?').get(eventId) as
    | { id: number; title: string; organizer_id: number }
    | undefined

  if (!event) {
    res.status(404).json({ error: 'Event not found.' })
    return
  }
  if (req.user!.role !== 'admin' && event.organizer_id !== req.user!.id) {
    res.status(403).json({ error: 'Not authorized.' })
    return
  }

  const rows = db
    .prepare(
      `SELECT
        r.ticket_code, r.status, u.name, u.email, u.department, u.roll_number,
        r.team_name, r.checked_in_at, r.created_at
       FROM registrations r
       JOIN users u ON u.id = r.user_id
       WHERE r.event_id = ? AND r.status != 'cancelled'
       ORDER BY datetime(r.created_at) ASC`
    )
    .all(eventId) as Array<Record<string, string | null>>

  const escapeCsv = (val: string | null | undefined) => {
    const s = String(val ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }

  const header = 'TicketCode,Status,Name,Email,Department,RollNumber,TeamName,CheckedInAt,RegisteredAt'
  const lines = rows.map((r) =>
    [
      r.ticket_code,
      r.status,
      r.name,
      r.email,
      r.department,
      r.roll_number,
      r.team_name,
      r.checked_in_at || 'Not Checked In',
      r.created_at,
    ]
      .map(escapeCsv)
      .join(',')
  )

  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="attendees-event-${eventId}.csv"`)
  res.send([header, ...lines].join('\n'))
})

export default router
