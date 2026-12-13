<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  Accessibility,
  AlertCircle,
  Award,
  Bookmark,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Edit3,
  MapPin,
  Megaphone,
  MessageSquare,
  QrCode,
  Share2,
  Star,
  ThumbsUp,
  Users,
  X,
} from 'lucide-vue-next'
import { apiRequest, ApiError, getApiUrl, getStoredToken } from '../services/api'
import { useAuth } from '../composables/useAuth'
import { useToast } from '../composables/useToast'
import { attachDialogLightDismiss } from '../composables/useFormA11y'
import { downloadEventIcs } from '../utils/ics'
import { formatInr } from '../utils/currency'
import type { CampusEvent, EventAnnouncement, EventQuestion, EventReview } from '../types'
import type { GatewayOrder } from './PaymentGatewayPage.vue'

const emit = defineEmits<{
  updated: []
  openAuth: []
  openTicket: [registrationId: number]
  openEdit: [event: CampusEvent]
  openCheckout: [order: GatewayOrder]
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const loading = ref(false)
const event = ref<CampusEvent | null>(null)
const reviews = ref<EventReview[]>([])
const announcements = ref<EventAnnouncement[]>([])
const questions = ref<EventQuestion[]>([])

const questionInput = ref('')
const askingQuestion = ref(false)
const activeAnswerId = ref<number | null>(null)
const answerDraft = ref('')
const savingAnswer = ref(false)

const teamName = ref('')
const teamMembersText = ref('')
const regNotes = ref('')
const registering = ref(false)
const regError = ref('')

// Review form
const ratingInput = ref(5)
const commentInput = ref('')
const savingReview = ref(false)

// Organizer announcement form
const showAnnForm = ref(false)
const annTitle = ref('')
const annMessage = ref('')
const annPriority = ref<'info' | 'important' | 'urgent'>('info')
const postingAnn = ref(false)

const { currentUser, isAuthenticated, isAdmin, refreshSession } = useAuth()
const { pushToast } = useToast()

let cleanupDismiss: (() => void) | null = null
onMounted(() => {
  if (dialogRef.value) {
    cleanupDismiss = attachDialogLightDismiss(dialogRef.value, () => {
      regError.value = ''
      showAnnForm.value = false
    })
  }
})
onUnmounted(() => cleanupDismiss?.())

const canManageEvent = computed(() => {
  if (!event.value || !currentUser.value) return false
  return isAdmin.value || event.value.organizerId === currentUser.value.id
})

const isPast = computed(() => (event.value ? new Date(event.value.endAt) < new Date() : false))

const seatsLeft = computed(() =>
  event.value ? Math.max(0, event.value.capacity - event.value.confirmedCount) : 0
)

const canLeaveFeedback = computed(() => {
  if (!event.value?.userRegistration) return false
  return Boolean(event.value.userRegistration.checkedInAt) || isPast.value
})

async function open(eventId: number) {
  loading.value = true
  regError.value = ''
  showAnnForm.value = false
  teamName.value = ''
  teamMembersText.value = currentUser.value ? currentUser.value.name : ''
  regNotes.value = ''
  dialogRef.value?.showModal()
  await loadDetail(eventId)
}

async function loadDetail(eventId: number) {
  loading.value = true
  try {
    const [data, qaRes] = await Promise.all([
      apiRequest<{
        event: CampusEvent
        reviews: EventReview[]
        announcements: EventAnnouncement[]
      }>(`/api/events/${eventId}`),
      apiRequest<{ questions: EventQuestion[] }>(`/api/events/${eventId}/questions`),
    ])
    event.value = data.event
    reviews.value = data.reviews
    announcements.value = data.announcements
    questions.value = qaRes.questions
  } catch (err) {
    pushToast('Unable to load event', err instanceof ApiError ? err.message : 'Error', 'error')
    dialogRef.value?.close()
  } finally {
    loading.value = false
  }
}

function close() {
  dialogRef.value?.close()
}

async function handleRegister() {
  if (!isAuthenticated.value) {
    close()
    emit('openAuth')
    return
  }
  if (!event.value) return
  regError.value = ''

  const members = event.value.isTeamEvent
    ? teamMembersText.value
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : []

  if (event.value.isTeamEvent && !teamName.value.trim()) {
    regError.value = 'Please enter a team name.'
    return
  }

  // Paid event with open seats -> launch CampusPay / Stripe Checkout
  if (event.value.feeCents > 0 && seatsLeft.value > 0) {
    const selectedEvent = event.value
    close()
    emit('openCheckout', {
      event: selectedEvent,
      teamName: teamName.value.trim(),
      teamMembers: members,
      notes: regNotes.value.trim(),
    })
    return
  }

  registering.value = true
  try {
    const res = await apiRequest<{
      registration: { id: number; status: 'confirmed' | 'waitlisted'; ticketCode: string }
    }>('/api/registrations', {
      method: 'POST',
      body: JSON.stringify({
        eventId: event.value.id,
        teamName: teamName.value.trim(),
        teamMembers: members,
        notes: regNotes.value.trim(),
      }),
    })

    pushToast(
      res.registration.status === 'confirmed' ? 'Seat Confirmed!' : 'Added to Waitlist',
      `Pass ${res.registration.ticketCode} is ready.`,
      res.registration.status === 'confirmed' ? 'success' : 'warning'
    )
    await Promise.all([loadDetail(event.value.id), refreshSession()])
    emit('updated')
  } catch (err) {
    regError.value = err instanceof ApiError ? err.message : 'Registration failed.'
  } finally {
    registering.value = false
  }
}

async function toggleBookmark() {
  if (!isAuthenticated.value) {
    close()
    emit('openAuth')
    return
  }
  if (!event.value) return
  const res = await apiRequest<{ bookmarked: boolean }>(`/api/events/${event.value.id}/bookmark`, {
    method: 'POST',
  })
  event.value.isBookmarked = res.bookmarked
  emit('updated')
}

async function submitReview() {
  if (!event.value) return
  savingReview.value = true
  try {
    await apiRequest(`/api/events/${event.value.id}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ rating: ratingInput.value, comment: commentInput.value }),
    })
    pushToast('Review submitted', 'Thank you for sharing feedback!', 'success')
    commentInput.value = ''
    await loadDetail(event.value.id)
    emit('updated')
  } catch (err) {
    pushToast('Could not submit review', err instanceof ApiError ? err.message : 'Error', 'error')
  } finally {
    savingReview.value = false
  }
}

async function postAnnouncement() {
  if (!event.value) return
  postingAnn.value = true
  try {
    await apiRequest('/api/announcements', {
      method: 'POST',
      body: JSON.stringify({
        eventId: event.value.id,
        title: annTitle.value,
        message: annMessage.value,
        priority: annPriority.value,
      }),
    })
    pushToast('Announcement sent', 'Registered attendees have been notified.', 'success')
    annTitle.value = ''
    annMessage.value = ''
    showAnnForm.value = false
    await loadDetail(event.value.id)
  } catch (err) {
    pushToast('Error', err instanceof ApiError ? err.message : 'Failed to post announcement', 'error')
  } finally {
    postingAnn.value = false
  }
}

async function downloadAttendeesCsv() {
  if (!event.value) return
  try {
    const token = getStoredToken()
    const res = await fetch(getApiUrl(`/api/events/${event.value.id}/attendees.csv`), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) throw new Error('Export failed')
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `attendees-${event.value.slug}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    pushToast('CSV downloaded', 'Attendee roster exported.', 'success')
  } catch {
    pushToast('Export failed', 'Unable to export attendee CSV.', 'error')
  }
}

function addToCal() {
  if (!event.value) return
  downloadEventIcs({
    id: event.value.id,
    title: event.value.title,
    description: event.value.summary,
    location: `${event.value.venueName} ${event.value.venueBuilding}`.trim(),
    startAt: event.value.startAt,
    endAt: event.value.endAt,
  })
}

async function copyShareLink() {
  if (!event.value) return
  const url = `${window.location.origin}/?event=${event.value.id}`
  try {
    await navigator.clipboard.writeText(url)
    pushToast('Share link copied', url, 'success', 2600)
  } catch {
    pushToast('Share URL', url, 'info')
  }
}

async function submitQuestion() {
  if (!isAuthenticated.value) {
    close()
    emit('openAuth')
    return
  }
  if (!event.value || questionInput.value.trim().length < 6) return
  askingQuestion.value = true
  try {
    await apiRequest(`/api/events/${event.value.id}/questions`, {
      method: 'POST',
      body: JSON.stringify({ question: questionInput.value.trim() }),
    })
    questionInput.value = ''
    pushToast('Question posted', 'Organizers have been notified.', 'success')
    await loadDetail(event.value.id)
  } catch (err) {
    pushToast('Could not post question', err instanceof ApiError ? err.message : 'Error', 'error')
  } finally {
    askingQuestion.value = false
  }
}

async function toggleUpvote(q: EventQuestion) {
  if (!isAuthenticated.value) {
    close()
    emit('openAuth')
    return
  }
  const res = await apiRequest<{ upvoted: boolean }>(`/api/questions/${q.id}/upvote`, {
    method: 'POST',
  })
  q.hasUpvoted = res.upvoted
  q.upvotes += res.upvoted ? 1 : -1
}

async function submitAnswer(qId: number) {
  if (!event.value || !answerDraft.value.trim()) return
  savingAnswer.value = true
  try {
    await apiRequest(`/api/questions/${qId}/answer`, {
      method: 'PATCH',
      body: JSON.stringify({ answer: answerDraft.value.trim() }),
    })
    activeAnswerId.value = null
    answerDraft.value = ''
    pushToast('Official answer posted', undefined, 'success')
    await loadDetail(event.value.id)
  } catch (err) {
    pushToast('Failed to post answer', err instanceof ApiError ? err.message : 'Error', 'error')
  } finally {
    savingAnswer.value = false
  }
}

defineExpose({ open, close })
</script>

<template>
  <dialog ref="dialogRef" class="dialog-wide" closedby="any" aria-labelledby="detail-dialog-title">
    <div class="dialog-header">
      <h1 id="detail-dialog-title">{{ event?.title || 'Event Details' }}</h1>
      <button type="button" class="icon-btn" aria-label="Close event details" @click="close">
        <X :size="18" aria-hidden="true" />
      </button>
    </div>

    <div class="dialog-body">
      <div v-if="loading" class="loading-box">Loading event details...</div>

      <template v-else-if="event">
        <div class="detail-hero" :class="`theme-${event.bannerTheme || 'indigo'}`">
          <div class="hero-pills">
            <span class="hero-pill">{{ event.category }}</span>
            <span class="hero-pill">{{ event.clubName }}</span>
            <span v-if="event.feeCents > 0" class="hero-pill">
              Fee: {{ formatInr(event.feeCents, true) }}
            </span>
            <span v-else class="hero-pill">Free Entry</span>
          </div>
          <p class="hero-summary">{{ event.summary }}</p>
          <div class="hero-meta">
            <span>
              <Calendar :size="15" aria-hidden="true" />
              {{ new Date(event.startAt).toLocaleString() }} – {{ new Date(event.endAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }}
            </span>
            <span>
              <MapPin :size="15" aria-hidden="true" />
              {{ event.venueName }} <span v-if="event.venueBuilding">· {{ event.venueBuilding }}</span>
            </span>
          </div>
        </div>

        <!-- Organizer Controls -->
        <div v-if="canManageEvent" class="org-toolbar">
          <span class="badge badge-brand">Organizer Controls</span>
          <div class="org-btns">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              @click="
                close();
                emit('openEdit', event);
              "
            >
              <Edit3 :size="15" aria-hidden="true" />
              Edit Event
            </button>
            <button type="button" class="btn btn-secondary btn-sm" @click="showAnnForm = !showAnnForm">
              <Megaphone :size="15" aria-hidden="true" />
              Notify Attendees
            </button>
            <button type="button" class="btn btn-secondary btn-sm" @click="downloadAttendeesCsv">
              <Download :size="15" aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>

        <form v-if="showAnnForm" class="ann-form" @submit.prevent="postAnnouncement">
          <div class="form-field">
            <label for="ann-title">Announcement Title</label>
            <input id="ann-title" v-model="annTitle" type="text" class="form-input" required />
          </div>
          <div class="form-field">
            <label for="ann-msg">Message to Registered Attendees</label>
            <textarea id="ann-msg" v-model="annMessage" class="form-textarea" required></textarea>
          </div>
          <div class="ann-actions">
            <select v-model="annPriority" aria-label="Priority" class="form-select" style="max-inline-size: 160px">
              <option value="info">Info</option>
              <option value="important">Important</option>
              <option value="urgent">Urgent</option>
            </select>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="postingAnn">
              {{ postingAnn ? 'Sending...' : 'Broadcast Update' }}
            </button>
          </div>
        </form>

        <div class="detail-grid">
          <div class="detail-main">
            <section class="detail-section">
              <h2>About This Event</h2>
              <p class="prose-text">{{ event.description }}</p>
            </section>

            <section v-if="event.agenda.length > 0" class="detail-section">
              <h2>Schedule & Agenda</h2>
              <ul class="agenda-list">
                <li v-for="(item, idx) in event.agenda" :key="idx" class="agenda-item">
                  <span class="agenda-time">
                    <Clock :size="14" aria-hidden="true" />
                    {{ item.time }}
                  </span>
                  <span class="agenda-title">{{ item.title }}</span>
                </li>
              </ul>
            </section>

            <section v-if="event.speakers.length > 0" class="detail-section">
              <h2>Featured Speakers & Mentors</h2>
              <div class="speakers-grid">
                <div v-for="(sp, idx) in event.speakers" :key="idx" class="speaker-card">
                  <strong>{{ sp.name }}</strong>
                  <span>{{ sp.role }}</span>
                </div>
              </div>
            </section>

            <section v-if="announcements.length > 0" class="detail-section">
              <h2>Event Updates</h2>
              <div class="ann-list">
                <div v-for="a in announcements" :key="a.id" class="ann-card">
                  <div class="ann-top">
                    <strong>{{ a.title }}</strong>
                    <span class="badge badge-neutral">{{ a.priority }}</span>
                  </div>
                  <p>{{ a.message }}</p>
                </div>
              </div>
            </section>

            <section class="detail-section">
              <h2>
                <MessageSquare :size="17" style="display:inline;vertical-align:-3px" aria-hidden="true" />
                Event Q&amp;A ({{ questions.length }})
              </h2>
              <form class="qa-form" @submit.prevent="submitQuestion">
                <label for="qa-input" class="visually-hidden">Ask a question</label>
                <input
                  id="qa-input"
                  v-model="questionInput"
                  type="text"
                  class="form-input"
                  minlength="6"
                  placeholder="Ask organizers about prerequisites, tracks, or schedule..."
                />
                <button
                  type="submit"
                  class="btn btn-secondary btn-sm"
                  :disabled="askingQuestion || questionInput.trim().length < 6"
                >
                  {{ askingQuestion ? 'Posting...' : 'Ask' }}
                </button>
              </form>

              <p v-if="questions.length === 0" class="muted-empty">No questions asked yet.</p>
              <ul v-else class="qa-list">
                <li v-for="q in questions" :key="q.id" class="qa-card">
                  <div class="qa-top">
                    <div>
                      <strong>{{ q.authorName }}</strong>
                      <small class="qa-dept"> · {{ q.authorDepartment }}</small>
                    </div>
                    <button
                      type="button"
                      class="upvote-btn"
                      :aria-pressed="Boolean(q.hasUpvoted)"
                      @click="toggleUpvote(q)"
                    >
                      <ThumbsUp :size="13" aria-hidden="true" />
                      {{ q.upvotes }}
                    </button>
                  </div>
                  <p class="qa-q">{{ q.question }}</p>
                  <div v-if="q.answer" class="qa-answer">
                    <span class="badge badge-success">Official Answer</span>
                    <p>{{ q.answer }}</p>
                  </div>
                  <div v-if="canManageEvent && activeAnswerId !== q.id" class="qa-org-row">
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      @click="
                        activeAnswerId = q.id;
                        answerDraft = q.answer || '';
                      "
                    >
                      {{ q.answer ? 'Edit Answer' : 'Reply as Organizer' }}
                    </button>
                  </div>
                  <form v-if="activeAnswerId === q.id" class="qa-reply-form" @submit.prevent="submitAnswer(q.id)">
                    <input
                      v-model="answerDraft"
                      type="text"
                      class="form-input"
                      aria-label="Official answer"
                      required
                    />
                    <button type="submit" class="btn btn-primary btn-sm" :disabled="savingAnswer">
                      Save
                    </button>
                    <button type="button" class="btn btn-ghost btn-sm" @click="activeAnswerId = null">
                      Cancel
                    </button>
                  </form>
                </li>
              </ul>
            </section>

            <section class="detail-section">
              <h2>Attendee Reviews ({{ reviews.length }})</h2>
              <form v-if="canLeaveFeedback" class="review-form" @submit.prevent="submitReview">
                <div class="review-row">
                  <label for="rev-rating">Your Rating:</label>
                  <select id="rev-rating" v-model.number="ratingInput" class="form-select" style="max-inline-size: 140px">
                    <option :value="5">5 ★ Excellent</option>
                    <option :value="4">4 ★ Great</option>
                    <option :value="3">3 ★ Good</option>
                    <option :value="2">2 ★ Fair</option>
                    <option :value="1">1 ★ Poor</option>
                  </select>
                </div>
                <textarea
                  v-model="commentInput"
                  aria-label="Review comment"
                  class="form-textarea"
                  placeholder="Share what you learned or liked about this event..."
                ></textarea>
                <button type="submit" class="btn btn-secondary btn-sm" :disabled="savingReview">
                  {{ savingReview ? 'Saving...' : 'Submit Review' }}
                </button>
              </form>

              <p v-if="reviews.length === 0" class="muted-empty">No reviews posted yet.</p>
              <ul v-else class="review-list">
                <li v-for="r in reviews" :key="r.id" class="review-card">
                  <div class="review-head">
                    <strong>{{ r.author_name }}</strong>
                    <span class="rating-stars">
                      <Star :size="14" fill="currentColor" aria-hidden="true" />
                      {{ r.rating }}/5
                    </span>
                  </div>
                  <p v-if="r.comment">{{ r.comment }}</p>
                </li>
              </ul>
            </section>
          </div>

          <!-- Registration Sidebar -->
          <aside class="detail-side">
            <div class="side-card surface-card">
              <div class="side-stats">
                <div>
                  <small>Seats Remaining</small>
                  <strong>{{ seatsLeft }} / {{ event.capacity }}</strong>
                </div>
                <div>
                  <small>Waitlist</small>
                  <strong>{{ event.waitlistedCount }}</strong>
                </div>
              </div>

              <div v-if="event.userRegistration" class="registered-box">
                <div class="reg-status-line">
                  <CheckCircle2 :size="18" aria-hidden="true" />
                  <span>
                    {{
                      event.userRegistration.status === 'confirmed'
                        ? 'You have a confirmed seat!'
                        : 'You are on the waitlist'
                    }}
                  </span>
                </div>
                <p class="mono reg-code">Pass: {{ event.userRegistration.ticketCode }}</p>
                <button
                  type="button"
                  class="btn btn-primary full-w"
                  @click="
                    close();
                    emit('openTicket', event.userRegistration!.id);
                  "
                >
                  <QrCode :size="16" aria-hidden="true" />
                  Open QR Pass
                </button>
              </div>

              <form v-else-if="!isPast && event.status === 'approved'" @submit.prevent="handleRegister">
                <div v-if="regError" class="reg-alert" role="alert">
                  <AlertCircle :size="15" aria-hidden="true" />
                  <span>{{ regError }}</span>
                </div>

                <template v-if="event.isTeamEvent">
                  <div class="form-field">
                    <label for="reg-team-name">Team Name <span aria-hidden="true">*</span></label>
                    <input
                      id="reg-team-name"
                      v-model="teamName"
                      type="text"
                      class="form-input"
                      required
                      placeholder="e.g. Neural Builders"
                    />
                  </div>
                  <div class="form-field">
                    <label for="reg-team-members">
                      Team Members ({{ event.minTeamSize }}–{{ event.maxTeamSize }})
                    </label>
                    <span id="team-hint" class="field-hint">Comma or newline separated names</span>
                    <textarea
                      id="reg-team-members"
                      v-model="teamMembersText"
                      class="form-textarea"
                      aria-describedby="team-hint"
                      required
                    ></textarea>
                  </div>
                </template>

                <div class="form-field">
                  <label for="reg-notes">Notes / Dietary / Track (optional)</label>
                  <input id="reg-notes" v-model="regNotes" type="text" class="form-input" />
                </div>

                <button type="submit" class="btn btn-primary full-w" :disabled="registering">
                  <CreditCard v-if="event.feeCents > 0 && seatsLeft > 0 && isAuthenticated" :size="16" aria-hidden="true" />
                  <Users v-else-if="event.isTeamEvent" :size="16" aria-hidden="true" />
                  <span>
                    {{
                      registering
                        ? 'Reserving...'
                        : seatsLeft === 0
                          ? 'Join Waitlist'
                          : !isAuthenticated
                            ? 'Sign In to Register'
                            : event.feeCents > 0
                              ? `Register & Pay ${formatInr(event.feeCents, true)}`
                              : 'Confirm Registration'
                    }}
                  </span>
                </button>
              </form>

              <p v-else class="muted-empty">
                {{ event.status !== 'approved' ? `Status: ${event.status}` : 'This event has concluded.' }}
              </p>

              <div class="side-utility-row">
                <button type="button" class="btn btn-secondary btn-sm" @click="toggleBookmark">
                  <Bookmark :size="15" :fill="event.isBookmarked ? 'currentColor' : 'none'" aria-hidden="true" />
                  {{ event.isBookmarked ? 'Saved' : 'Save' }}
                </button>
                <button type="button" class="btn btn-secondary btn-sm" @click="addToCal">
                  <CalendarPlus :size="15" aria-hidden="true" />
                  .ICS
                </button>
                <button type="button" class="btn btn-secondary btn-sm" @click="copyShareLink">
                  <Share2 :size="15" aria-hidden="true" />
                  Share
                </button>
              </div>
            </div>

            <div class="side-card surface-card">
              <h3>Venue & Accessibility</h3>
              <p class="venue-line"><strong>{{ event.venueName }}</strong></p>
              <p v-if="event.venueAmenities" class="venue-sub">{{ event.venueAmenities }}</p>
              <p v-if="event.venueAccessibility" class="venue-a11y">
                <Accessibility :size="15" aria-hidden="true" />
                <span>{{ event.venueAccessibility }}</span>
              </p>
              <p v-if="event.certificateEnabled" class="venue-a11y">
                <Award :size="15" aria-hidden="true" />
                <span>Verified digital certificate upon check-in</span>
              </p>
            </div>
          </aside>
        </div>
      </template>
    </div>
  </dialog>
</template>

<style scoped>
.loading-box {
  padding: 3rem;
  text-align: center;
  color: var(--text-muted);
}

.detail-hero {
  padding: 1.35rem;
  border-radius: var(--radius-lg);
  color: #ffffff;
  margin-block-end: 1.15rem;
}

.hero-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
  margin-block-end: 0.75rem;
}

.hero-pill {
  padding: 0.22rem 0.65rem;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 700;
  background: rgba(15, 23, 42, 0.34);
}

.hero-summary {
  margin: 0 0 0.85rem;
  font-size: 1.02rem;
  font-weight: 500;
}

.hero-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem 1.25rem;
  font-size: 0.86rem;
}

.hero-meta span {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}

.org-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.65rem;
  padding: 0.75rem 1rem;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  border: 1px solid var(--border-color);
  margin-block-end: 1rem;
}

