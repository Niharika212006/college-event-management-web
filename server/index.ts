import fs from 'node:fs'
import path from 'node:path'
import cors from 'cors'
import express, { type NextFunction, type Request, type Response } from 'express'
import { initDb, getDb } from './db.js'
import authRoutes from './routes/auth.js'
import eventsRoutes from './routes/events.js'
import registrationsRoutes from './routes/registrations.js'
import paymentsRoutes from './routes/payments.js'
import campusRoutes from './routes/campus.js'

const app = express()
const PORT = Number(process.env.PORT || 4000)

initDb()

// Security & proxy headers
app.set('trust proxy', 1)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  next()
})

const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)

app.use(
  cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
    credentials: true,
  })
)

app.use(express.json({ limit: '1mb' }))

// Health check for Render / Railway / Docker
app.get('/api/health', (_req, res) => {
  try {
    const db = getDb()
    const stats = db
      .prepare("SELECT COUNT(*) AS approvedEvents FROM events WHERE status = 'approved'")
      .get() as { approvedEvents: number }
    res.json({
      status: 'ok',
      service: 'campuspulse-api',
      uptimeSeconds: Math.round(process.uptime()),
      approvedEvents: stats.approvedEvents,
      timestamp: new Date().toISOString(),
    })
  } catch (err) {
    res.status(500).json({ status: 'error', error: (err as Error).message })
  }
})

// API Routes
app.use('/api/auth', authRoutes)
app.use('/api/events', eventsRoutes)
app.use('/api/registrations', registrationsRoutes)
app.use('/api/payments', paymentsRoutes)
app.use('/api', campusRoutes)

// Unknown API routes return clean JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' })
})

// Serve built Vue SPA in production
const distDir = path.resolve(process.cwd(), 'dist')
if (fs.existsSync(distDir)) {
  app.use(
    '/assets',
    express.static(path.join(distDir, 'assets'), { maxAge: '7d', immutable: true })
  )
  app.use(
    express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')
        }
      },
    })
  )
  // Express 5 wildcard syntax
  app.get('/{*splat}', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')
    res.sendFile(path.join(distDir, 'index.html'))
  })
} else {
  app.get('/', (_req, res) => {
    res.json({
      message: 'CampusPulse API is running. Run "npm run build" or use Vite dev server on :5173.',
    })
  })
}

// Global Error Handler
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[server error]', err)
  const message = err instanceof Error ? err.message : 'Internal server error'
  res.status(500).json({ error: message })
})

app.listen(PORT, () => {
  console.log(`[server] CampusPulse full-stack server listening on http://localhost:${PORT}`)
})
