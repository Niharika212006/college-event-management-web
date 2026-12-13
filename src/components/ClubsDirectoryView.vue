<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Accessibility, Building2, Calendar, Heart, Mail, Users } from 'lucide-vue-next'
import { apiRequest, ApiError } from '../services/api'
import { useAuth } from '../composables/useAuth'
import { useToast } from '../composables/useToast'
import type { Club, Venue } from '../types'

const emit = defineEmits<{
  filterByClub: [clubId: number]
  openAuth: []
}>()

const clubs = ref<Club[]>([])
const venues = ref<Venue[]>([])
const loading = ref(true)
const { isAuthenticated } = useAuth()
const { pushToast } = useToast()

async function loadClubs() {
  loading.value = true
  try {
    const [clubRes, venueRes] = await Promise.all([
      apiRequest<{ clubs: Club[] }>('/api/clubs'),
      apiRequest<{ venues: Venue[] }>('/api/venues'),
    ])
    clubs.value = clubRes.clubs
    venues.value = venueRes.venues
  } finally {
    loading.value = false
  }
}

async function toggleFollow(club: Club) {
  if (!isAuthenticated.value) {
    emit('openAuth')
    return
  }
  try {
    const res = await apiRequest<{ following: boolean }>(`/api/clubs/${club.id}/follow`, {
      method: 'POST',
    })
    club.isFollowing = res.following
    club.followerCount += res.following ? 1 : -1
    pushToast(
      res.following ? `Following ${club.name}` : `Unfollowed ${club.name}`,
      undefined,
      'info'
    )
  } catch (err) {
    pushToast('Action failed', err instanceof ApiError ? err.message : 'Error', 'error')
  }
}

onMounted(() => {
  void loadClubs()
})
</script>

<template>
  <section class="clubs-section">
    <div class="section-head">
      <div>
        <h2>Campus Clubs & Societies</h2>
        <p>Follow student chapters to stay updated on upcoming hackathons, workshops, and cultural fests.</p>
      </div>
    </div>

    <div v-if="loading" class="loading-box">Loading campus clubs...</div>

    <div v-else class="clubs-grid">
      <article v-for="club in clubs" :key="club.id" class="club-card surface-card">
        <div class="club-accent-bar" :style="{ backgroundColor: club.accentColor }"></div>
        <div class="club-content">
          <div class="club-top">
            <span class="badge badge-neutral">{{ club.category }}</span>
            <button
              type="button"
              class="btn btn-sm"
              :class="club.isFollowing ? 'btn-primary' : 'btn-secondary'"
              :aria-pressed="Boolean(club.isFollowing)"
              @click="toggleFollow(club)"
            >
              <Heart :size="14" :fill="club.isFollowing ? 'currentColor' : 'none'" aria-hidden="true" />
              {{ club.isFollowing ? 'Following' : 'Follow' }}
            </button>
          </div>

          <h3>{{ club.name }}</h3>
          <p class="club-desc">{{ club.description }}</p>

          <div class="club-meta">
            <span>
              <Users :size="14" aria-hidden="true" />
              {{ club.followerCount }} followers
            </span>
            <span>
              <Calendar :size="14" aria-hidden="true" />
              {{ club.eventCount }} events
            </span>
          </div>

          <div class="club-foot">
            <span class="club-lead">Lead: {{ club.leadName || 'Faculty Advisor' }}</span>
            <div class="club-actions">
              <a v-if="club.email" :href="`mailto:${club.email}`" class="btn btn-ghost btn-sm">
                <Mail :size="14" aria-hidden="true" />
                Contact
              </a>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                @click="emit('filterByClub', club.id)"
              >
                View Events
              </button>
            </div>
          </div>
        </div>
      </article>
    </div>

    <div class="section-head" style="margin-block-start: 2.25rem">
      <div>
        <h2>Campus Venues &amp; Facilities</h2>
        <p>Inspect hall capacities, technical amenities, accessibility features, and live bookings.</p>
      </div>
    </div>

    <div class="clubs-grid">
      <article v-for="v in venues" :key="v.id" class="club-card surface-card">
        <div class="club-content">
          <div class="club-top">
            <span class="badge badge-brand">
              <Building2 :size="13" aria-hidden="true" />
              {{ v.building }}
            </span>
            <span class="badge badge-neutral">Cap {{ v.capacity }}</span>
          </div>
          <h3>{{ v.name }}</h3>
          <p class="club-desc">{{ v.amenities }}</p>
          <p class="venue-a11y">
            <Accessibility :size="14" aria-hidden="true" />
            <span>{{ v.accessibilityNotes }}</span>
          </p>
          <div class="club-foot">
            <span class="club-lead">{{ v.upcomingBookings ?? 0 }} upcoming booked events</span>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.section-head h2 {
  margin: 0 0 0.25rem;
  font-size: 1.35rem;
}

.section-head p {
  margin: 0 0 1.2rem;
  color: var(--text-secondary);
}

.loading-box {
  padding: 2.5rem;
  text-align: center;
  color: var(--text-muted);
}

.clubs-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
  gap: 1rem;
}

.club-card {
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.club-accent-bar {
  block-size: 6px;
}

.club-content {
  padding: 1.15rem;
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
  flex: 1;
}

.club-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}

.club-content h3 {
  margin: 0;
  font-size: 1.12rem;
}

.club-desc {
  margin: 0;
  font-size: 0.88rem;
  color: var(--text-secondary);
  line-height: 1.55;
  flex: 1;
}

.club-meta {
  display: flex;
  gap: 1rem;
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--text-secondary);
}

.club-meta span {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}

.club-foot {
  padding-block-start: 0.75rem;
  border-top: 1px solid var(--border-color);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}

.club-lead {
  font-size: 0.78rem;
  color: var(--text-muted);
}

.club-actions {
  display: flex;
  gap: 0.4rem;
}

.venue-a11y {
  margin: 0;
  display: flex;
  align-items: flex-start;
  gap: 0.4rem;
  font-size: 0.8rem;
  color: var(--text-muted);
}
</style>