.org-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
}

.ann-form {
  padding: 1rem;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  margin-block-end: 1rem;
}

.ann-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.65rem;
}

.detail-grid {
  display: grid;
  grid-template-columns: 1.45fr 1fr;
  gap: 1.25rem;
  align-items: start;
}

.detail-section {
  margin-block-end: 1.4rem;
}

.detail-section h2 {
  margin: 0 0 0.55rem;
  font-size: 1.02rem;
  font-weight: 700;
}

.prose-text {
  margin: 0;
  color: var(--text-secondary);
  line-height: 1.65;
  white-space: pre-line;
}

.agenda-list,
.review-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.agenda-item {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  padding: 0.65rem 0.8rem;
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  border: 1px solid var(--border-color);
}

.agenda-time {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-weight: 700;
  font-size: 0.82rem;
  color: var(--brand);
}

.agenda-title {
  font-size: 0.88rem;
  font-weight: 500;
}

.speakers-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 0.65rem;
}

.speaker-card {
  padding: 0.75rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-color);
  background: var(--bg-elevated);
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.speaker-card span {
  font-size: 0.8rem;
  color: var(--text-secondary);
}

.ann-list {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.ann-card {
  padding: 0.75rem 0.9rem;
  border-radius: var(--radius-sm);
  background: var(--brand-soft);
}

.ann-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-block-end: 0.25rem;
}

