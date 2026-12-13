<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Bell,
  CalendarDays,
  Compass,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  QrCode,
  SlidersHorizontal,
  Sun,
  Monitor,
  Ticket,
  Users,
  CheckCheck,
  X,
} from 'lucide-vue-next'
import { useAuth } from '../composables/useAuth'
import { useTheme, type ThemeChoice } from '../composables/useTheme'

export type ActiveTab = 'discover' | 'calendar' | 'clubs' | 'hub' | 'checkin' | 'analytics' | 'checkout'

const props = defineProps<{
  activeTab: ActiveTab
}>()

const emit = defineEmits<{
  'update:activeTab': [tab: ActiveTab]
  openAuth: []
  openCreateEvent: []
  selectEvent: [eventId: number]
}>()

const {
  currentUser,
  userStats,
  notifications,
  isAuthenticated,
  isOrganizer,
  markAllNotificationsRead,
  logout,
} = useAuth()
const { themeChoice, resolvedScheme, setTheme } = useTheme()

const mobileMenuOpen = ref(false)
const showNotifs = ref(false)
const showPrefs = ref(false)

const navItems = computed(() => {
  const items: Array<{ id: ActiveTab; label: string; icon: unknown }> = [
    { id: 'discover', label: 'Discover', icon: Compass },
    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
    { id: 'clubs', label: 'Clubs', icon: Users },
    { id: 'hub', label: 'My Hub', icon: Ticket },
  ]
  if (isOrganizer.value) {
    items.push({ id: 'checkin', label: 'Check-In Desk', icon: QrCode })
    items.push({ id: 'analytics', label: 'Analytics', icon: LayoutDashboard })
  }
  return items
})

function selectTab(tab: ActiveTab) {
  emit('update:activeTab', tab)
  mobileMenuOpen.value = false
}

const themeOptions: Array<{ value: ThemeChoice; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]
</script>

