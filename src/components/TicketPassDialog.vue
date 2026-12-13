<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import {
  Award,
  CalendarPlus,
  CheckCircle2,
  Clock,
  MapPin,
  Printer,
  QrCode,
  Trash2,
  Users,
  X,
} from 'lucide-vue-next'
import { apiRequest, ApiError } from '../services/api'
import { useToast } from '../composables/useToast'
import { attachDialogLightDismiss } from '../composables/useFormA11y'
import { downloadEventIcs } from '../utils/ics'
import type { CertificateData, TicketPass } from '../types'

const emit = defineEmits<{
  cancelled: []
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const loading = ref(false)
const ticket = ref<TicketPass | null>(null)
const certificate = ref<CertificateData | null>(null)
const showCertificate = ref(false)
const confirmCancel = ref(false)
const cancelling = ref(false)

const { pushToast } = useToast()

let cleanupDismiss: (() => void) | null = null
onMounted(() => {
  if (dialogRef.value) {
    cleanupDismiss = attachDialogLightDismiss(dialogRef.value, () => {
      confirmCancel.value = false
      showCertificate.value = false
    })
  }
})
onUnmounted(() => cleanupDismiss?.())

async function open(registrationId: number, openCert = false) {
  ticket.value = null
  certificate.value = null
  showCertificate.value = openCert
  confirmCancel.value = false
  loading.value = true
  dialogRef.value?.showModal()

  try {
    const data = await apiRequest<{ ticket: TicketPass }>(`/api/registrations/${registrationId}/ticket`)
    ticket.value = data.ticket

    if (openCert && data.ticket.checkedInAt && data.ticket.certificateEnabled) {
      await loadCertificate(registrationId)
    }
  } catch (err) {
    pushToast('Could not load pass', err instanceof ApiError ? err.message : 'Error', 'error')
    dialogRef.value?.close()
  } finally {
    loading.value = false
  }
}

async function loadCertificate(registrationId: number) {
  try {
    const data = await apiRequest<{ certificate: CertificateData }>(
      `/api/registrations/${registrationId}/certificate`
    )
    certificate.value = data.certificate
    showCertificate.value = true
  } catch (err) {
    pushToast(
      'Certificate unavailable',
      err instanceof ApiError ? err.message : 'Check-in required first.',
      'warning'
    )
  }
}

function close() {
  dialogRef.value?.close()
}

function addToCalendar() {
  if (!ticket.value) return
  downloadEventIcs({
    id: ticket.value.eventId,
    title: ticket.value.eventTitle,
    description: `Ticket Code: ${ticket.value.ticketCode} (${ticket.value.clubName})`,
    location: `${ticket.value.venueName} ${ticket.value.venueBuilding}`.trim(),
    startAt: ticket.value.startAt,
    endAt: ticket.value.endAt,
  })
  pushToast('Calendar file downloaded', 'Import the .ics file into your calendar app.', 'success')
}

async function cancelRegistration() {
  if (!ticket.value) return
  cancelling.value = true
  try {
    const res = await apiRequest<{ cancelled: boolean; promotedWaitlistUserId: number | null }>(
      `/api/registrations/${ticket.value.id}`,
      { method: 'DELETE' }
    )
    pushToast(
      'Registration cancelled',
      res.promotedWaitlistUserId
        ? 'Your spot was automatically offered to the next person on the waitlist.'
        : 'Your seat has been released.',
      'info'
    )
    emit('cancelled')
    close()
  } catch (err) {
    pushToast('Cancellation failed', err instanceof ApiError ? err.message : 'Error', 'error')
  } finally {
    cancelling.value = false
  }
}

function printDocument() {
  window.print()
}

defineExpose({ open, close })
</script>

<template>
  <dialog ref="dialogRef" closedby="any" aria-labelledby="ticket-dialog-title">
    <div class="dialog-header">
      <h1 id="ticket-dialog-title">
        {{ showCertificate ? 'Verified Participation Certificate' : 'Digital Campus Pass' }}
      </h1>
      <button type="button" class="icon-btn" aria-label="Close pass" @click="close">
        <X :size="18" aria-hidden="true" />
      </button>
    </div>

    <div class="dialog-body">
      <div v-if="loading" class="loading-box">Loading pass details...</div>

      <template v-else-if="ticket && showCertificate && certificate">
        <div class="certificate-sheet printable-area">
          <div class="cert-border">
            <p class="cert-kicker">CAMPUSPULSE VERIFIED CREDENTIAL</p>
            <h2 class="cert-heading">Certificate of Participation</h2>
            <p class="cert-sub">This certifies that</p>
            <p class="cert-name">{{ certificate.attendeeName }}</p>
            <p class="cert-meta">
              {{ certificate.department }}
              <span v-if="certificate.rollNumber"> · {{ certificate.rollNumber }}</span>
            </p>
            <p class="cert-body">
              actively participated in <strong>{{ certificate.eventTitle }}</strong>
              <span v-if="certificate.teamName"> as part of team <strong>{{ certificate.teamName }}</strong></span>,
              organized by <strong>{{ certificate.clubName }}</strong>.
            </p>
            <div class="cert-footer">
              <div>
                <small>Issued On</small>
                <strong>{{ new Date(certificate.issuedAt).toLocaleDateString() }}</strong>
              </div>
              <div>
                <small>Credential ID</small>
                <strong class="mono">{{ certificate.certificateId }}</strong>
              </div>
              <div>
                <small>Authorized By</small>
                <strong>{{ certificate.organizerName }}</strong>
              </div>
            </div>
          </div>
        </div>

        <div class="pass-actions">
          <button type="button" class="btn btn-primary" @click="printDocument">
            <Printer :size="16" aria-hidden="true" />
            Print / Save PDF
          </button>
          <button type="button" class="btn btn-secondary" @click="showCertificate = false">
            <QrCode :size="16" aria-hidden="true" />
            Back to QR Pass
          </button>
        </div>
      </template>

      <template v-else-if="ticket">
        <div class="ticket-shell printable-area">
          <div class="ticket-banner" :class="`theme-${ticket.bannerTheme || 'indigo'}`">
            <div class="ticket-top">
              <span class="ticket-club">{{ ticket.clubName }}</span>
              <span
                class="badge"
                :class="ticket.status === 'confirmed' ? 'badge-success' : 'badge-warning'"
              >
                {{ ticket.status === 'confirmed' ? 'Confirmed Seat' : 'Waitlisted' }}
              </span>
            </div>
            <h2 class="ticket-event">{{ ticket.eventTitle }}</h2>
            <p class="ticket-when">
              <Clock :size="15" aria-hidden="true" />
              <span>{{ new Date(ticket.startAt).toLocaleString() }}</span>
            </p>
            <p class="ticket-where">
              <MapPin :size="15" aria-hidden="true" />
              <span>{{ ticket.venueName }} <span v-if="ticket.venueBuilding">({{ ticket.venueBuilding }})</span></span>
            </p>
          </div>

          <div class="ticket-split">
            <div class="ticket-details">
              <div class="detail-pair">
                <span class="detail-label">Attendee</span>
                <strong>{{ ticket.attendeeName }}</strong>
                <small>{{ ticket.department }} {{ ticket.rollNumber ? `· ${ticket.rollNumber}` : '' }}</small>
              </div>

              <div v-if="ticket.teamName" class="detail-pair">
                <span class="detail-label">Team</span>
                <strong>
                  <Users :size="14" aria-hidden="true" /> {{ ticket.teamName }}
                </strong>
                <small>{{ ticket.teamMembers.join(', ') }}</small>
              </div>

              <div class="detail-pair">
                <span class="detail-label">Ticket Code</span>
                <strong class="mono code-pill">{{ ticket.ticketCode }}</strong>
              </div>

              <div v-if="ticket.checkedInAt" class="checkin-pill">
                <CheckCircle2 :size="16" aria-hidden="true" />
                <span>Checked in at {{ new Date(ticket.checkedInAt).toLocaleTimeString() }}</span>
              </div>
            </div>

            <div class="qr-box">
              <div class="qr-frame" v-html="ticket.qrSvg" aria-label="Scannable QR ticket code"></div>
              <small class="qr-caption">Scan at venue entry desk</small>
            </div>
          </div>
        </div>

        <div class="pass-actions">
          <button type="button" class="btn btn-secondary btn-sm" @click="addToCalendar">
            <CalendarPlus :size="16" aria-hidden="true" />
            Add to Calendar
          </button>

          <button
            v-if="ticket.checkedInAt && ticket.certificateEnabled"
            type="button"
            class="btn btn-primary btn-sm"
            @click="loadCertificate(ticket.id)"
          >
            <Award :size="16" aria-hidden="true" />
            View Certificate
          </button>

          <button
            v-if="!ticket.checkedInAt && !confirmCancel"
            type="button"
            class="btn btn-ghost btn-sm cancel-link"
            @click="confirmCancel = true"
          >
            <Trash2 :size="15" aria-hidden="true" />
            Cancel Seat
          </button>
        </div>

        <div v-if="confirmCancel" class="confirm-strip" role="alert">
          <span>Release your seat for <strong>{{ ticket.eventTitle }}</strong>?</span>
          <div class="confirm-btns">
            <button type="button" class="btn btn-secondary btn-sm" @click="confirmCancel = false">
              Keep Seat
            </button>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              :disabled="cancelling"
              @click="cancelRegistration"
            >
              {{ cancelling ? 'Cancelling...' : 'Confirm Cancel' }}
            </button>
          </div>
        </div>
      </template>
    </div>
  </dialog>
</template>

<style scoped>
.loading-box {
  padding: 2.5rem;
  text-align: center;
  color: var(--text-muted);
}

.ticket-shell {
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
  overflow: hidden;
  background: var(--bg-elevated);
}

.ticket-banner {
  padding: 1.25rem;
  color: #ffffff;
}

.ticket-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  margin-block-end: 0.65rem;
}

