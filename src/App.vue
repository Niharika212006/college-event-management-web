<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  CalendarDays,
  Compass,
  Filter,
  Megaphone,
  PlusCircle,
  Search,
  Sparkles,
  Ticket,
  X,
} from 'lucide-vue-next'
import AppNavbar, { type ActiveTab } from './components/AppNavbar.vue'
import EventCard from './components/EventCard.vue'
import AuthDialog from './components/AuthDialog.vue'
import EventDetailDialog from './components/EventDetailDialog.vue'
import TicketPassDialog from './components/TicketPassDialog.vue'
import EventEditorDialog from './components/EventEditorDialog.vue'
import PaymentGatewayPage, { type GatewayOrder } from './components/PaymentGatewayPage.vue'
import CalendarView from './components/CalendarView.vue'
import ClubsDirectoryView from './components/ClubsDirectoryView.vue'
import MyHubView from './components/MyHubView.vue'
import CheckInScannerView from './components/CheckInScannerView.vue'
import AnalyticsDashboard from './components/AnalyticsDashboard.vue'
import ToastRegion from './components/ToastRegion.vue'
import { apiRequest, ApiError } from './services/api'
import { useAuth } from './composables/useAuth'
import { useToast } from './composables/useToast'
import type { AnnouncementItem, CampusEvent } from './types'

const activeTab = ref<ActiveTab>('discover')
const events = ref<CampusEvent[]>([])
const announcements = ref<AnnouncementItem[]>([])
const loadingEvents = ref(true)

// Discovery Filters
const searchQuery = ref('')
const selectedCategory = ref('all')
const selectedTime = ref<'upcoming' | 'past' | 'all'>('upcoming')
const selectedFee = ref<'all' | 'free' | 'paid'>('all')
const selectedClubId = ref<number | 'all'>('all')
const sortBy = ref<'date_asc' | 'popular' | 'newest'>('date_asc')

const authDialogRef = ref<InstanceType<typeof AuthDialog> | null>(null)
const detailDialogRef = ref<InstanceType<typeof EventDetailDialog> | null>(null)
const ticketDialogRef = ref<InstanceType<typeof TicketPassDialog> | null>(null)
const editorDialogRef = ref<InstanceType<typeof EventEditorDialog> | null>(null)
const hubViewRef = ref<InstanceType<typeof MyHubView> | null>(null)
const analyticsRef = ref<InstanceType<typeof AnalyticsDashboard> | null>(null)

const gatewayOrder = ref<GatewayOrder | null>(null)
const pendingGatewayOrder = ref<GatewayOrder | null>(null)

const { isAuthenticated, isOrganizer, refreshSession } = useAuth()
const { pushToast } = useToast()

const categories = ['all', 'Hackathon', 'Workshop', 'Tech Talk', 'Cultural', 'Seminar', 'Sports']

