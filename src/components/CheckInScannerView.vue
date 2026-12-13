<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Camera, CheckCircle2, Download, QrCode, Search, ShieldAlert, StopCircle } from 'lucide-vue-next'
import { apiRequest, ApiError, getApiUrl, getStoredToken } from '../services/api'
import { useAuth } from '../composables/useAuth'
import { useToast } from '../composables/useToast'
import type { AttendeeRow, CampusEvent } from '../types'

const props = defineProps<{
  events: CampusEvent[]
}>()

const { currentUser, isAdmin } = useAuth()
const { pushToast } = useToast()

const manageableEvents = computed(() =>
  props.events.filter((e) => isAdmin.value || e.organizerId === currentUser.value?.id)
)

const selectedEventId = ref<number | ''>('')
const ticketInput = ref('')
const searchQuery = ref('')
const attendees = ref<AttendeeRow[]>([])
const loadingAttendees = ref(false)
const verifying = ref(false)
const lastResult = ref<{
  ok: boolean
  message: string
  attendee?: { name: string; email: string; ticketCode: string; department: string; teamName: string }
} | null>(null)

// Live camera QR scanning (when BarcodeDetector is available)
const cameraActive = ref(false)
const videoRef = ref<HTMLVideoElement | null>(null)
let mediaStream: MediaStream | null = null
let scanRaf = 0

const supportsBarcodeDetector =
  typeof window !== 'undefined' && 'BarcodeDetector' in window

const filteredAttendees = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return attendees.value
  return attendees.value.filter(
    (a) =>
      a.userName.toLowerCase().includes(q) ||
      a.ticketCode.toLowerCase().includes(q) ||
      a.userEmail.toLowerCase().includes(q) ||
      a.teamName.toLowerCase().includes(q)
  )
})

async function loadAttendees() {
  if (!selectedEventId.value) {
    attendees.value = []
    return
  }
  loadingAttendees.value = true
  try {
    const res = await apiRequest<{ attendees: AttendeeRow[] }>(
      `/api/events/${selectedEventId.value}/attendees`
    )
    attendees.value = res.attendees
  } catch (err) {
    pushToast('Failed to load attendees', err instanceof ApiError ? err.message : 'Error', 'error')
  } finally {
    loadingAttendees.value = false
  }
}

async function verifyCode(rawInput?: string) {
  const code = (rawInput ?? ticketInput.value).trim()
  if (!code) return
  verifying.value = true
  lastResult.value = null
  try {
    const res = await apiRequest<{
      alreadyCheckedIn: boolean
      message: string
      attendee: { name: string; email: string; ticketCode: string; department: string; teamName: string }
    }>('/api/registrations/verify-checkin', {
      method: 'POST',
      body: JSON.stringify({
        codeOrPayload: code,
        eventId: selectedEventId.value || undefined,
      }),
    })
    lastResult.value = { ok: true, message: res.message, attendee: res.attendee }
    pushToast(res.alreadyCheckedIn ? 'Already Checked In' : 'Check-In Confirmed', res.message, 'success')
    ticketInput.value = ''
    await loadAttendees()
  } catch (err) {
    const msg = err instanceof ApiError ? err.message : 'Verification failed.'
    lastResult.value = { ok: false, message: msg }
    pushToast('Check-In Rejected', msg, 'error')
  } finally {
    verifying.value = false
  }
}

async function startCameraScanner() {
  if (!supportsBarcodeDetector) {
    pushToast('Camera QR unsupported', 'Use manual ticket code entry in this browser.', 'warning')
    return
  }
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
    cameraActive.value = true
    window.setTimeout(() => {
      if (videoRef.value && mediaStream) {
        videoRef.value.srcObject = mediaStream
        void videoRef.value.play()
        void scanFrame()
      }
    }, 50)
  } catch {
    pushToast('Camera blocked', 'Allow camera permission or enter ticket code manually.', 'error')
  }
}

function stopCameraScanner() {
  cameraActive.value = false
  window.cancelAnimationFrame(scanRaf)
  mediaStream?.getTracks().forEach((t) => t.stop())
  mediaStream = null
}