.ticket-club {
  font-size: 0.78rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  opacity: 0.92;
}

.ticket-event {
  margin: 0 0 0.65rem;
  font-size: 1.22rem;
  line-height: 1.25;
}

.ticket-when,
.ticket-where {
  margin: 0.25rem 0 0;
  display: flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.86rem;
  opacity: 0.95;
}

.ticket-split {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 1.25rem;
  padding: 1.25rem;
  align-items: center;
}

.ticket-details {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.detail-pair {
  display: flex;
  flex-direction: column;
  gap: 0.12rem;
}

.detail-label {
  font-size: 0.74rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
  font-weight: 700;
}

.detail-pair small {
  color: var(--text-secondary);
  font-size: 0.8rem;
}

.code-pill {
  display: inline-block;
  align-self: flex-start;
  padding: 0.28rem 0.65rem;
  border-radius: 8px;
  background: var(--brand-soft);
  color: var(--brand);
  font-size: 0.95rem;
}

.checkin-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.45rem 0.75rem;
  border-radius: var(--radius-sm);
  background: var(--success-soft);
  color: var(--success);
  font-size: 0.82rem;
  font-weight: 700;
}

.qr-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.4rem;
}

.qr-frame {
  padding: 0.5rem;
  border-radius: var(--radius-md);
  background: #ffffff;
  border: 1px solid var(--border-color);
  inline-size: 168px;
  block-size: 168px;
}