.ann-card p {
  margin: 0;
  font-size: 0.86rem;
  color: var(--text-secondary);
}

.review-form {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  padding: 0.85rem;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  border: 1px solid var(--border-color);
  margin-block-end: 0.85rem;
}

.review-row {
  display: flex;
  align-items: center;
  gap: 0.65rem;
}

.review-card {
  padding: 0.75rem 0.9rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-color);
}

.review-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-block-end: 0.25rem;
}

.rating-stars {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  color: var(--warning);
  font-weight: 700;
  font-size: 0.85rem;
}

.review-card p {
  margin: 0;
  font-size: 0.86rem;
  color: var(--text-secondary);
}

.detail-side {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.side-card {
  padding: 1.05rem;
}

.side-card h3 {
  margin: 0 0 0.5rem;
  font-size: 0.95rem;
}

.side-stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
  padding-block-end: 0.85rem;
  margin-block-end: 0.9rem;
  border-bottom: 1px solid var(--border-color);
}

.side-stats small {
  display: block;
  font-size: 0.74rem;
  color: var(--text-muted);
}

.side-stats strong {
  font-size: 1.15rem;
}

.registered-box {
  padding: 0.85rem;
  border-radius: var(--radius-sm);
  background: var(--success-soft);
  color: var(--success);
}