<template>
  <header class="site-header">
    <div class="container header-inner">
      <a
        href="#main-content"
        class="brand-link"
        aria-label="CampusPulse Home"
        @click.prevent="selectTab('discover')"
      >
        <span class="brand-mark" aria-hidden="true">
          <CalendarDays :size="20" />
        </span>
        <span class="brand-text">
          <strong>CampusPulse</strong>
          <small>Event Hub</small>
        </span>
      </a>

      <nav class="primary-nav" aria-label="Primary">
        <ul class="nav-list" :class="{ 'is-open': mobileMenuOpen }">
          <li v-for="item in navItems" :key="item.id">
            <button
              type="button"
              class="nav-pill"
              :aria-current="props.activeTab === item.id ? 'page' : undefined"
              @click="selectTab(item.id)"
            >
              <component :is="item.icon" :size="16" aria-hidden="true" />
              <span>{{ item.label }}</span>
            </button>
          </li>
        </ul>
      </nav>

      <div class="header-actions">
        <button
          v-if="isOrganizer"
          type="button"
          class="btn btn-primary btn-sm create-btn"
          @click="emit('openCreateEvent')"
        >
          <PlusCircle :size="16" aria-hidden="true" />
          <span>Host Event</span>
        </button>

        <!-- Notifications Popover Trigger -->
        <div v-if="isAuthenticated" class="popover-anchor">
          <button
            type="button"
            class="icon-btn notif-btn"
            :aria-expanded="showNotifs"
            aria-label="Notifications"
            @click="
              showNotifs = !showNotifs;
              showPrefs = false;
            "
          >
            <Bell :size="18" aria-hidden="true" />
            <span v-if="userStats.unreadNotifications > 0" class="notif-dot">
              {{ userStats.unreadNotifications > 9 ? '9+' : userStats.unreadNotifications }}
            </span>
          </button>

          <div v-if="showNotifs" class="dropdown-panel surface-card" role="region" aria-label="Notifications">
            <div class="panel-head">
              <strong>Notifications</strong>
              <div class="panel-head-actions">
                <button
                  v-if="notifications.length > 0"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  @click="markAllNotificationsRead()"
                >
                  <CheckCheck :size="14" aria-hidden="true" />
                  <span>Mark read</span>
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  style="min-inline-size: 32px; min-block-size: 32px"
                  aria-label="Close notifications"
                  @click="showNotifs = false"
                >
                  <X :size="14" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div v-if="notifications.length === 0" class="empty-panel">
              No notifications yet.
            </div>
            <ul v-else class="notif-list">
              <li
                v-for="n in notifications.slice(0, 8)"
                :key="n.id"
                class="notif-row"
                :class="{ unread: !n.isRead }"
              >
                <button
                  type="button"
                  class="notif-item-btn"
                  @click="
                    if (n.linkEventId) emit('selectEvent', n.linkEventId);
                    showNotifs = false;
                  "
                >
                  <span class="notif-title">{{ n.title }}</span>
                  <span class="notif-desc">{{ n.message }}</span>
                </button>
              </li>
            </ul>
          </div>
        </div>

        <!-- Theme & Preferences Surface -->
        <div class="popover-anchor">
          <button
            type="button"
            class="icon-btn"
            :aria-expanded="showPrefs"
            aria-label="Appearance settings"
            @click="
              showPrefs = !showPrefs;
              showNotifs = false;
            "
          >
            <SlidersHorizontal :size="18" aria-hidden="true" />
          </button>

          <div v-if="showPrefs" class="dropdown-panel prefs-panel surface-card" role="region" aria-label="Appearance settings">
            <div class="panel-head">
              <strong>Appearance</strong>
              <button
                type="button"
                class="icon-btn"
                style="min-inline-size: 32px; min-block-size: 32px"
                aria-label="Close appearance settings"
                @click="showPrefs = false"
              >
                <X :size="14" aria-hidden="true" />
              </button>
            </div>
            <p class="prefs-hint">
              Current theme: <strong>{{ themeChoice === 'system' ? `System (${resolvedScheme})` : themeChoice }}</strong>
            </p>
            <div class="theme-segmented" role="group" aria-label="Color theme">
              <button
                v-for="opt in themeOptions"
                :key="opt.value"
                type="button"
                class="theme-opt"
                :aria-pressed="themeChoice === opt.value"
                @click="setTheme(opt.value)"
              >
                <Monitor v-if="opt.value === 'system'" :size="15" aria-hidden="true" />
                <Sun v-else-if="opt.value === 'light'" :size="15" aria-hidden="true" />
                <Moon v-else :size="15" aria-hidden="true" />
                <span>{{ opt.label }}</span>
              </button>
            </div>
          </div>
        </div>

        <!-- User Account / Auth -->
        <div v-if="isAuthenticated && currentUser" class="user-chip">
          <button type="button" class="user-info-btn" @click="selectTab('hub')">
            <span class="user-avatar" aria-hidden="true">{{ currentUser.name.charAt(0).toUpperCase() }}</span>
            <span class="user-meta">
              <span class="user-name">{{ currentUser.name.split(' ')[0] }}</span>
              <span class="user-role">{{ currentUser.role }}</span>
            </span>
          </button>
          <button
            type="button"
            class="icon-btn"
            aria-label="Sign out"
            @click="logout()"
          >
            <LogOut :size="16" aria-hidden="true" />
          </button>
        </div>

        <button
          v-else
          type="button"
          class="btn btn-primary btn-sm"
          @click="emit('openAuth')"
        >
          <LogIn :size="16" aria-hidden="true" />
          <span>Sign In</span>
        </button>

        <button
          type="button"
          class="icon-btn mobile-menu-btn"
          :aria-expanded="mobileMenuOpen"
          aria-label="Toggle navigation menu"
          @click="mobileMenuOpen = !mobileMenuOpen"
        >
          <X v-if="mobileMenuOpen" :size="18" aria-hidden="true" />
          <Menu v-else :size="18" aria-hidden="true" />
        </button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.site-header {
  position: sticky;
  inset-block-start: 0;
  z-index: 60;
  background: color-mix(in srgb, var(--bg-surface) 88%, transparent);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--border-color);
}

.header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.85rem;
  min-block-size: 68px;
}

.brand-link {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  text-decoration: none;
  color: var(--text-primary);
  flex-shrink: 0;
}

