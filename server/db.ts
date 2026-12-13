import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { hashPassword } from './auth.js'
import { generateTicketCode, signTicket } from './qr.js'

const DB_PATH = path.resolve(process.cwd(), process.env.DB_PATH || './data/college_events.db')

let dbInstance: DatabaseSync | null = null

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true })
    dbInstance = new DatabaseSync(DB_PATH)
    dbInstance.exec('PRAGMA foreign_keys = ON;')
    dbInstance.exec('PRAGMA journal_mode = WAL;')
  }
  return dbInstance
}

export function initDb(): void {
  const db = getDb()

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'organizer', 'admin')),
      department TEXT NOT NULL DEFAULT 'Computer Science',
      year_of_study TEXT NOT NULL DEFAULT '3rd Year',
      roll_number TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS clubs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      lead_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      email TEXT NOT NULL DEFAULT '',
      accent_color TEXT NOT NULL DEFAULT '#4f46e5',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS club_followers (
      club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (club_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS venues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      building TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK (capacity > 0),
      amenities TEXT NOT NULL DEFAULT '',
      accessibility_notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      summary TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      club_id INTEGER REFERENCES clubs(id) ON DELETE SET NULL,
      venue_id INTEGER REFERENCES venues(id) ON DELETE SET NULL,
      organizer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      registration_deadline TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK (capacity > 0),
      is_team_event INTEGER NOT NULL DEFAULT 0,
      min_team_size INTEGER NOT NULL DEFAULT 1,
      max_team_size INTEGER NOT NULL DEFAULT 1,
      fee_cents INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
      featured INTEGER NOT NULL DEFAULT 0,
      banner_theme TEXT NOT NULL DEFAULT 'indigo',
      tags TEXT NOT NULL DEFAULT '[]',
      agenda_json TEXT NOT NULL DEFAULT '[]',
      speakers_json TEXT NOT NULL DEFAULT '[]',
      certificate_enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ticket_code TEXT NOT NULL UNIQUE,
      qr_signature TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'waitlisted', 'cancelled')),
      team_name TEXT NOT NULL DEFAULT '',
      team_members_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      checked_in_at TEXT,
      checked_in_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (event_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS bookmarks (
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (event_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'info' CHECK (priority IN ('info', 'important', 'urgent')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'info',
      link_event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (event_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS promo_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      discount_percent INTEGER NOT NULL CHECK (discount_percent BETWEEN 1 AND 100),
      description TEXT NOT NULL DEFAULT '',
      max_uses INTEGER NOT NULL DEFAULT 500,
      used_count INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      registration_id INTEGER REFERENCES registrations(id) ON DELETE SET NULL,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL DEFAULT 'campuspay' CHECK (provider IN ('campuspay', 'stripe')),
      transaction_ref TEXT NOT NULL UNIQUE,
      payment_method TEXT NOT NULL DEFAULT 'card',
      subtotal_cents INTEGER NOT NULL DEFAULT 0,
      discount_cents INTEGER NOT NULL DEFAULT 0,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      promo_code TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'INR',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'refunded', 'failed')),
      team_name TEXT NOT NULL DEFAULT '',
      team_members_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      card_last4 TEXT NOT NULL DEFAULT '',
      stripe_session_id TEXT NOT NULL DEFAULT '',
      paid_at TEXT,
      refunded_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS event_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      answer TEXT NOT NULL DEFAULT '',
      answered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      answered_at TEXT,
      upvotes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS question_upvotes (
      question_id INTEGER NOT NULL REFERENCES event_questions(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (question_id, user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_events_start_at ON events(start_at);
    CREATE INDEX IF NOT EXISTS idx_events_category ON events(category);
    CREATE INDEX IF NOT EXISTS idx_events_status ON events(status);
    CREATE INDEX IF NOT EXISTS idx_reg_event_status ON registrations(event_id, status);
    CREATE INDEX IF NOT EXISTS idx_reg_user ON registrations(user_id);
    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_pay_user ON payments(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_pay_event ON payments(event_id, status);
    CREATE INDEX IF NOT EXISTS idx_qa_event ON event_questions(event_id);
  `)

  seedDb(db)
  seedV2Extras(db)
}

function offsetIso(daysFromNow: number, hour: number, minute = 0): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + daysFromNow)
  d.setUTCHours(hour, minute, 0, 0)
  return d.toISOString()
}

function seedDb(db: DatabaseSync): void {
  const row = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }
  if (row.count > 0) return

  console.log('[db] Seeding initial CampusPulse data...')

  const insertUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, department, year_of_study, roll_number, phone, bio)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const adminId = Number(
    insertUser.run(
      'Dr. Elena Vance',
      'admin@campus.edu',
      hashPassword('Admin@123'),
      'admin',
      'Dean of Student Affairs',
      'Faculty',
      'FAC-001',
      '+1 (555) 210-8800',
      'Director of Campus Activities, Venue Governance & Student Innovation.'
    ).lastInsertRowid
  )

  const orgTechId = Number(
    insertUser.run(
      'Aarav Sharma',
      'organizer@campus.edu',
      hashPassword('Organizer@123'),
      'organizer',
      'Computer Science & Engineering',
      '4th Year',
      'CS21B042',
      '+1 (555) 394-1120',
      'President of ACM Tech Society & Hackathon Lead.'
    ).lastInsertRowid
  )

  const orgCulturalId = Number(
    insertUser.run(
      'Maya Lin',
      'cultural@campus.edu',
      hashPassword('Organizer@123'),
      'organizer',
      'Media & Performing Arts',
      '3rd Year',
      'MA22B019',
      '+1 (555) 482-7731',
      'Curator of Cultural Collective, Music Nights & Design Showcases.'
    ).lastInsertRowid
  )

  const studentId = Number(
    insertUser.run(
      'Rohan Kapoor',
      'student@campus.edu',
      hashPassword('Student@123'),
      'student',
      'Information Technology',
      '2nd Year',
      'IT23B108',
      '+1 (555) 701-4490',
      'Full-stack enthusiast, robotics hobbyist, and campus photographer.'
    ).lastInsertRowid
  )

  const studentTwoId = Number(
    insertUser.run(
      'Sofia Alvarez',
      'sofia@campus.edu',
      hashPassword('Student@123'),
      'student',
      'Electronics & Robotics',
      '3rd Year',
      'EC22B064',
      '+1 (555) 881-3192',
      'Embedded AI builder and debate team captain.'
    ).lastInsertRowid
  )

  // Seed Clubs
  const insertClub = db.prepare(`
    INSERT INTO clubs (name, slug, category, description, lead_user_id, email, accent_color)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `)

  const clubAcm = Number(
    insertClub.run(
      'ACM Tech Society',
      'acm-tech-society',
      'Technology',
      'Flagship computing chapter hosting national hackathons, systems workshops, and competitive programming sprints.',
      orgTechId,
      'acm@campus.edu',
      '#4f46e5'
    ).lastInsertRowid
  )

  const clubRobotics = Number(
    insertClub.run(
      'Robotics & AI Guild',
      'robotics-ai-guild',
      'Robotics & AI',
      'Hands-on autonomous hardware, computer vision, and generative AI research collective.',
      orgTechId,
      'robotics@campus.edu',
      '#0891b2'
    ).lastInsertRowid
  )

  const clubCulture = Number(
    insertClub.run(
      'Aurora Cultural Collective',
      'aurora-cultural-collective',
      'Cultural & Arts',
      'Music, theatre, visual arts, and the annual Prism Inter-College Arts Festival.',
      orgCulturalId,
      'aurora@campus.edu',
      '#db2777'
    ).lastInsertRowid
  )

  const clubEcell = Number(
    insertClub.run(
      'VentureForge E-Cell',
      'ventureforge-ecell',
      'Entrepreneurship',
      'Student startup incubator, pitch nights, VC fireside chats, and product teardowns.',
      adminId,
      'ecell@campus.edu',
      '#d97706'
    ).lastInsertRowid
  )

  const clubSports = Number(
    insertClub.run(
      'Titans Athletics Council',
      'titans-athletics-council',
      'Sports & Wellness',
      'Inter-departmental tournaments, midnight marathons, esports cups, and wellness camps.',
      orgCulturalId,
      'sports@campus.edu',
      '#059669'
    ).lastInsertRowid
  )

  // Seed Venues
  const insertVenue = db.prepare(`
    INSERT INTO venues (name, building, capacity, amenities, accessibility_notes)
    VALUES (?, ?, ?, ?, ?)
  `)

  const vAud = Number(
    insertVenue.run(
      'Grand Turing Auditorium',
      'Academic Block A',
      500,
      '4K Dual Projection, Dolby Audio, Live Streaming Rig, Green Room',
      'Step-free ramp access, 12 wheelchair bays, hearing loop'
    ).lastInsertRowid
  )
  const vLab = Number(
    insertVenue.run(
      'Innovation Lab 302',
      'Engineering Annex',
      60,
      'High-speed Wi-Fi 6E, 60 Power Drops, Dual Whiteboards, Soldering Benches',
      'Elevator access to 3rd floor, height-adjustable stations'
    ).lastInsertRowid
  )
  const vAmph = Number(
    insertVenue.run(
      'Starlight Amphitheatre',
      'Central Quad',
      800,
      'Outdoor Stage Lighting, Line-Array PA System, Food Stall Bays',
      'Paved pathways from Main Gate and South Courtyard'
    ).lastInsertRowid
  )
  const vSeminar = Number(
    insertVenue.run(
      'Executive Seminar Hall B',
      'Management Wing',
      120,
      'Conference Mic Array, Smart Podium, Recording Cameras',
      'Ground floor direct entrance'
    ).lastInsertRowid
  )
  const vArena = Number(
    insertVenue.run(
      'Titans Indoor Arena',
      'Athletics Complex',
      350,
      'FIBA Hardwood Court, Electronic Scoreboard, Locker Rooms',
      'Accessible spectator gallery & medical bay'
    ).lastInsertRowid
  )
  const vStudio = Number(
    insertVenue.run(
      'Atelier Design Studio',
      'Creative Arts Hub',
      45,
      '24-inch Pen Displays, Modular Critique Walls, Acoustic Panels',
      'Ground floor courtyard entry'
    ).lastInsertRowid
  )

  // Seed Events (relative dates so always fresh upon deploy!)
  const insertEvent = db.prepare(`
    INSERT INTO events (
      title, slug, summary, description, category, club_id, venue_id, organizer_id,
      start_at, end_at, registration_deadline, capacity, is_team_event, min_team_size, max_team_size,
      fee_cents, status, featured, banner_theme, tags, agenda_json, speakers_json, certificate_enabled
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const eHackathon = Number(
    insertEvent.run(
      'HackHorizon 2026: 36-Hour Campus Hackathon',
      'hackhorizon-2026',
      'Build AI-native solutions for sustainability, campus mobility, and EdTech with ₹2,50,000 in prizes.',
      'Join 300+ builders for our flagship 36-hour hackathon. Mentors from top engineering teams will run architecture clinics, midnight snack drops, and live demo judging in the Grand Turing Auditorium.',
      'Hackathon',
      clubAcm,
      vAud,
      orgTechId,
      offsetIso(3, 9, 0),
      offsetIso(4, 21, 0),
      offsetIso(2, 23, 59),
      120,
      1,
      2,
      4,
      0,
      'approved',
      1,
      'indigo',
      JSON.stringify(['AI/ML', 'Full-Stack', 'Prizes', 'Free Meals']),
      JSON.stringify([
        { time: 'Day 1 · 09:00', title: 'Check-in, Team Formation & Opening Keynote' },
        { time: 'Day 1 · 11:00', title: 'Hacking Begins + API Credits Distribution' },
        { time: 'Day 1 · 20:00', title: 'Mentor Architecture Checkpoint' },
        { time: 'Day 2 · 16:00', title: 'Project Freeze & Top 10 Live Demos' },
      ]),
      JSON.stringify([
        { name: 'Priya Nair', role: 'Staff ML Engineer, CloudScale' },
        { name: 'Marcus Chen', role: 'Founder, DevFlow Labs' },
      ]),
      1
    ).lastInsertRowid
  )

  const eWorkshop = Number(
    insertEvent.run(
      'Hands-On Autonomous Drones & Vision Lab',
      'autonomous-drones-vision-lab',
      'Program real-time obstacle avoidance with ROS 2 and edge neural inference in Lab 302.',
      'A practical 4-hour engineering lab where teams calibrate onboard cameras, deploy lightweight vision models, and fly micro-quads through an indoor obstacle course.',
      'Workshop',
      clubRobotics,
      vLab,
      orgTechId,
      offsetIso(5, 14, 0),
      offsetIso(5, 18, 0),
      offsetIso(4, 20, 0),
      4, // Intentionally tight capacity to demonstrate waitlist + auto-promotion!
      0,
      1,
      1,
      0,
      'approved',
      1,
      'cyan',
      JSON.stringify(['ROS 2', 'Computer Vision', 'Hardware', 'Certificate']),
      JSON.stringify([
        { time: '14:00', title: 'ROS 2 Telemetry & Sensor Calibration' },
        { time: '15:30', title: 'Edge Object Detection Pipeline' },
        { time: '17:00', title: 'Live Flight Ring Trials' },
      ]),
      JSON.stringify([{ name: 'Dr. Kenji Sato', role: 'Robotics Lab Director' }]),
      1
    ).lastInsertRowid
  )

  const eCultural = Number(
    insertEvent.run(
      'Aurora Unplugged: Starlight Acoustic & Indie Night',
      'aurora-unplugged-starlight-night',
      'Live campus bands, spoken-word sets, lantern installations, and artisan food stalls under the quad.',
      'Celebrate mid-semester with an open-air concert featuring five student indie bands, interactive light projections, and a community acoustic jam session.',
      'Cultural',
      clubCulture,
      vAmph,
      orgCulturalId,
      offsetIso(7, 18, 30),
      offsetIso(7, 22, 30),
      offsetIso(7, 16, 0),
      450,
      0,
      1,
      1,
      19900,
      'approved',
      1,
      'rose',
      JSON.stringify(['Live Music', 'Open Air', 'Food Stalls']),
      JSON.stringify([
        { time: '18:30', title: 'Gates Open & Acoustic Warm-up' },
        { time: '19:30', title: 'Student Indie Showcase' },
        { time: '21:15', title: 'Headliner Set & Lantern Finale' },
      ]),
      JSON.stringify([
        { name: 'The Velvet Echoes', role: 'Campus Headliner Band' },
        { name: 'Maya Lin', role: 'Creative Director' },
      ]),
      0
    ).lastInsertRowid
  )

  const ePitch = Number(
    insertEvent.run(
      'Founder Spark: Campus Startup Pitch Arena',
      'founder-spark-pitch-arena',
      'Pitch your MVP to seed investors and alumni founders for ₹5,00,000 in non-dilutive micro-grants.',
      'Ten shortlisted student ventures deliver 5-minute pitches followed by rapid-fire Q&A from active seed angels. Audience members vote for the People’s Choice Grant.',
      'Seminar',
      clubEcell,
      vSeminar,
      adminId,
      offsetIso(9, 15, 0),
      offsetIso(9, 18, 30),
      offsetIso(8, 18, 0),
      110,
      1,
      1,
      3,
      0,
      'approved',
      0,
      'amber',
      JSON.stringify(['Startups', 'VC Panel', 'Networking']),
      JSON.stringify([
        { time: '15:00', title: 'Fireside Chat: Zero to First 1,000 Users' },
        { time: '16:00', title: 'Top 10 Startup Pitches' },
        { time: '17:45', title: 'Micro-Grant Awards & Mixer' },
      ]),
      JSON.stringify([
        { name: 'Elena Vance', role: 'Dean & Incubator Chair' },
        { name: 'Liam O’Connor', role: 'Partner, Horizon Seed' },
      ]),
      1
    ).lastInsertRowid
  )

  const eSports = Number(
    insertEvent.run(
      'Titans Night Hoops & Valorant Showdown',
      'titans-night-hoops-valorant',
      'Floodlit 3v3 basketball bracket paired with a live LAN Valorant finals inside Titans Arena.',
      'Dual-track championship evening with live shoutcasting, halftime shootouts, and championship trophies for winning squads.',
      'Sports',
      clubSports,
      vArena,
      orgCulturalId,
      offsetIso(11, 17, 0),
      offsetIso(11, 21, 30),
      offsetIso(10, 23, 59),
      200,
      1,
      3,
      5,
      29900,
      'approved',
      0,
      'emerald',
      JSON.stringify(['3v3 Hoops', 'Esports LAN', 'Trophy']),
      JSON.stringify([
        { time: '17:00', title: 'Squad Check-In & Warmups' },
        { time: '18:00', title: 'Quarterfinals & Esports Semis' },
        { time: '20:30', title: 'Championship Finals & Medals' },
      ]),
      JSON.stringify([{ name: 'Coach Jordan Reed', role: 'Athletics Director' }]),
      1
    ).lastInsertRowid
  )

  const eDesign = Number(
    insertEvent.run(
      'Design Systems & Motion Craft Critique',
      'design-systems-motion-critique',
      'Interactive UI architecture studio covering accessible typography, tokens, and micro-interactions.',
      'Bring your portfolio or side-project Figma file for live teardown sessions and hands-on prototyping in the Atelier Design Studio.',
      'Tech Talk',
      clubAcm,
      vStudio,
      orgTechId,
      offsetIso(14, 13, 30),
      offsetIso(14, 16, 30),
      offsetIso(13, 18, 0),
      40,
      0,
      1,
      1,
      0,
      'approved',
      0,
      'violet',
      JSON.stringify(['UI/UX', 'Accessibility', 'Portfolio']),
      JSON.stringify([
        { time: '13:30', title: 'Design Token Architecture' },
        { time: '14:45', title: 'Live Portfolio Teardowns' },
      ]),
      JSON.stringify([{ name: 'Nadia Patel', role: 'Principal Product Designer' }]),
      1
    ).lastInsertRowid
  )

  // Pending event for Admin approval workflow showcase!
  insertEvent.run(
    'Quantum Computing Primer & Qiskit Jam',
    'quantum-computing-qiskit-jam',
    'Introduction to quantum gates, Bell states, and running circuits on real quantum backends.',
    'Proposed student-led workshop awaiting Dean Office approval and venue confirmation.',
    'Workshop',
    clubRobotics,
    vSeminar,
    orgTechId,
    offsetIso(18, 10, 0),
    offsetIso(18, 13, 0),
    offsetIso(17, 18, 0),
    80,
    0,
    1,
    1,
    0,
    'pending',
    0,
    'indigo',
    JSON.stringify(['Quantum', 'Qiskit', 'Research']),
    JSON.stringify([{ time: '10:00', title: 'Quantum Circuits 101' }]),
    JSON.stringify([{ name: 'Aarav Sharma', role: 'ACM Lead' }]),
    1
  )

  // Past completed event so Students have verifiable check-ins, certificates & reviews!
  const ePast = Number(
    insertEvent.run(
      'Cloud Native & Kubernetes Bootcamp',
      'cloud-native-kubernetes-bootcamp',
      'Full-day intensive on containerization, CI/CD pipelines, and resilient microservices.',
      'Completed hands-on bootcamp where participants deployed production-ready services with health checks, observability, and zero-downtime rollouts.',
      'Workshop',
      clubAcm,
      vLab,
      orgTechId,
      offsetIso(-6, 10, 0),
      offsetIso(-6, 16, 0),
      offsetIso(-7, 23, 59),
      55,
      0,
      1,
      1,
      0,
      'approved',
      0,
      'cyan',
      JSON.stringify(['Docker', 'Kubernetes', 'DevOps']),
      JSON.stringify([
        { time: '10:00', title: 'Containers & Multi-stage Builds' },
        { time: '13:30', title: 'Ingress, Probes & Scaling' },
      ]),
      JSON.stringify([{ name: 'Aarav Sharma', role: 'ACM Lead' }]),
      1
    ).lastInsertRowid
  )

  // Seed Registrations (including waitlist demonstration on eWorkshop!)
  const insertReg = db.prepare(`
    INSERT INTO registrations (
      event_id, user_id, ticket_code, qr_signature, status, team_name, team_members_json, notes, checked_in_at, checked_in_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const addSeedReg = (
    eventId: number,
    userId: number,
    status: 'confirmed' | 'waitlisted',
    teamName = '',
    members: string[] = [],
    checkedIn = false
  ) => {
    const code = generateTicketCode()
    const sig = signTicket(code, eventId, userId)
    insertReg.run(
      eventId,
      userId,
      code,
      sig,
      status,
      teamName,
      JSON.stringify(members),
      '',
      checkedIn ? offsetIso(-6, 10, 12) : null,
      checkedIn ? orgTechId : null
    )
  }

  // Student 1 registrations
  addSeedReg(eHackathon, studentId, 'confirmed', 'ByteBenders', ['Rohan Kapoor', 'Sofia Alvarez'])
  addSeedReg(eCultural, studentId, 'confirmed')
  addSeedReg(ePast, studentId, 'confirmed', '', [], true) // Checked-in -> unlocks certificate & review!

  // Fill eWorkshop capacity (4) so next student sees live waitlist behavior, and Student 1 isn't registered yet
  addSeedReg(eWorkshop, orgCulturalId, 'confirmed')
  addSeedReg(eWorkshop, studentTwoId, 'confirmed')
  addSeedReg(eWorkshop, adminId, 'confirmed')
  addSeedReg(eWorkshop, orgTechId, 'confirmed')

  // Extra attendees for analytics richness
  addSeedReg(eHackathon, studentTwoId, 'confirmed', 'QuantumCrew', ['Sofia Alvarez'])
  addSeedReg(ePitch, studentTwoId, 'confirmed', 'VoltSense', ['Sofia Alvarez'])
  addSeedReg(eSports, studentTwoId, 'confirmed', 'TitansFive', ['Sofia Alvarez', 'Rohan Kapoor', 'Maya Lin'])
  addSeedReg(ePast, studentTwoId, 'confirmed', '', [], true)

  // Bookmarks & Club Follows
  db.prepare('INSERT INTO bookmarks (event_id, user_id) VALUES (?, ?)').run(eDesign, studentId)
  db.prepare('INSERT INTO bookmarks (event_id, user_id) VALUES (?, ?)').run(ePitch, studentId)
  db.prepare('INSERT INTO club_followers (club_id, user_id) VALUES (?, ?)').run(clubAcm, studentId)
  db.prepare('INSERT INTO club_followers (club_id, user_id) VALUES (?, ?)').run(clubRobotics, studentId)

  // Announcements
  const insertAnn = db.prepare(`
    INSERT INTO announcements (event_id, author_id, title, message, priority)
    VALUES (?, ?, ?, ?, ?)
  `)
  insertAnn.run(
    eHackathon,
    orgTechId,
    'API Credits & Hardware Kit Pickup Open',
    'Registered HackHorizon teams can pick up badge lanyards and NFC kits at Academic Block A desk starting 8:15 AM.',
    'important'
  )
  insertAnn.run(
    null,
    adminId,
    'Spring Semester Venue Booking Window Open',
    'Club leads may now submit Spring Tech & Cultural events for Dean Office approval with real-time venue clash checks.',
    'info'
  )

  // Notifications for student
  const insertNotif = db.prepare(`
    INSERT INTO notifications (user_id, title, message, type, link_event_id, is_read)
    VALUES (?, ?, ?, ?, ?, ?)
  `)
  insertNotif.run(
    studentId,
    'Certificate Ready: Cloud Native Bootcamp',
    'Your verified attendance certificate for Cloud Native & Kubernetes Bootcamp is ready to download in My Hub.',
    'certificate',
    ePast,
    0
  )
  insertNotif.run(
    studentId,
    'HackHorizon Team Confirmed',
    'Team ByteBenders is confirmed for HackHorizon 2026. View your QR pass anytime.',
    'ticket',
    eHackathon,
    0
  )

  // Feedback on past event
  db.prepare('INSERT INTO feedback (event_id, user_id, rating, comment) VALUES (?, ?, ?, ?)').run(
    ePast,
    studentId,
    5,
    'Super practical labs — deploying containers with real health checks made everything click.'
  )
  db.prepare('INSERT INTO feedback (event_id, user_id, rating, comment) VALUES (?, ?, ?, ?)').run(
    ePast,
    studentTwoId,
    5,
    'Great pacing and mentors actually helped debug our configs live!'
  )

  console.log('[db] Seed completed successfully.')
}

function seedV2Extras(db: DatabaseSync): void {
  const promoCount = db.prepare('SELECT COUNT(*) AS count FROM promo_codes').get() as { count: number }
  if (promoCount.count === 0) {
    const insertPromo = db.prepare(
      `INSERT INTO promo_codes (code, discount_percent, description) VALUES (?, ?, ?)`
    )
    insertPromo.run('EARLYBIRD20', 20, '20% early-bird campus pass discount')
    insertPromo.run('STUDENT50', 50, '50% student club member discount')
    insertPromo.run('CAMPUSFREE', 100, '100% full scholarship waiver')
  }

  const payCount = db.prepare('SELECT COUNT(*) AS count FROM payments').get() as { count: number }
  if (payCount.count === 0) {
    const paidRegs = db
      .prepare(
        `SELECT r.id AS reg_id, r.event_id, r.user_id, r.team_name, r.team_members_json, e.fee_cents
         FROM registrations r
         JOIN events e ON e.id = r.event_id
         WHERE e.fee_cents > 0 AND r.status = 'confirmed'`
      )
      .all() as Array<{
      reg_id: number
      event_id: number
      user_id: number
      team_name: string
      team_members_json: string
      fee_cents: number
    }>

    const insertPay = db.prepare(
      `INSERT INTO payments (
        registration_id, event_id, user_id, provider, transaction_ref, payment_method,
        subtotal_cents, discount_cents, amount_cents, currency, status, team_name, team_members_json,
        card_last4, paid_at
      ) VALUES (?, ?, ?, 'campuspay', ?, 'card', ?, 0, ?, 'INR', 'paid', ?, ?, '4242', datetime('now'))`
    )

    paidRegs.forEach((row, idx) => {
      insertPay.run(
        row.reg_id,
        row.event_id,
        row.user_id,
        `PAY-SEED-${1001 + idx}`,
        row.fee_cents,
        row.fee_cents,
        row.team_name,
        row.team_members_json
      )
    })
  }

  const qaCount = db.prepare('SELECT COUNT(*) AS count FROM event_questions').get() as { count: number }
  if (qaCount.count === 0) {
    const hack = db
      .prepare("SELECT id, organizer_id FROM events WHERE slug = 'hackhorizon-2026'")
      .get() as { id: number; organizer_id: number } | undefined
    const cultural = db
      .prepare("SELECT id, organizer_id FROM events WHERE slug = 'aurora-unplugged-starlight-night'")
      .get() as { id: number; organizer_id: number } | undefined
    const student = db
      .prepare("SELECT id FROM users WHERE email = 'student@campus.edu'")
      .get() as { id: number } | undefined

    if (hack && student) {
      db.prepare(
        `INSERT INTO event_questions (event_id, user_id, question, answer, answered_by, answered_at, upvotes)
         VALUES (?, ?, ?, ?, ?, datetime('now'), ?)`
      ).run(
        hack.id,
        student.id,
        'Will extension cords and hardware sensor kits be available at the venue?',
        'Yes! Every table in Grand Turing Auditorium gets a 6-socket power strip, and NFC/IoT kits are available at the check-in desk.',
        hack.organizer_id,
        14
      )
      db.prepare(
        `INSERT INTO event_questions (event_id, user_id, question, upvotes)
         VALUES (?, ?, ?, ?)`
      ).run(
        hack.id,
        student.id,
        'Can cross-department teams participate together (e.g. CS + Mechanical)?',
        9
      )
    }
    if (cultural && student) {
      db.prepare(
        `INSERT INTO event_questions (event_id, user_id, question, answer, answered_by, answered_at, upvotes)
         VALUES (?, ?, ?, ?, ?, datetime('now'), ?)`
      ).run(
        cultural.id,
        student.id,
        'Does the EARLYBIRD20 promo code work on Aurora Unplugged tickets?',
        'Yes, apply EARLYBIRD20 or STUDENT50 at checkout for an instant discount!',
        cultural.organizer_id,
        11
      )
    }
  }

  // Migrate any existing seeded USD fees/currency to INR automatically
  db.prepare(
    "UPDATE events SET fee_cents = 19900 WHERE slug = 'aurora-unplugged-starlight-night' AND fee_cents = 500"
  ).run()
  db.prepare(
    "UPDATE events SET fee_cents = 29900 WHERE slug = 'titans-night-hoops-valorant' AND fee_cents = 1000"
  ).run()
  db.prepare(
    "UPDATE payments SET subtotal_cents = 19900, amount_cents = 19900, currency = 'INR' WHERE currency = 'USD' AND amount_cents = 500"
  ).run()
  db.prepare(
    "UPDATE payments SET subtotal_cents = 29900, amount_cents = 29900, currency = 'INR' WHERE currency = 'USD' AND amount_cents = 1000"
  ).run()
  db.prepare(
    "UPDATE events SET summary = 'Build AI-native solutions for sustainability, campus mobility, and EdTech with ₹2,50,000 in prizes.' WHERE slug = 'hackhorizon-2026' AND summary LIKE '%$5,000%'"
  ).run()
  db.prepare(
    "UPDATE events SET summary = 'Pitch your MVP to seed investors and alumni founders for ₹5,00,000 in non-dilutive micro-grants.' WHERE slug = 'founder-spark-pitch-arena' AND summary LIKE '%$15,000%'"
  ).run()
  db.prepare("UPDATE payments SET currency = 'INR' WHERE currency = 'USD'").run()
}