.reg-status-line {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-weight: 700;
  font-size: 0.9rem;
}

.reg-code {
  margin: 0.45rem 0 0.75rem;
  font-size: 0.85rem;
}

.reg-alert {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.6rem 0.75rem;
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 0.83rem;
  margin-block-end: 0.75rem;
}

.full-w {
  inline-size: 100%;
}

.side-utility-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.45rem;
  margin-block-start: 0.75rem;
}

.qa-form {
  display: flex;
  gap: 0.5rem;
  margin-block-end: 0.8rem;
}

.qa-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.qa-card {
  padding: 0.8rem 0.9rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-color);
  background: var(--bg-elevated);
}

.qa-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}

.qa-dept {
  font-size: 0.78rem;
  color: var(--text-muted);
}

.upvote-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.22rem 0.55rem;
  border-radius: 999px;
  border: 1px solid var(--border-color);
  background: var(--bg-surface);
  font-size: 0.78rem;
  font-weight: 700;
  cursor: pointer;
}

.upvote-btn[aria-pressed='true'] {
  background: var(--brand-soft);
  color: var(--brand);
  border-color: var(--brand);
}

.qa-q {
  margin: 0.35rem 0 0;
  font-size: 0.9rem;
}

.qa-answer {
  margin-block-start: 0.55rem;
  padding: 0.55rem 0.7rem;
  border-radius: var(--radius-sm);
  background: var(--success-soft);
}

.qa-answer p {
  margin: 0.3rem 0 0;
  font-size: 0.84rem;
}

.qa-org-row {
  margin-block-start: 0.35rem;
}

.qa-reply-form {
  display: flex;
  gap: 0.45rem;
  margin-block-start: 0.5rem;
}

.venue-line {
  margin: 0 0 0.25rem;
  font-size: 0.9rem;
}

.venue-sub {
  margin: 0 0 0.6rem;
  font-size: 0.82rem;
  color: var(--text-secondary);
}

.venue-a11y {
  display: flex;
  align-items: flex-start;
  gap: 0.45rem;
  margin: 0.45rem 0 0;
  font-size: 0.8rem;
  color: var(--text-secondary);
}

.muted-empty {
  color: var(--text-muted);
  font-size: 0.88rem;
}

@media (max-width: 760px) {
  .detail-grid {
    grid-template-columns: 1fr;
  }
}
</style>