async function scanFrame() {
  if (!cameraActive.value || !videoRef.value) return
  try {
    const Detector = (window as unknown as { BarcodeDetector: new (opts: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector
    const detector = new Detector({ formats: ['qr_code'] })
    const codes = await detector.detect(videoRef.value)
    if (codes.length > 0 && codes[0]?.rawValue) {
      stopCameraScanner()
      await verifyCode(codes[0].rawValue)
      return
    }
  } catch {
    // ignore single-frame detection errors
  }
  scanRaf = window.requestAnimationFrame(() => {
    void scanFrame()
  })
}

async function exportCsv() {
  if (!selectedEventId.value) return
  const token = getStoredToken()
  const res = await fetch(getApiUrl(`/api/events/${selectedEventId.value}/attendees.csv`), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `event-${selectedEventId.value}-attendees.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

watch(
  manageableEvents,
  (list) => {
    if (!selectedEventId.value && list.length > 0) {
      selectedEventId.value = list[0]!.id
    }
  },
  { immediate: true }
)

watch(selectedEventId, () => {
  void loadAttendees()
})

onMounted(() => {
  if (selectedEventId.value) void loadAttendees()
})

onUnmounted(() => {
  stopCameraScanner()
})
</script>

<template>
  <section class="checkin-section">
    <div class="checkin-grid">
      <!-- Verification Desk -->
      <div class="desk-card surface-card">
        <div class="desk-head">
          <QrCode :size="22" aria-hidden="true" />
          <div>
            <h2>Entry Verification & QR Check-In</h2>
            <p>Verify ticket codes (`CP-XXXX-XXXX`), paste QR payloads, or use camera scan.</p>
          </div>
        </div>

        <div class="form-field">
          <label for="ci-event">Select Event Roster</label>
          <select id="ci-event" v-model="selectedEventId" class="form-select">
            <option v-for="ev in manageableEvents" :key="ev.id" :value="ev.id">
              {{ ev.title }} ({{ ev.confirmedCount }} confirmed)
            </option>
          </select>
        </div>

        <form class="verify-form" @submit.prevent="verifyCode()">
          <div class="form-field" style="flex: 1; margin-block-end: 0">
            <label for="ci-code">Ticket Code or QR Payload</label>
            <input
              id="ci-code"
              v-model="ticketInput"
              type="text"
              class="form-input mono"
              placeholder="e.g. CP-A1B2-C3D4"
              autocorrect="off"
              autocapitalize="characters"
            />
          </div>
          <button type="submit" class="btn btn-primary" :disabled="verifying || !ticketInput.trim()">
            {{ verifying ? 'Checking...' : 'Verify & Check In' }}
          </button>
          <button
            v-if="supportsBarcodeDetector && !cameraActive"
            type="button"
            class="btn btn-secondary"
            @click="startCameraScanner"
          >
            <Camera :size="16" aria-hidden="true" />
            Scan Camera
          </button>
          <button v-if="cameraActive" type="button" class="btn btn-danger" @click="stopCameraScanner">
            <StopCircle :size="16" aria-hidden="true" />
            Stop Camera
          </button>
        </form>

        <div v-if="cameraActive" class="camera-box">
          <video ref="videoRef" playsinline muted class="camera-video"></video>
        </div>

        <div
          v-if="lastResult"
          class="result-banner"
          :class="lastResult.ok ? 'ok' : 'err'"
          role="status"
        >
          <CheckCircle2 v-if="lastResult.ok" :size="20" aria-hidden="true" />
          <ShieldAlert v-else :size="20" aria-hidden="true" />
          <div>
            <strong>{{ lastResult.message }}</strong>
            <p v-if="lastResult.attendee">
              {{ lastResult.attendee.department }}
              <span v-if="lastResult.attendee.teamName"> · Team: {{ lastResult.attendee.teamName }}</span>
            </p>
          </div>
        </div>
      </div>

      <!-- Roster Table -->
      <div class="roster-card surface-card">
        <div class="roster-bar">
          <div class="search-wrap">
            <Search :size="16" aria-hidden="true" />
            <input
              v-model="searchQuery"
              type="search"
              aria-label="Filter attendees"
              placeholder="Search name, email, or ticket..."
              class="roster-search"
            />
          </div>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="!selectedEventId"
            @click="exportCsv"
          >
            <Download :size="15" aria-hidden="true" />
            Export CSV
          </button>
        </div>

        <div v-if="loadingAttendees" class="loading-box">Loading attendee roster...</div>

        <div v-else tabindex="0" role="region" aria-labelledby="roster-cap" class="table-wrapper">
          <table class="data-table">
            <caption id="roster-cap">
              Attendee Roster ({{ filteredAttendees.length }})
            </caption>
            <thead>
              <tr>
                <th scope="col">Attendee</th>
                <th scope="col">Ticket</th>
                <th scope="col">Status</th>
                <th scope="col">Check-In</th>
                <th scope="col">Quick Action</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="filteredAttendees.length === 0">
                <td colspan="5">No attendees match your filter.</td>
              </tr>
              <tr v-for="att in filteredAttendees" :key="att.id">
                <th scope="row">
                  <div>{{ att.userName }}</div>
                  <small class="sub-cell">{{ att.department }} {{ att.teamName ? `· ${att.teamName}` : '' }}</small>
                </th>
                <td data-label="Ticket" class="mono">{{ att.ticketCode }}</td>
                <td data-label="Status">
                  <span
                    class="badge"
                    :class="att.status === 'confirmed' ? 'badge-success' : 'badge-warning'"
                  >
                    {{ att.status }}
                  </span>
                </td>
                <td data-label="Check-In">
                  <span v-if="att.checkedInAt" class="badge badge-brand">
                    {{ new Date(att.checkedInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }}
                  </span>
                  <span v-else class="sub-cell">Pending</span>
                </td>
                <td data-label="Quick Action">
                  <button
                    v-if="!att.checkedInAt && att.status === 'confirmed'"
                    type="button"
                    class="btn btn-secondary btn-sm"
                    @click="verifyCode(att.ticketCode)"
                  >
                    Check In
                  </button>
                  <span v-else class="sub-cell">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.checkin-grid {
  display: flex;
  flex-direction: column;
  gap: 1.15rem;
}

.desk-card,
.roster-card {
  padding: 1.2rem;
}

.desk-head {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  margin-block-end: 1rem;
}

.desk-head h2 {
  margin: 0;
  font-size: 1.2rem;
}

.desk-head p {
  margin: 0.15rem 0 0;
  font-size: 0.85rem;
  color: var(--text-secondary);
}

.verify-form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.65rem;
}

.camera-box {
  margin-block-start: 1rem;
  max-inline-size: 360px;
  border-radius: var(--radius-md);
  overflow: hidden;
  border: 2px solid var(--brand);
}

.camera-video {
  inline-size: 100%;
  display: block;
}

.result-banner {
  margin-block-start: 1rem;
  padding: 0.85rem 1rem;
  border-radius: var(--radius-sm);
  display: flex;
  align-items: flex-start;
  gap: 0.65rem;
}

.result-banner p {
  margin: 0.2rem 0 0;
  font-size: 0.84rem;
}

.result-banner.ok {
  background: var(--success-soft);
  color: var(--success);
}

.result-banner.err {
  background: var(--danger-soft);
  color: var(--danger);
}

.roster-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-block-end: 0.9rem;
}

.search-wrap {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0 0.75rem;
  min-block-size: 40px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  flex: 1;
  max-inline-size: 360px;
}

.roster-search {
  border: 0;
  background: transparent;
  inline-size: 100%;
  outline: none;
}

.sub-cell {
  font-size: 0.78rem;
  color: var(--text-muted);
  font-weight: 500;
}

.loading-box {
  padding: 2rem;
  text-align: center;
  color: var(--text-muted);
}
</style>
