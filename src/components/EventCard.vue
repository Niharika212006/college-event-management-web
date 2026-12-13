<script setup lang="ts">
import { computed } from 'vue'
import {
  Award,
  Bookmark,
  Calendar,
  Clock,
  MapPin,
  QrCode,
  Star,
  Users,
  Sparkles,
} from 'lucide-vue-next'
import { formatInr } from '../utils/currency'
import type { CampusEvent } from '../types'

const props = defineProps<{
  event: CampusEvent
}>()

const emit = defineEmits<{
  openDetail: [event: CampusEvent]
  registerDirect: [event: CampusEvent]
  toggleBookmark: [event: CampusEvent]
  openTicket: [registrationId: number]
}>()

const formattedDate = computed(() => {
  const d = new Date(props.event.startAt)
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(d)
})

const formattedTime = computed(() => {
  const d = new Date(props.event.startAt)
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(d)
})

const isPast = computed(() => new Date(props.event.endAt) < new Date())

const fillPercent = computed(() => {
  if (!props.event.capacity) return 0
  return Math.min(100, Math.round((props.event.confirmedCount / props.event.capacity) * 100))
})

const seatsRemaining = computed(() => Math.max(0, props.event.capacity - props.event.confirmedCount))

const feeLabel = computed(() => {
  if (props.event.feeCents <= 0) return 'Free'
  return formatInr(props.event.feeCents)
})
</script>

<template>
  <article class="event-card surface-card">
    <div class="card-banner" :class="`theme-${event.bannerTheme || 'indigo'}`">
      <div class="banner-top">
        <span class="cat-pill">{{ event.category }}</span>
        <div class="banner-badges">
          <span v-if="event.featured" class="feat-pill">
            <Sparkles :size="12" aria-hidden="true" /> Featured
          </span>
          <button
            type="button"
            class="bookmark-btn"
            :aria-pressed="event.isBookmarked"
            :aria-label="event.isBookmarked ? `Remove bookmark for ${event.title}` : `Bookmark ${event.title}`"
            @click.stop="emit('toggleBookmark', event)"
          >
            <Bookmark :size="16" :fill="event.isBookmarked ? 'currentColor' : 'none'" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div class="banner-bottom">
        <span class="date-chip">
          <Calendar :size="14" aria-hidden="true" />
          {{ formattedDate }}
        </span>
        <span class="fee-chip">{{ feeLabel }}</span>
      </div>
    </div>

    <div class="card-body">
      <div class="club-line">
        <span class="club-dot" :style="{ backgroundColor: event.clubAccent }" aria-hidden="true"></span>
        <span class="club-name">{{ event.clubName }}</span>
        <span v-if="event.status !== 'approved'" class="badge badge-warning">{{ event.status }}</span>
      </div>

      <h3 class="event-title">
        <button type="button" class="title-link" @click="emit('openDetail', event)">
          {{ event.title }}
        </button>
      </h3>

      <p class="event-summary">{{ event.summary }}</p>

      <dl class="meta-list">
        <div class="meta-item">
          <dt class="visually-hidden">Time</dt>
          <dd>
            <Clock :size="15" aria-hidden="true" />
            <span>{{ formattedTime }}</span>
          </dd>
        </div>
        <div class="meta-item">
          <dt class="visually-hidden">Venue</dt>
          <dd>
            <MapPin :size="15" aria-hidden="true" />
            <span>{{ event.venueName }}</span>
          </dd>
        </div>
        <div v-if="event.isTeamEvent" class="meta-item">
          <dt class="visually-hidden">Participation</dt>
          <dd>
            <Users :size="15" aria-hidden="true" />
            <span>Team ({{ event.minTeamSize }}–{{ event.maxTeamSize }})</span>
          </dd>
        </div>
        <div v-if="event.certificateEnabled" class="meta-item">
          <dt class="visually-hidden">Certificate</dt>
          <dd>
            <Award :size="15" aria-hidden="true" />
            <span>Certificate</span>
          </dd>
        </div>
      </dl>

      <div v-if="event.tags.length > 0" class="tag-row">
        <span v-for="tag in event.tags.slice(0, 3)" :key="tag" class="tag-chip">#{{ tag }}</span>
      </div>

      <div class="capacity-box">
        <div class="capacity-label">
          <span>
            <strong v-if="isPast">Completed</strong>
            <strong v-else-if="seatsRemaining === 0">Full · {{ event.waitlistedCount }} waitlisted</strong>
            <strong v-else>{{ seatsRemaining }} of {{ event.capacity }} seats left</strong>
          </span>
          <span v-if="event.avgRating" class="rating-pill">
            <Star :size="13" fill="currentColor" aria-hidden="true" />
            {{ event.avgRating }} ({{ event.reviewCount }})
          </span>
        </div>
        <div class="meter-track" aria-hidden="true">
          <div
            class="meter-fill"
            :class="{ full: seatsRemaining === 0 }"
            :style="{ width: `${fillPercent}%` }"
          ></div>
        </div>
      </div>

      <div class="card-footer">
        <template v-if="event.userRegistration">
          <button
            type="button"
            class="btn btn-secondary btn-sm full-btn"
            @click="emit('openTicket', event.userRegistration.id)"
          >
            <QrCode :size="16" aria-hidden="true" />
            <span>
              {{ event.userRegistration.status === 'waitlisted' ? 'Waitlist Pass' : 'View QR Pass' }}
            </span>
          </button>
          <button type="button" class="btn btn-ghost btn-sm" @click="emit('openDetail', event)">
            Details
          </button>
        </template>
        <template v-else-if="!isPast && seatsRemaining > 0 && event.feeCents > 0">
          <button type="button" class="btn btn-primary btn-sm full-btn" @click="emit('registerDirect', event)">
            Register · {{ feeLabel }}
          </button>
          <button type="button" class="btn btn-ghost btn-sm" @click="emit('openDetail', event)">
            Details
          </button>
        </template>
        <template v-else>
          <button type="button" class="btn btn-primary btn-sm full-btn" @click="emit('openDetail', event)">
            {{ isPast ? 'View Summary' : seatsRemaining === 0 ? 'Join Waitlist' : 'Register Now' }}
          </button>
        </template>
      </div>
    </div>
  </article>
