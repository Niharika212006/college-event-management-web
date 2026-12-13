<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { BarChart3, CheckCircle2, Clock, DollarSign, ShieldCheck, Users, XCircle } from 'lucide-vue-next'
import { apiRequest, ApiError } from '../services/api'
import { useAuth } from '../composables/useAuth'
import { useToast } from '../composables/useToast'
import { formatInr } from '../utils/currency'
import type { AnalyticsOverview, PaymentLedgerItem } from '../types'

const emit = defineEmits<{
  eventsChanged: []
}>()

const { isAdmin } = useAuth()
const { pushToast } = useToast()

const data = ref<AnalyticsOverview | null>(null)
const ledger = ref<PaymentLedgerItem[]>([])
const loading = ref(true)

const checkInRate = computed(() => {
  if (!data.value || !data.value.kpis.totalRegistrations) return 0
  return Math.round((data.value.kpis.totalCheckIns / data.value.kpis.totalRegistrations) * 100)
})

const maxCatRegs = computed(() => {
  if (!data.value || data.value.byCategory.length === 0) return 1
  return Math.max(1, ...data.value.byCategory.map((c) => c.registrations))
})

async function loadAnalytics() {
  loading.value = true
  try {
    const [ov, leg] = await Promise.all([
      apiRequest<AnalyticsOverview>('/api/analytics/overview'),
      apiRequest<{ ledger: PaymentLedgerItem[] }>('/api/payments/ledger'),
    ])
    data.value = ov
    ledger.value = leg.ledger
  } catch (err) {
    pushToast('Failed to load analytics', err instanceof ApiError ? err.message : 'Error', 'error')
  } finally {
    loading.value = false
  }
}

