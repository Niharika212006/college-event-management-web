# CampusPulse — Full-Stack College Event Management Platform

A production-ready full-stack College Event Management Platform built with **Vue 3 + TypeScript + Vite** on the frontend and **Node.js (22+) + Express 5 + SQLite (`node:sqlite`)** on the backend, served together as a unified application.

## Key Features

- **Role-Based Authentication & Profiles**: JWT + `scrypt` password hashing with Student, Club Organizer, and Admin roles (plus 1-click demo accounts in the Sign In modal).
- **Event Discovery & Calendar**: Search, category/fee/timeframe/club filtering, sorting, interactive monthly calendar, and `.ics` calendar export.
- **Registration, Teams & Waitlist Auto-Promotion**: Solo and team event registrations, capacity tracking, automatic waitlist placement when full, and transactional waitlist auto-promotion on cancellation.
- **Scannable Digital QR Passes & Check-In Desk**: Tamper-evident HMAC-signed QR SVG tickets (`CP-XXXX-XXXX`), camera QR scanning (`BarcodeDetector`) + manual verification, attendee roster search, and CSV export.
- **Venue Clash Detection & Admin Approvals**: Real-time backend overlap check prevents double-booking venues; organizer submissions enter an Admin approval queue with in-app notifications.
- **Certificates & Post-Event Reviews**: Verified check-ins unlock printable participation certificates and 5-star attendee reviews.
- **Clubs Directory & Analytics Command Center**: Follow campus clubs, track KPIs, category distribution charts, and event utilization tables.
- **Accessible & Theme-Aware UI**: System / Light / Dark color-scheme switching, native `<dialog>` modals, `:user-invalid` validation, and responsive container-query tables.

## Local Development

Requirements: **Node.js >= 22.13.0**

```bash
npm install
npm run dev
```

- Frontend dev server: `http://localhost:5173` (proxies `/api` to `:4000`)
- Backend API server: `http://localhost:4000`
- Database auto-initializes and seeds at `./data/college_events.db` on first start.

## Production Build & Unified Start

```bash
npm run typecheck
npm run build
npm start
```

The Express server listens on `PORT` (default `4000`), serves the built SPA from `dist/`, exposes `/api/*`, and provides `/api/health`.

## Demo Credentials (Auto-Seeded)

- **Student**: `student@campus.edu` / `Student@123`
- **Organizer**: `organizer@campus.edu` / `Organizer@123`
- **Admin**: `admin@campus.edu` / `Admin@123`

## Deployment

- **Render**: Blueprint included in `render.yaml` (`npm ci && npm run build`, `npm start`, health check `/api/health`).
- **Docker**: Multi-stage `Dockerfile` included (`docker build -t campuspulse . && docker run -p 4000:4000 -e JWT_SECRET=your-secret campuspulse`).
- **Railway / VPS**: Set `NODE_ENV=production`, `JWT_SECRET=<random-secret>`, and run `npm run build && npm start`.