.qr-frame :deep(svg) {
  inline-size: 100%;
  block-size: 100%;
}

.qr-caption {
  font-size: 0.74rem;
  color: var(--text-muted);
}

.pass-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
  margin-block-start: 1rem;
}

.cancel-link {
  margin-inline-start: auto;
  color: var(--danger);
}

.confirm-strip {
  margin-block-start: 0.9rem;
  padding: 0.85rem 1rem;
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
  border: 1px solid color-mix(in srgb, var(--danger) 35%, transparent);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  font-size: 0.88rem;
}

.confirm-btns {
  display: flex;
  gap: 0.5rem;
}

.certificate-sheet {
  padding: 0.5rem;
  background: #ffffff;
  color: #0f172a;
  border-radius: var(--radius-md);
  border: 2px solid #cbd5e1;
}

.cert-border {
  border: 3px double #4f46e5;
  padding: 2rem 1.5rem;
  border-radius: var(--radius-sm);
  text-align: center;
}

.cert-kicker {
  margin: 0;
  font-size: 0.74rem;
  font-weight: 800;
  letter-spacing: 0.16em;
  color: #4f46e5;
}

.cert-heading {
  margin: 0.45rem 0 0.75rem;
  font-size: 1.65rem;
  font-weight: 800;
}

.cert-sub {
  margin: 0;
  color: #475569;
}

.cert-name {
  margin: 0.45rem 0 0.2rem;
  font-size: 1.5rem;
  font-weight: 800;
  color: #0f172a;
}

.cert-meta {
  margin: 0 0 1rem;
  font-size: 0.86rem;
  color: #475569;
}

.cert-body {
  margin: 0 auto 1.5rem;
  max-inline-size: 52ch;
  line-height: 1.6;
  color: #1e293b;
}

.cert-footer {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1rem;
  padding-block-start: 1.15rem;
  border-top: 1px solid #e2e8f0;
  font-size: 0.82rem;
}

.cert-footer small {
  display: block;
  color: #64748b;
  margin-block-end: 0.15rem;
}

@media (max-width: 560px) {
  .ticket-split {
    grid-template-columns: 1fr;
    justify-items: start;
  }
  .cert-footer {
    grid-template-columns: 1fr;
  }
}

@media print {
  dialog::backdrop {
    display: none;
  }
  .dialog-header,
  .pass-actions,
  .confirm-strip {
    display: none !important;
  }
}
</style>