</template>

<style scoped>
.event-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
}

.event-card:hover {
  transform: translateY(-3px);
  box-shadow: var(--shadow-md);
  border-color: var(--border-strong);
}

.card-banner {
  padding: 0.9rem 1rem;
  color: #ffffff;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-block-size: 108px;
  position: relative;
}

.banner-top,
.banner-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.banner-badges {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.cat-pill,
.feat-pill,
.date-chip,
.fee-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.22rem 0.6rem;
  border-radius: 999px;
  font-size: 0.74rem;
  font-weight: 700;
  background: rgba(15, 23, 42, 0.32);
  backdrop-filter: blur(6px);
  color: #ffffff;
}

.feat-pill {
  background: rgba(255, 255, 255, 0.22);
}

.bookmark-btn {
  display: grid;
  place-items: center;
  inline-size: 32px;
  block-size: 32px;
  border-radius: 999px;
  border: 0;
  background: rgba(15, 23, 42, 0.34);
  color: #ffffff;
  cursor: pointer;
}

.bookmark-btn:hover {
  background: rgba(15, 23, 42, 0.55);
}

.card-body {
  padding: 1.05rem 1.1rem 1.15rem;
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  flex: 1;
}

.club-line {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.79rem;
  font-weight: 600;
  color: var(--text-secondary);
}

.club-dot {
  inline-size: 9px;
  block-size: 9px;
  border-radius: 50%;
  flex: none;
}

.club-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.event-title {
  margin: 0;
  font-size: 1.06rem;
  line-height: 1.3;
  font-weight: 700;
}

.title-link {
  padding: 0;
  border: 0;
  background: transparent;
  text-align: start;
  color: var(--text-primary);
  cursor: pointer;
  font-weight: inherit;
  font-size: inherit;
}

.title-link:hover {
  color: var(--brand);
}

.event-summary {
  margin: 0;
  font-size: 0.87rem;
  color: var(--text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.meta-list {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem 0.9rem;
}

.meta-item dd {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.8rem;
  color: var(--text-secondary);
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.tag-chip {
  font-size: 0.74rem;
  font-weight: 600;
  padding: 0.15rem 0.5rem;
  border-radius: 6px;
  background: var(--bg-muted);
  color: var(--text-secondary);
}

.capacity-box {
  margin-block-start: auto;
  padding-block-start: 0.35rem;
}

.capacity-label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.78rem;
  color: var(--text-secondary);
  margin-block-end: 0.35rem;
}

.rating-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  color: var(--warning);
  font-weight: 700;
}

.meter-track {
  block-size: 6px;
  border-radius: 999px;
  background: var(--bg-muted);
  overflow: hidden;
}

.meter-fill {
  block-size: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #4f46e5, #06b6d4);
  transition: width 0.3s ease;
}

.meter-fill.full {
  background: var(--warning);
}

.card-footer {
  display: flex;
  gap: 0.5rem;
  padding-block-start: 0.4rem;
}

.full-btn {
  flex: 1;
}
</style>
