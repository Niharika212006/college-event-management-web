import { Router } from 'express'
import { getDb } from '../db.js'
import { hashPassword, requireAuth, signToken, verifyPassword, type UserRole } from '../auth.js'

const router = Router()

interface UserRow {
  id: number
  name: string
  email: string
  password_hash: string
  role: UserRole
  department: string
  year_of_study: string
  roll_number: string
  phone: string
  bio: string
  created_at: string
}

function sanitizeUser(row: UserRow) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    department: row.department,
    yearOfStudy: row.year_of_study,
    rollNumber: row.roll_number,
    phone: row.phone,
    bio: row.bio,
    createdAt: row.created_at,
  }
}

router.post('/register', (req, res) => {
  const { name, email, password, role, department, yearOfStudy, rollNumber, phone } = req.body ?? {}

  if (typeof name !== 'string' || name.trim().length < 2) {
    res.status(400).json({ error: 'Full name must be at least 2 characters.' })
    return
  }
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    res.status(400).json({ error: 'Please provide a valid email address.' })
    return
  }
  if (typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' })
    return
  }

  const normalizedEmail = email.trim().toLowerCase()
  const assignedRole: UserRole = role === 'organizer' ? 'organizer' : 'student'

  const db = getDb()
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' })
    return
  }

  const result = db
    .prepare(
      `INSERT INTO users (name, email, password_hash, role, department, year_of_study, roll_number, phone)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      name.trim(),
      normalizedEmail,
      hashPassword(password),
      assignedRole,
      typeof department === 'string' && department.trim() ? department.trim() : 'Computer Science',
      typeof yearOfStudy === 'string' && yearOfStudy.trim() ? yearOfStudy.trim() : '1st Year',
      typeof rollNumber === 'string' ? rollNumber.trim() : '',
      typeof phone === 'string' ? phone.trim() : ''
    )

  const created = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(Number(result.lastInsertRowid)) as unknown as UserRow

  db.prepare(
    `INSERT INTO notifications (user_id, title, message, type)
     VALUES (?, ?, ?, ?)`
  ).run(
    created.id,
    'Welcome to CampusPulse!',
    'Explore upcoming workshops, hackathons, and clubs across campus.',
    'info'
  )

  const token = signToken({
    id: created.id,
    email: created.email,
    name: created.name,
    role: created.role,
  })

  res.status(201).json({
    token,
    user: sanitizeUser(created),
  })
})

router.post('/login', (req, res) => {
  const { email, password } = req.body ?? {}

  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    res.status(400).json({ error: 'Email and password are required.' })
    return
  }

  const db = getDb()
  const user = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.trim().toLowerCase()) as UserRow | undefined

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' })
    return
  }

  const token = signToken({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  })

  res.json({
    token,
    user: sanitizeUser(user),
  })
})

router.get('/me', requireAuth, (req, res) => {
  const db = getDb()
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as UserRow | undefined
  if (!user) {
    res.status(404).json({ error: 'User not found.' })
    return
  }

  const stats = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM registrations WHERE user_id = ? AND status = 'confirmed') AS confirmedCount,
        (SELECT COUNT(*) FROM registrations WHERE user_id = ? AND status = 'waitlisted') AS waitlistedCount,
        (SELECT COUNT(*) FROM bookmarks WHERE user_id = ?) AS bookmarkCount,
        (SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0) AS unreadNotifications`
    )
    .get(user.id, user.id, user.id, user.id) as {
    confirmedCount: number
    waitlistedCount: number
    bookmarkCount: number
    unreadNotifications: number
  }

  res.json({
    user: sanitizeUser(user),
    stats,
  })
})

router.patch('/profile', requireAuth, (req, res) => {
  const { name, department, yearOfStudy, rollNumber, phone, bio } = req.body ?? {}
  const db = getDb()
  const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as UserRow | undefined
  if (!current) {
    res.status(404).json({ error: 'User not found.' })
    return
  }

  const nextName = typeof name === 'string' && name.trim().length >= 2 ? name.trim() : current.name

  db.prepare(
    `UPDATE users
     SET name = ?, department = ?, year_of_study = ?, roll_number = ?, phone = ?, bio = ?
     WHERE id = ?`
  ).run(
    nextName,
    typeof department === 'string' ? department.trim() : current.department,
    typeof yearOfStudy === 'string' ? yearOfStudy.trim() : current.year_of_study,
    typeof rollNumber === 'string' ? rollNumber.trim() : current.roll_number,
    typeof phone === 'string' ? phone.trim() : current.phone,
    typeof bio === 'string' ? bio.trim().slice(0, 400) : current.bio,
    req.user!.id
  )

  const updated = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(req.user!.id) as unknown as UserRow
  res.json({ user: sanitizeUser(updated) })
})

export default router
