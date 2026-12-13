import { Router } from 'express'
import { getDb } from '../db.js'
import { optionalAuth, requireAuth, requireRole } from '../auth.js'
import { findVenueClash } from './events.js'

const router = Router()

// Clubs
router.get('/clubs', optionalAuth, (req, res) => {
  const userId = req.user?.id ?? -1
  const db = getDb()
  const clubs = db
    .prepare(
      `SELECT
        c.id, c.name, c.slug, c.category, c.description, c.email, c.accent_color AS accentColor,
        u.name AS leadName,
        (SELECT COUNT(*) FROM club_followers cf WHERE cf.club_id = c.id) AS followerCount,
        (SELECT COUNT(*) FROM events e WHERE e.club_id = c.id AND e.status = 'approved') AS eventCount,
        CASE WHEN myf.user_id IS NOT NULL THEN 1 ELSE 0 END AS isFollowing
      FROM clubs c
      LEFT JOIN users u ON u.id = c.lead_user_id
      LEFT JOIN club_followers myf ON myf.club_id = c.id AND myf.user_id = ?
      ORDER BY followerCount DESC, c.name ASC`
    )
    .all(userId)

  res.json({ clubs })
})

router.post('/clubs/:id/follow', requireAuth, (req, res) => {
  const clubId = Number(req.params.id)
  const db = getDb()
  const exists = db
    .prepare('SELECT 1 FROM club_followers WHERE club_id = ? AND user_id = ?')
    .get(clubId, req.user!.id)

  if (exists) {
    db.prepare('DELETE FROM club_followers WHERE club_id = ? AND user_id = ?').run(
      clubId,
      req.user!.id
    )
    res.json({ following: false })
  } else {
    db.prepare('INSERT INTO club_followers (club_id, user_id) VALUES (?, ?)').run(
      clubId,
      req.user!.id
    )
    res.json({ following: true })
  }
})

// Venues & real-time clash check
router.get('/venues', (_req, res) => {
  const db = getDb()
  const venues = db
    .prepare(
      `SELECT
        v.id, v.name, v.building, v.capacity, v.amenities, v.accessibility_notes AS accessibilityNotes,
        (SELECT COUNT(*) FROM events e WHERE e.venue_id = v.id AND e.status = 'approved' AND datetime(e.end_at) >= datetime('now')) AS upcomingBookings
       FROM venues v ORDER BY v.capacity DESC`
    )
    .all()
  res.json({ venues })
})

router.get('/venues/check-clash', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const { venueId, startAt, endAt, excludeEventId } = req.query
  if (!venueId || !startAt || !endAt) {
    res.status(400).json({ error: 'venueId, startAt, and endAt are required.' })
    return
  }
  const clash = findVenueClash(
    Number(venueId),
    new Date(String(startAt)).toISOString(),
    new Date(String(endAt)).toISOString(),
    excludeEventId ? Number(excludeEventId) : undefined
  )
  res.json({ available: !clash, clash: clash ?? null })
})

// Announcements
router.get('/announcements', (_req, res) => {
  const db = getDb()
  const announcements = db
    .prepare(
      `SELECT a.id, a.event_id AS eventId, e.title AS eventTitle,
              a.title, a.message, a.priority, a.created_at AS createdAt,
              u.name AS authorName, u.role AS authorRole
       FROM announcements a
       LEFT JOIN events e ON e.id = a.event_id
       JOIN users u ON u.id = a.author_id
       ORDER BY datetime(a.created_at) DESC
       LIMIT 20`
    )
    .all()
  res.json({ announcements })
})