async function handleApproval(eventId: number, status: 'approved' | 'rejected') {
  try {
    await apiRequest(`/api/events/${eventId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    })
    pushToast(
      status === 'approved' ? 'Event Approved' : 'Event Rejected',
      'Organizer has been notified.',
      status === 'approved' ? 'success' : 'info'
    )
    await loadAnalytics()
    emit('eventsChanged')
  } catch (err) {
    pushToast('Action failed', err instanceof ApiError ? err.message : 'Error', 'error')
  }
}

onMounted(() => {
  void loadAnalytics()
})

defineExpose({ reload: loadAnalytics })
</script>

<template>
  <section class="analytics-section">
    <div v-if="loading" class="loading-box">Loading campus analytics...</div>

    <template v-else-if="data">
      <!-- KPI Grid -->
      <div class="kpi-grid">
        <div class="kpi-card surface-card">
          <div class="kpi-icon"><BarChart3 :size="20" aria-hidden="true" /></div>
          <div>
            <small>Total Events</small>
            <strong>{{ data.kpis.totalEvents }}</strong>
          </div>
        </div>
        <div class="kpi-card surface-card">
          <div class="kpi-icon"><Users :size="20" aria-hidden="true" /></div>
          <div>
            <small>Confirmed Registrations</small>
            <strong>{{ data.kpis.totalRegistrations }}</strong>
          </div>
        </div>
        <div class="kpi-card surface-card">
          <div class="kpi-icon"><CheckCircle2 :size="20" aria-hidden="true" /></div>
          <div>
            <small>Verified Check-Ins ({{ checkInRate }}%)</small>
            <strong>{{ data.kpis.totalCheckIns }}</strong>
          </div>
        </div>
        <div class="kpi-card surface-card">
          <div class="kpi-icon"><Clock :size="20" aria-hidden="true" /></div>
          <div>
            <small>Pending Approval / Waitlist</small>
            <strong>{{ data.kpis.pendingEvents }} / {{ data.kpis.totalWaitlisted }}</strong>
          </div>
        </div>
        <div class="kpi-card surface-card">
          <div class="kpi-icon"><DollarSign :size="20" aria-hidden="true" /></div>
          <div>
            <small>Collected Ticket Revenue</small>
            <strong>{{ formatInr(data.kpis.totalRevenueCents || 0, true) }}</strong>
          </div>
        </div>
      </div>

      <!-- Admin Approvals Queue -->
      <div v-if="isAdmin && data.pendingApprovals.length > 0" class="approvals-card surface-card">
        <div class="card-head">
          <ShieldCheck :size="20" aria-hidden="true" />
          <h3>Pending Event Approvals ({{ data.pendingApprovals.length }})</h3>
        </div>
        <div class="approval-list">
          <div v-for="item in data.pendingApprovals" :key="item.id" class="approval-row">
            <div>
              <strong>{{ item.title }}</strong>
              <p class="approval-meta">
                {{ item.category }} · {{ item.clubName || 'Campus' }} · Organizer: {{ item.organizerName }} ·
                Venue: {{ item.venueName || 'TBA' }} ({{ new Date(item.startAt).toLocaleDateString() }})
              </p>
            </div>
            <div class="approval-btns">
              <button
                type="button"
                class="btn btn-success btn-sm"
                @click="handleApproval(item.id, 'approved')"
              >
                <CheckCircle2 :size="15" aria-hidden="true" />
                Approve
              </button>
              <button
                type="button"
                class="btn btn-danger btn-sm"
                @click="handleApproval(item.id, 'rejected')"
              >
                <XCircle :size="15" aria-hidden="true" />
                Reject
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Category Chart + Event Performance Table -->
      <div class="analytics-split">
        <div class="chart-card surface-card">
          <h3>Registrations by Category</h3>
          <div class="bars-list">
            <div v-for="cat in data.byCategory" :key="cat.category" class="bar-row">
              <div class="bar-labels">
                <strong>{{ cat.category }}</strong>
                <span>{{ cat.registrations }} regs · {{ cat.checkIns }} check-ins</span>
              </div>
              <div class="bar-track" aria-hidden="true">
                <div
                  class="bar-fill"
                  :style="{ width: `${Math.round((cat.registrations / maxCatRegs) * 100)}%` }"
                ></div>
              </div>
            </div>
          </div>
        </div>

        <div class="table-card surface-card">
          <div tabindex="0" role="region" aria-labelledby="analytics-table-cap" class="table-wrapper">
            <table class="data-table">
              <caption id="analytics-table-cap">Event Utilization & Attendance</caption>
              <thead>
                <tr>
                  <th scope="col">Event</th>
                  <th scope="col">Status</th>
                  <th scope="col">Seats</th>
                  <th scope="col">Waitlist</th>
                  <th scope="col">Check-Ins</th>
                  <th scope="col">Revenue</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="ev in data.topEvents" :key="ev.id">
                  <th scope="row">
                    <div>{{ ev.title }}</div>
                    <small class="sub">{{ ev.venueName || 'TBA' }}</small>
                  </th>
                  <td data-label="Status">
                    <span
                      class="badge"
                      :class="
                        ev.status === 'approved'
                          ? 'badge-success'
                          : ev.status === 'pending'
                            ? 'badge-warning'
                            : 'badge-danger'
                      "
                    >
                      {{ ev.status }}
                    </span>
                  </td>
                  <td data-label="Seats">{{ ev.confirmedCount }} / {{ ev.capacity }}</td>
                  <td data-label="Waitlist">{{ ev.waitlistedCount }}</td>
                  <td data-label="Check-Ins">{{ ev.checkedInCount }}</td>
                  <td data-label="Revenue">{{ formatInr(ev.revenueCents || 0, true) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Payment Transactions Ledger -->
      <div class="table-card surface-card">
        <div tabindex="0" role="region" aria-labelledby="ledger-cap" class="table-wrapper">
          <table class="data-table">
            <caption id="ledger-cap">Recent Payment Transactions ({{ ledger.length }})</caption>
            <thead>
              <tr>
                <th scope="col">Transaction Ref</th>
                <th scope="col">Attendee</th>
                <th scope="col">Event</th>
                <th scope="col">Method / Promo</th>
                <th scope="col">Amount</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="ledger.length === 0">
                <td colspan="6">No payment transactions recorded yet.</td>
              </tr>
              <tr v-for="tx in ledger" :key="tx.id">
                <th scope="row" class="mono">{{ tx.transactionRef }}</th>
                <td data-label="Attendee">{{ tx.attendeeName }}</td>
                <td data-label="Event">{{ tx.eventTitle }}</td>
                <td data-label="Method">
                  {{ tx.paymentMethod }}
                  <span v-if="tx.promoCode" class="badge badge-brand" style="margin-inline-start:0.3rem">{{ tx.promoCode }}</span>
                </td>
                <td data-label="Amount">{{ formatInr(tx.amountCents, true) }}</td>
                <td data-label="Status">
                  <span
                    class="badge"
                    :class="tx.status === 'paid' ? 'badge-success' : tx.status === 'refunded' ? 'badge-warning' : 'badge-neutral'"
                  >
                    {{ tx.status }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.analytics-section {
  display: flex;
  flex-direction: column;
  gap: 1.15rem;
}

.loading-box {
  padding: 2.5rem;
  text-align: center;
  color: var(--text-muted);
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 0.9rem;
}

.kpi-card {
  padding: 1.05rem 1.15rem;
  display: flex;
  align-items: center;
  gap: 0.9rem;
}

.kpi-icon {
  inline-size: 44px;
  block-size: 44px;
  border-radius: 12px;
  background: var(--brand-soft);
  color: var(--brand);
  display: grid;
  place-items: center;
  flex: none;
}

.kpi-card small {
  display: block;
  font-size: 0.78rem;
  color: var(--text-muted);
  font-weight: 600;
}

.kpi-card strong {
  font-size: 1.45rem;
  font-weight: 800;
}

.approvals-card {
  padding: 1.15rem;
  border-color: color-mix(in srgb, var(--warning) 45%, var(--border-color));
}

.card-head {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  color: var(--warning);
  margin-block-end: 0.85rem;
}

.card-head h3 {
  margin: 0;
  color: var(--text-primary);
}

.approval-list {
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
}

.approval-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.75rem;
  padding: 0.85rem;
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  border: 1px solid var(--border-color);
}

.approval-meta {
  margin: 0.2rem 0 0;
  font-size: 0.82rem;
  color: var(--text-secondary);
}

.approval-btns {
  display: flex;
  gap: 0.5rem;
}

.analytics-split {
  display: grid;
  grid-template-columns: 1fr 1.45fr;
  gap: 1rem;
  align-items: start;
}

.chart-card {
  padding: 1.15rem;
}

.chart-card h3 {
  margin: 0 0 1rem;
  font-size: 1.02rem;
}

.bars-list {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}

.bar-labels {
  display: flex;
  justify-content: space-between;
  font-size: 0.84rem;
  margin-block-end: 0.3rem;
}

.bar-labels span {
  color: var(--text-secondary);
}

.bar-track {
  block-size: 10px;
  border-radius: 999px;
  background: var(--bg-muted);
  overflow: hidden;
}

.bar-fill {
  block-size: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #4f46e5, #06b6d4);
}

.table-card {
  padding: 0.5rem;
}

.sub {
  font-weight: 500;
  color: var(--text-muted);
}

@media (max-width: 920px) {
  .analytics-split {
    grid-template-columns: 1fr;
  }
}
</style>