const filteredEvents = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const now = Date.now()

  const list = events.value.filter((ev) => {
    if (selectedCategory.value !== 'all' && ev.category !== selectedCategory.value) return false
    if (selectedClubId.value !== 'all' && ev.clubId !== selectedClubId.value) return false
    if (selectedFee.value === 'free' && ev.feeCents > 0) return false
    if (selectedFee.value === 'paid' && ev.feeCents === 0) return false

    const endMs = new Date(ev.endAt).getTime()
    if (selectedTime.value === 'upcoming' && endMs < now) return false
    if (selectedTime.value === 'past' && endMs >= now) return false

    if (q) {
      const hay = `${ev.title} ${ev.summary} ${ev.clubName} ${ev.venueName} ${ev.tags.join(' ')}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  return [...list].sort((a, b) => {
    if (sortBy.value === 'popular') {
      return b.confirmedCount - a.confirmedCount || Date.parse(a.startAt) - Date.parse(b.startAt)
    }
    if (sortBy.value === 'newest') {
      return Date.parse(b.createdAt) - Date.parse(a.createdAt)
    }
    return Number(b.featured) - Number(a.featured) || Date.parse(a.startAt) - Date.parse(b.startAt)
  })
})

const upcomingCount = computed(
  () => events.value.filter((e) => e.status === 'approved' && new Date(e.endAt).getTime() >= Date.now()).length
)

const totalSeatsClaimed = computed(() =>
  events.value.reduce((acc, e) => acc + e.confirmedCount, 0)
)

async function loadData() {
  loadingEvents.value = true
  try {
    const [evRes, annRes] = await Promise.all([
      apiRequest<{ events: CampusEvent[] }>('/api/events'),
      apiRequest<{ announcements: AnnouncementItem[] }>('/api/announcements'),
    ])
    events.value = evRes.events
    announcements.value = annRes.announcements
  } catch (err) {
    pushToast('Unable to load events', err instanceof ApiError ? err.message : 'Check server connection', 'error')
  } finally {
    loadingEvents.value = false
  }
}

async function handleBookmarkToggle(ev: CampusEvent) {
  if (!isAuthenticated.value) {
    authDialogRef.value?.open('login')
    return
  }
  try {
    const res = await apiRequest<{ bookmarked: boolean }>(`/api/events/${ev.id}/bookmark`, {
      method: 'POST',
    })
    ev.isBookmarked = res.bookmarked
    pushToast(res.bookmarked ? 'Saved to My Hub' : 'Removed from Saved', ev.title, 'info', 2600)
  } catch (err) {
    pushToast('Action failed', err instanceof ApiError ? err.message : 'Error', 'error')
  }
}

function resetFilters() {
  searchQuery.value = ''
  selectedCategory.value = 'all'
  selectedTime.value = 'upcoming'
  selectedFee.value = 'all'
  selectedClubId.value = 'all'
  sortBy.value = 'date_asc'
}

function handleClubFilter(clubId: number) {
  selectedClubId.value = clubId
  selectedTime.value = 'all'
  activeTab.value = 'discover'
}

function openPaymentGateway(order: GatewayOrder) {
  if (!isAuthenticated.value) {
    pendingGatewayOrder.value = order
    authDialogRef.value?.open('login')
    return
  }
  gatewayOrder.value = order
  activeTab.value = 'checkout'
  window.history.pushState({ tab: 'checkout', eventId: order.event.id }, '', `/checkout?event=${order.event.id}`)
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function exitPaymentGateway(nextTab: ActiveTab = 'discover') {
  activeTab.value = nextTab
  if (window.location.pathname === '/checkout') {
    window.history.pushState({ tab: nextTab }, '', '/')
  }
}

async function handleAuthenticated() {
  await refreshAll()
  if (pendingGatewayOrder.value) {
    const next = pendingGatewayOrder.value
    pendingGatewayOrder.value = null
    gatewayOrder.value = next
    activeTab.value = 'checkout'
    window.history.pushState({ tab: 'checkout', eventId: next.event.id }, '', `/checkout?event=${next.event.id}`)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
}

async function refreshAll() {
  await Promise.all([loadData(), refreshSession()])
  hubViewRef.value?.reload()
  analyticsRef.value?.reload()
}

// Keep document title updated for SPA accessibility
watch(activeTab, (tab) => {
  const titles: Record<ActiveTab, string> = {
    discover: 'Discover Events | CampusPulse',
    calendar: 'Event Calendar | CampusPulse',
    clubs: 'Campus Clubs | CampusPulse',
    hub: 'My Passes & Hub | CampusPulse',
    checkin: 'Check-In Desk | CampusPulse',
    analytics: 'Analytics & Approvals | CampusPulse',
    checkout: 'CampusPay Checkout (INR) | CampusPulse',
  }
  document.title = titles[tab]
})

onMounted(async () => {
  await refreshSession()
  await loadData()

  const params = new URLSearchParams(window.location.search)
  const stripeSessionId = params.get('stripe_session_id')
  const sharedEventId = params.get('event')

  if (stripeSessionId && isAuthenticated.value) {
    try {
      await apiRequest('/api/payments/verify-stripe', {
        method: 'POST',
        body: JSON.stringify({ sessionId: stripeSessionId }),
      })
      pushToast('Stripe Payment Confirmed', 'Your QR pass is ready in My Hub.', 'success')
      await refreshAll()
      activeTab.value = 'hub'
    } catch (err) {
      pushToast('Stripe Verification', err instanceof ApiError ? err.message : 'Unable to verify', 'error')
    }
    window.history.replaceState({}, '', '/')
  } else if (window.location.pathname === '/checkout' && sharedEventId && Number.isFinite(Number(sharedEventId))) {
    const found = events.value.find((e) => e.id === Number(sharedEventId))
    if (found) openPaymentGateway({ event: found })
  } else if (sharedEventId && Number.isFinite(Number(sharedEventId))) {
    detailDialogRef.value?.open(Number(sharedEventId))
  }

  window.addEventListener('popstate', () => {
    if (window.location.pathname !== '/checkout' && activeTab.value === 'checkout') {
      activeTab.value = 'discover'
    }
  })
})
</script>

<template>
  <a href="#main-content" class="skip-link visually-hidden">Skip to main content</a>

  <AppNavbar
    v-if="activeTab !== 'checkout'"
    v-model:active-tab="activeTab"
    @open-auth="authDialogRef?.open('login')"
    @open-create-event="editorDialogRef?.open()"
    @select-event="(id) => detailDialogRef?.open(id)"
  />

  <template v-if="activeTab === 'checkout'">
    <PaymentGatewayPage
      :order="gatewayOrder"
      @back="exitPaymentGateway('discover')"
      @completed="() => refreshAll()"
      @open-ticket="
        (regId) => {
          exitPaymentGateway('hub');
          ticketDialogRef?.open(regId);
        }
      "
    />
  </template>

  <main v-else id="main-content" tabindex="-1" class="container main-shell">
    <!-- DISCOVER TAB -->
    <template v-if="activeTab === 'discover'">
      <section class="hero-banner">
        <div class="hero-content">
          <span class="hero-kicker">
            <Sparkles :size="14" aria-hidden="true" />
            Campus Event Management Platform
          </span>
          <h1>Discover, Register &amp; Experience Campus Life</h1>
          <p class="hero-sub">
            Reserve seats for hackathons, labs, cultural nights, and seminars with instant QR passes,
            waitlist auto-promotion, and verified participation certificates.
          </p>
          <div class="hero-actions">
            <button type="button" class="btn btn-primary" @click="activeTab = 'calendar'">
              <CalendarDays :size="17" aria-hidden="true" />
              View Monthly Calendar
            </button>
            <button
              v-if="isOrganizer"
              type="button"
              class="btn btn-secondary"
              @click="editorDialogRef?.open()"
            >
              <PlusCircle :size="17" aria-hidden="true" />
              Host New Event
            </button>
            <button
              v-else-if="!isAuthenticated"
              type="button"
              class="btn btn-secondary"
              @click="authDialogRef?.open('login')"
            >
              <Ticket :size="17" aria-hidden="true" />
              Sign In / Demo Access
            </button>
            <button
              v-else
              type="button"
              class="btn btn-secondary"
              @click="activeTab = 'hub'"
            >
              <Ticket :size="17" aria-hidden="true" />
              Open My Passes
            </button>
          </div>
        </div>

        <div class="hero-stats">
          <div class="stat-pill">
            <strong>{{ upcomingCount }}</strong>
            <span>Upcoming Events</span>
          </div>
          <div class="stat-pill">
            <strong>{{ totalSeatsClaimed }}</strong>
            <span>Seats Reserved</span>
          </div>
          <div v-if="announcements.length > 0" class="hero-notice">
            <div class="notice-head">
              <Megaphone :size="15" aria-hidden="true" />
              <strong>{{ announcements[0]!.title }}</strong>
            </div>
            <p>{{ announcements[0]!.message }}</p>
          </div>
        </div>
      </section>

      <!-- Semantic Search & Filters -->
      <search class="filter-bar surface-card" aria-label="Filter campus events">
        <div class="search-row">
          <div class="search-input-wrap">
            <Search :size="17" aria-hidden="true" />
            <label for="ev-search" class="visually-hidden">Search events</label>
            <input
              id="ev-search"
              v-model="searchQuery"
              type="search"
              class="search-input"
              placeholder="Search events, clubs, venues, or #tags..."
            />
          </div>

          <div class="select-group">
            <label for="filter-time" class="visually-hidden">Timeframe</label>
            <select id="filter-time" v-model="selectedTime" class="form-select compact-select">
              <option value="upcoming">Upcoming</option>
              <option value="past">Past Events</option>
              <option value="all">All Dates</option>
            </select>

            <label for="filter-fee" class="visually-hidden">Entry fee</label>
            <select id="filter-fee" v-model="selectedFee" class="form-select compact-select">
              <option value="all">All Fees</option>
              <option value="free">Free Only</option>
              <option value="paid">Paid Tickets</option>
            </select>

            <label for="filter-sort" class="visually-hidden">Sort order</label>
            <select id="filter-sort" v-model="sortBy" class="form-select compact-select">
              <option value="date_asc">Soonest First</option>
              <option value="popular">Most Popular</option>
              <option value="newest">Recently Added</option>
            </select>
          </div>
        </div>

        <div class="category-strip">
          <span class="cat-icon-label">
            <Filter :size="14" aria-hidden="true" />
          </span>
          <button
            v-for="cat in categories"
            :key="cat"
            type="button"
            class="cat-chip"
            :aria-pressed="selectedCategory === cat"
            @click="selectedCategory = cat"
          >
            {{ cat === 'all' ? 'All Categories' : cat }}
          </button>

          <button
            v-if="selectedClubId !== 'all'"
            type="button"
            class="cat-chip club-filter-chip"
            @click="selectedClubId = 'all'"
          >
            Club Filter Active
            <X :size="13" aria-hidden="true" />
          </button>
        </div>
      </search>

      <!-- Event Grid -->
      <section aria-label="Events catalog">
        <div v-if="loadingEvents" class="state-box surface-card">
          Loading campus events...
        </div>

        <div v-else-if="filteredEvents.length === 0" class="state-box surface-card">
          <Compass :size="30" aria-hidden="true" />
          <h3>No events match your filters</h3>
          <p>Try clearing filters or switching from Upcoming to All Dates to see past workshops.</p>
          <button type="button" class="btn btn-secondary btn-sm" @click="resetFilters">
            Reset Filters
          </button>
        </div>

        <div v-else class="events-grid">
          <EventCard
            v-for="ev in filteredEvents"
            :key="ev.id"
            :event="ev"
            @open-detail="(item) => detailDialogRef?.open(item.id)"
            @register-direct="(item) => openPaymentGateway({ event: item })"
            @toggle-bookmark="handleBookmarkToggle"
            @open-ticket="(regId) => ticketDialogRef?.open(regId)"
          />
        </div>
      </section>
    </template>

    <!-- CALENDAR TAB -->
    <CalendarView
      v-else-if="activeTab === 'calendar'"
      :events="events"
      @open-detail="(item) => detailDialogRef?.open(item.id)"
    />

    <!-- CLUBS TAB -->
    <ClubsDirectoryView
      v-else-if="activeTab === 'clubs'"
      @filter-by-club="handleClubFilter"
      @open-auth="authDialogRef?.open('login')"
    />

    <!-- MY HUB TAB -->
    <MyHubView
      v-else-if="activeTab === 'hub'"
      ref="hubViewRef"
      :events="events"
      @open-auth="authDialogRef?.open('login')"
      @open-ticket="(regId, openCert) => ticketDialogRef?.open(regId, openCert)"
      @open-detail="(item) => detailDialogRef?.open(item.id)"
    />

    <!-- CHECK-IN DESK TAB -->
    <CheckInScannerView
      v-else-if="activeTab === 'checkin' && isOrganizer"
      :events="events"
    />

    <!-- ANALYTICS TAB -->
    <AnalyticsDashboard
      v-else-if="activeTab === 'analytics' && isOrganizer"
      ref="analyticsRef"
      @events-changed="refreshAll"
    />
  </main>

  <footer v-if="activeTab !== 'checkout'" class="site-footer">
    <div class="container footer-inner">
      <p>
        <strong>CampusPulse</strong> — Full-Stack College Event Management Platform · QR Passes, Waitlists,
        Venue Clash Detection &amp; Analytics
      </p>
      <p class="footer-note">Powered by Vue 3, TypeScript, Express &amp; SQLite</p>
    </div>
  </footer>

  <!-- Modals -->
  <AuthDialog ref="authDialogRef" @authenticated="handleAuthenticated" />
  <EventDetailDialog
    ref="detailDialogRef"
    @updated="refreshAll"
    @open-auth="authDialogRef?.open('login')"
    @open-ticket="(regId) => ticketDialogRef?.open(regId)"
    @open-edit="(ev) => editorDialogRef?.open(ev)"
    @open-checkout="(order) => openPaymentGateway(order)"
  />
  <TicketPassDialog ref="ticketDialogRef" @cancelled="refreshAll" />
  <EventEditorDialog ref="editorDialogRef" @saved="refreshAll" />
  <ToastRegion />
</template>

<style scoped>
.main-shell {
  padding-block: 1.5rem 3rem;
  display: flex;
  flex-direction: column;
  gap: 1.35rem;
}

.hero-banner {
  display: grid;
  grid-template-columns: 1.45fr 1fr;
  gap: 1.5rem;
  padding: 1.85rem;
  border-radius: var(--radius-xl);
  background:
    radial-gradient(circle at top right, rgba(6, 182, 212, 0.2), transparent 55%),
    radial-gradient(circle at bottom left, rgba(79, 70, 229, 0.18), transparent 60%),
    var(--bg-surface);
  border: 1px solid var(--border-color);
  box-shadow: var(--shadow-md);
}

.hero-kicker {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.28rem 0.7rem;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand);
  font-size: 0.78rem;
  font-weight: 700;
}

.hero-content h1 {
  margin: 0.75rem 0 0.6rem;
  font-size: clamp(1.65rem, 3vw, 2.35rem);
  line-height: 1.15;
  letter-spacing: -0.03em;
}

.hero-sub {
  margin: 0 0 1.2rem;
  color: var(--text-secondary);
  max-inline-size: 56ch;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
}

.hero-stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
  align-content: start;
}

.stat-pill {
  padding: 0.95rem 1rem;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  border: 1px solid var(--border-color);
}

.stat-pill strong {
  display: block;
  font-size: 1.55rem;
  font-weight: 800;
  color: var(--brand);
}

.stat-pill span {
  font-size: 0.8rem;
  color: var(--text-secondary);
  font-weight: 600;
}

.hero-notice {
  grid-column: 1 / -1;
  padding: 0.95rem 1rem;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  border: 1px solid var(--border-color);
}

.notice-head {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  color: var(--brand);
  font-size: 0.86rem;
  margin-block-end: 0.3rem;
}

.hero-notice p {
  margin: 0;
  font-size: 0.82rem;
  color: var(--text-secondary);
}

.filter-bar {
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.search-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
}

.search-input-wrap {
  flex: 1 1 260px;
  display: flex;
  align-items: center;
  gap: 0.55rem;
  padding-inline: 0.85rem;
  min-block-size: 44px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--bg-elevated);
}

.search-input {
  border: 0;
  background: transparent;
  inline-size: 100%;
  outline: none;
}

.select-group {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.compact-select {
  inline-size: auto;
  min-inline-size: 132px;
}

.category-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45rem;
}

.cat-icon-label {
  display: inline-flex;
  color: var(--text-muted);
  margin-inline-end: 0.15rem;
}

.cat-chip {
  min-block-size: 34px;
  padding: 0.32rem 0.78rem;
  border-radius: 999px;
  border: 1px solid var(--border-color);
  background: var(--bg-elevated);
  color: var(--text-secondary);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
}

.cat-chip[aria-pressed='true'] {
  background: #4f46e5;
  color: #ffffff;
  border-color: #4f46e5;
}

.club-filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  background: var(--warning-soft);
  color: var(--warning);
}

.events-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 1.1rem;
}

.state-box {
  padding: 3rem 1.5rem;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.55rem;
  color: var(--text-secondary);
}

.state-box h3 {
  margin: 0.2rem 0 0;
  color: var(--text-primary);
}

.state-box p {
  margin: 0 0 0.5rem;
}

.site-footer {
  border-top: 1px solid var(--border-color);
  background: var(--bg-surface);
  padding-block: 1.35rem;
}

.footer-inner {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.84rem;
  color: var(--text-secondary);
}

.footer-inner p {
  margin: 0;
}

.footer-note {
  color: var(--text-muted);
}

@media (max-width: 900px) {
  .hero-banner {
    grid-template-columns: 1fr;
    padding: 1.3rem;
  }
}
</style>