.brand-mark {
  display: grid;
  place-items: center;
  inline-size: 38px;
  block-size: 38px;
  border-radius: 11px;
  background: linear-gradient(135deg, #4f46e5, #06b6d4);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(79, 70, 229, 0.3);
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.1;
}

.brand-text strong {
  font-size: 1.04rem;
  font-weight: 800;
  letter-spacing: -0.02em;
}

.brand-text small {
  font-size: 0.72rem;
  color: var(--text-muted);
  font-weight: 600;
}

.primary-nav {
  display: flex;
  align-items: center;
}

.nav-list {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  list-style: none;
  margin: 0;
  padding: 0;
}

.nav-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.42rem;
  min-block-size: 38px;
  padding: 0.42rem 0.8rem;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.87rem;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.nav-pill:hover {
  background: var(--bg-muted);
  color: var(--text-primary);
}

.nav-pill[aria-current='page'] {
  background: var(--brand-soft);
  color: var(--brand);
  border-color: color-mix(in srgb, var(--brand) 35%, transparent);
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
}

.popover-anchor {
  position: relative;
}

.notif-btn {
  position: relative;
}

.notif-dot {
  position: absolute;
  inset-block-start: -4px;
  inset-inline-end: -4px;
  min-inline-size: 18px;
  block-size: 18px;
  padding-inline: 4px;
  border-radius: 999px;
  background: var(--danger);
  color: #ffffff;
  font-size: 0.68rem;
  font-weight: 800;
  display: grid;
  place-items: center;
}

.dropdown-panel {
  position: absolute;
  inset-block-start: calc(100% + 0.5rem);
  inset-inline-end: 0;
  inline-size: min(340px, calc(100dvw - 2rem));
  padding: 0.9rem;
  z-index: 80;
  box-shadow: var(--shadow-lg);
}

.prefs-panel {
  inline-size: min(290px, calc(100dvw - 2rem));
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding-block-end: 0.65rem;
  border-bottom: 1px solid var(--border-color);
}

.panel-head-actions {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.empty-panel {
  padding: 1.25rem 0.5rem;
  text-align: center;
  color: var(--text-muted);
  font-size: 0.88rem;
}

.notif-list {
  list-style: none;
  margin: 0.5rem 0 0;
  padding: 0;
  max-block-size: 320px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.notif-row {
  border-radius: var(--radius-sm);
}

.notif-row.unread {
  background: var(--brand-soft);
}

.notif-item-btn {
  inline-size: 100%;
  text-align: start;
  background: transparent;
  border: 0;
  padding: 0.55rem 0.65rem;
  border-radius: var(--radius-sm);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.notif-item-btn:hover {
  background: var(--bg-muted);
}

.notif-title {
  font-weight: 700;
  font-size: 0.84rem;
}

.notif-desc {
  font-size: 0.78rem;
  color: var(--text-secondary);
}

.prefs-hint {
  margin: 0.75rem 0 0.55rem;
  font-size: 0.82rem;
  color: var(--text-secondary);
}

.theme-segmented {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.35rem;
  background: var(--bg-muted);
  padding: 0.28rem;
  border-radius: var(--radius-sm);
}

.theme-opt {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.3rem;
  min-block-size: 36px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
}

.theme-opt[aria-pressed='true'] {
  background: var(--bg-surface);
  color: var(--text-primary);
  box-shadow: var(--shadow-sm);
}

.user-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}

.user-info-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.25rem 0.55rem 0.25rem 0.3rem;
  border-radius: 999px;
  border: 1px solid var(--border-color);
  background: var(--bg-elevated);
  cursor: pointer;
}

.user-avatar {
  inline-size: 30px;
  block-size: 30px;
  border-radius: 50%;
  background: #4f46e5;
  color: #ffffff;
  font-weight: 700;
  font-size: 0.85rem;
  display: grid;
  place-items: center;
}

.user-meta {
  display: flex;
  flex-direction: column;
  text-align: start;
  line-height: 1.1;
}

.user-name {
  font-size: 0.82rem;
  font-weight: 700;
}

.user-role {
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
  font-weight: 700;
}

.mobile-menu-btn {
  display: none;
}

@media (max-width: 1020px) {
  .mobile-menu-btn {
    display: inline-flex;
  }

  .user-meta {
    display: none;
  }

  .nav-list {
    display: none;
    position: absolute;
    inset-block-start: 68px;
    inset-inline: 0;
    flex-direction: column;
    align-items: stretch;
    padding: 0.85rem 1rem;
    background: var(--bg-surface);
    border-bottom: 1px solid var(--border-color);
    box-shadow: var(--shadow-lg);
  }

  .nav-list.is-open {
    display: flex;
  }

  .nav-pill {
    justify-content: flex-start;
    border-radius: var(--radius-sm);
    padding: 0.65rem 0.85rem;
  }
}

@media (max-width: 560px) {
  .create-btn span {
    display: none;
  }
}
</style>