router.post('/announcements', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const { eventId, title, message, priority = 'info' } = req.body ?? {}
  if (typeof title !== 'string' || title.trim().length < 3) {
    res.status(400).json({ error: 'Announcement title is required.' })
    return
  }
  if (typeof message !== 'string' || message.trim().length < 5) {
    res.status(400).json({ error: 'Announcement message is required.' })
    return
  }
  if (!['info', 'important', 'urgent'].includes(priority)) {
    res.status(400).json({ error: 'Invalid priority.' })
    return
  }

  const db = getDb()
  const parsedEventId = eventId ? Number(eventId) : null
  const result = db
    .prepare(
      `INSERT INTO announcements (event_id, author_id, title, message, priority)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(parsedEventId, req.user!.id, title.trim(), message.trim(), priority)

  // Notify registered attendees if scoped to an event
  if (parsedEventId) {
    const attendees = db
      .prepare(
        "SELECT DISTINCT user_id FROM registrations WHERE event_id = ? AND status != 'cancelled'"
      )
      .all(parsedEventId) as Array<{ user_id: number }>
    for (const att of attendees) {
      db.prepare(
        `INSERT INTO notifications (user_id, title, message, type, link_event_id)
         VALUES (?, ?, ?, ?, ?)`
      ).run(att.user_id, title.trim(), message.trim(), 'announcement', parsedEventId)
    }
  }

  res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Announcement posted.' })
})

// Notifications
router.get('/notifications', requireAuth, (req, res) => {
  const db = getDb()
  const notifications = db
    .prepare(
      `SELECT id, title, message, type, link_event_id AS linkEventId, is_read AS isRead, created_at AS createdAt
       FROM notifications
       WHERE user_id = ?
       ORDER BY datetime(created_at) DESC, id DESC
       LIMIT 30`
    )
    .all(req.user!.id)
  res.json({ notifications })
})

router.post('/notifications/read-all', requireAuth, (req, res) => {
  const db = getDb()
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id)
  res.json({ updated: true })
})

router.patch('/notifications/:id/read', requireAuth, (req, res) => {
  const notifId = Number(req.params.id)
  const db = getDb()
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(
    notifId,
    req.user!.id
  )
  res.json({ updated: true })
})

// Feedback / Reviews
router.post('/events/:id/feedback', requireAuth, (req, res) => {
  const eventId = Number(req.params.id)
  const { rating, comment = '' } = req.body ?? {}
  const numRating = Number(rating)
  if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
    res.status(400).json({ error: 'Rating must be an integer between 1 and 5.' })
    return
  }

  const db = getDb()
  const reg = db
    .prepare(
      `SELECT r.id, r.checked_in_at, e.end_at
       FROM registrations r
       JOIN events e ON e.id = r.event_id
       WHERE r.event_id = ? AND r.user_id = ? AND r.status = 'confirmed'`
    )
    .get(eventId, req.user!.id) as
    | { id: number; checked_in_at: string | null; end_at: string }
    | undefined

  if (!reg) {
    res.status(403).json({ error: 'Only confirmed attendees can submit event feedback.' })
    return
  }
  if (!reg.checked_in_at && new Date(reg.end_at) > new Date()) {
    res.status(400).json({ error: 'Feedback opens after you check in or after the event ends.' })
    return
  }

  db.prepare(
    `INSERT INTO feedback (event_id, user_id, rating, comment)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(event_id, user_id) DO UPDATE SET rating = excluded.rating, comment = excluded.comment`
  ).run(eventId, req.user!.id, numRating, String(comment).trim().slice(0, 500))

  res.status(201).json({ saved: true })
})

// Event Discussion / Q&A
router.get('/events/:id/questions', optionalAuth, (req, res) => {
  const eventId = Number(req.params.id)
  const userId = req.user?.id ?? -1
  const db = getDb()

  const questions = db
    .prepare(
      `SELECT
        q.id, q.event_id AS eventId, q.question, q.answer, q.answered_at AS answeredAt,
        q.upvotes, q.created_at AS createdAt,
        u.name AS authorName, u.department AS authorDepartment,
        ans.name AS answeredByName,
        CASE WHEN qu.user_id IS NOT NULL THEN 1 ELSE 0 END AS hasUpvoted
      FROM event_questions q
      JOIN users u ON u.id = q.user_id
      LEFT JOIN users ans ON ans.id = q.answered_by
      LEFT JOIN question_upvotes qu ON qu.question_id = q.id AND qu.user_id = ?
      WHERE q.event_id = ?
      ORDER BY (q.answer != '') DESC, q.upvotes DESC, datetime(q.created_at) DESC`
    )
    .all(userId, eventId)

  res.json({ questions })
})

router.post('/events/:id/questions', requireAuth, (req, res) => {
  const eventId = Number(req.params.id)
  const { question } = req.body ?? {}
  if (typeof question !== 'string' || question.trim().length < 6) {
    res.status(400).json({ error: 'Question must be at least 6 characters.' })
    return
  }

  const db = getDb()
  const ev = db.prepare('SELECT id, title, organizer_id FROM events WHERE id = ?').get(eventId) as
    | { id: number; title: string; organizer_id: number }
    | undefined
  if (!ev) {
    res.status(404).json({ error: 'Event not found.' })
    return
  }

  const result = db
    .prepare('INSERT INTO event_questions (event_id, user_id, question) VALUES (?, ?, ?)')
    .run(eventId, req.user!.id, question.trim().slice(0, 400))

  if (ev.organizer_id !== req.user!.id) {
    db.prepare(
      `INSERT INTO notifications (user_id, title, message, type, link_event_id)
       VALUES (?, ?, ?, 'info', ?)`
    ).run(
      ev.organizer_id,
      `New Q&A on ${ev.title}`,
      `${req.user!.name} asked: "${question.trim().slice(0, 90)}"`,
      eventId
    )
  }

  res.status(201).json({ id: Number(result.lastInsertRowid) })
})

router.post('/questions/:qId/upvote', requireAuth, (req, res) => {
  const qId = Number(req.params.qId)
  const db = getDb()
  const exists = db
    .prepare('SELECT 1 FROM question_upvotes WHERE question_id = ? AND user_id = ?')
    .get(qId, req.user!.id)

  if (exists) {
    db.prepare('DELETE FROM question_upvotes WHERE question_id = ? AND user_id = ?').run(
      qId,
      req.user!.id
    )
    db.prepare('UPDATE event_questions SET upvotes = MAX(0, upvotes - 1) WHERE id = ?').run(qId)
    res.json({ upvoted: false })
  } else {
    db.prepare('INSERT INTO question_upvotes (question_id, user_id) VALUES (?, ?)').run(
      qId,
      req.user!.id
    )
    db.prepare('UPDATE event_questions SET upvotes = upvotes + 1 WHERE id = ?').run(qId)
    res.json({ upvoted: true })
  }
})

router.patch('/questions/:qId/answer', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const qId = Number(req.params.qId)
  const { answer } = req.body ?? {}
  if (typeof answer !== 'string' || answer.trim().length < 2) {
    res.status(400).json({ error: 'Answer text is required.' })
    return
  }

  const db = getDb()
  const row = db
    .prepare(
      `SELECT q.id, q.user_id, q.event_id, e.organizer_id, e.title
       FROM event_questions q
       JOIN events e ON e.id = q.event_id
       WHERE q.id = ?`
    )
    .get(qId) as
    | { id: number; user_id: number; event_id: number; organizer_id: number; title: string }
    | undefined

  if (!row) {
    res.status(404).json({ error: 'Question not found.' })
    return
  }
  if (req.user!.role !== 'admin' && row.organizer_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the event organizer or admin can post official answers.' })
    return
  }

  db.prepare(
    `UPDATE event_questions
     SET answer = ?, answered_by = ?, answered_at = datetime('now')
     WHERE id = ?`
  ).run(answer.trim().slice(0, 600), req.user!.id, qId)

  if (row.user_id !== req.user!.id) {
    db.prepare(
      `INSERT INTO notifications (user_id, title, message, type, link_event_id)
       VALUES (?, ?, ?, 'info', ?)`
    ).run(
      row.user_id,
      `Organizer Answered Your Question`,
      `${req.user!.name} replied on ${row.title}: "${answer.trim().slice(0, 90)}"`,
      row.event_id
    )
  }

  res.json({ answered: true })
})

// Analytics Command Center
router.get('/analytics/overview', requireAuth, requireRole('organizer', 'admin'), (req, res) => {
  const db = getDb()
  const isAdmin = req.user!.role === 'admin'
  const ownerFilter = isAdmin ? '' : 'WHERE e.organizer_id = ?'
  const ownerParams = isAdmin ? [] : [req.user!.id]

  const kpis = db
    .prepare(
      `SELECT
        COUNT(DISTINCT e.id) AS totalEvents,
        SUM(CASE WHEN e.status = 'approved' THEN 1 ELSE 0 END) AS approvedEvents,
        SUM(CASE WHEN e.status = 'pending' THEN 1 ELSE 0 END) AS pendingEvents,
        (SELECT COUNT(*) FROM registrations r JOIN events ev ON ev.id = r.event_id ${
          isAdmin ? '' : 'WHERE ev.organizer_id = ?'
        } ${isAdmin ? 'WHERE' : 'AND'} r.status = 'confirmed') AS totalRegistrations,
        (SELECT COUNT(*) FROM registrations r JOIN events ev ON ev.id = r.event_id ${
          isAdmin ? '' : 'WHERE ev.organizer_id = ?'
        } ${isAdmin ? 'WHERE' : 'AND'} r.status = 'waitlisted') AS totalWaitlisted,
        (SELECT COUNT(*) FROM registrations r JOIN events ev ON ev.id = r.event_id ${
          isAdmin ? '' : 'WHERE ev.organizer_id = ?'
        } ${isAdmin ? 'WHERE' : 'AND'} r.checked_in_at IS NOT NULL) AS totalCheckIns,
        (SELECT COALESCE(SUM(p.amount_cents), 0) FROM payments p JOIN events ev ON ev.id = p.event_id ${
          isAdmin ? '' : 'WHERE ev.organizer_id = ?'
        } ${isAdmin ? 'WHERE' : 'AND'} p.status = 'paid') AS totalRevenueCents
      FROM events e
      ${ownerFilter}`
    )
    .get(...ownerParams, ...ownerParams, ...ownerParams, ...ownerParams, ...ownerParams) as Record<
    string,
    number
  >

  const byCategory = db
    .prepare(
      `SELECT
        e.category,
        COUNT(DISTINCT e.id) AS eventCount,
        COUNT(CASE WHEN r.status = 'confirmed' THEN 1 END) AS registrations,
        COUNT(CASE WHEN r.checked_in_at IS NOT NULL THEN 1 END) AS checkIns
      FROM events e
      LEFT JOIN registrations r ON r.event_id = e.id
      ${ownerFilter}
      GROUP BY e.category
      ORDER BY registrations DESC`
    )
    .all(...ownerParams)

  const topEvents = db
    .prepare(
      `SELECT
        e.id, e.title, e.category, e.start_at AS startAt, e.capacity, e.status,
        v.name AS venueName,
        COUNT(CASE WHEN r.status = 'confirmed' THEN 1 END) AS confirmedCount,
        COUNT(CASE WHEN r.status = 'waitlisted' THEN 1 END) AS waitlistedCount,
        COUNT(CASE WHEN r.checked_in_at IS NOT NULL THEN 1 END) AS checkedInCount,
        (SELECT COALESCE(SUM(p.amount_cents), 0) FROM payments p WHERE p.event_id = e.id AND p.status = 'paid') AS revenueCents
      FROM events e
      LEFT JOIN venues v ON v.id = e.venue_id
      LEFT JOIN registrations r ON r.event_id = e.id
      ${ownerFilter}
      GROUP BY e.id
      ORDER BY confirmedCount DESC, datetime(e.start_at) ASC`
    )
    .all(...ownerParams)

  const pendingApprovals = isAdmin
    ? db
        .prepare(
          `SELECT e.id, e.title, e.category, e.start_at AS startAt, e.capacity,
                  u.name AS organizerName, v.name AS venueName, c.name AS clubName
           FROM events e
           JOIN users u ON u.id = e.organizer_id
           LEFT JOIN venues v ON v.id = e.venue_id
           LEFT JOIN clubs c ON c.id = e.club_id
           WHERE e.status = 'pending'
           ORDER BY datetime(e.created_at) DESC`
        )
        .all()
    : []

  res.json({
    kpis,
    byCategory,
    topEvents,
    pendingApprovals,
  })
})

export default router
