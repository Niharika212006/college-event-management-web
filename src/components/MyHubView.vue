<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Award, Bookmark, Calendar, CheckCircle2, CreditCard, LogIn, MapPin, QrCode, Receipt, Ticket, UserCog } from 'lucide-vue-next'
import { apiRequest, ApiError } from '../services/api'
import { useAuth } from '../composables/useAuth'
import { useToast } from '../composables/useToast'
import { formatInr } from '../utils/currency'
import type { CampusEvent, MyRegistration, PaymentRecord } from '../types'

const props = defineProps<{
  events: CampusEvent[]
}>()

const emit = defineEmits<{
  openAuth: []
  openTicket: [registrationId: number, openCert?: boolean]
  openDetail: [event: CampusEvent]
}>()

const { currentUser, isAuthenticated, refreshSession } = useAuth()
const { pushToast } = useToast()

const registrations = ref<MyRegistration[]>([])
const payments = ref<PaymentRecord[]>([])
const loading = ref(false)
const savingProfile = ref(false)
const showProfileEdit = ref(false)

const editName = ref('')
const editDept = ref('')
const editYear = ref('')
const editRoll = ref('')
const editBio = ref('')

const bookmarkedEvents = computed(() => props.events.filter((e) => e.isBookmarked))
const certificatesEarned = computed(
  () => registrations.value.filter((r) => Boolean(r.checkedInAt) && Boolean(r.certificateEnabled)).length
)

async function loadMyRegistrations() {
  if (!isAuthenticated.value) {
    registrations.value = []
    payments.value = []
    return
  }
  loading.value = true
  try {
    const [regRes, payRes] = await Promise.all([
      apiRequest<{ registrations: MyRegistration[] }>('/api/registrations/mine'),
      apiRequest<{ payments: PaymentRecord[] }>('/api/payments/mine'),
    ])
    registrations.value = regRes.registrations
    payments.value = payRes.payments
  } finally {
    loading.value = false
  }
}

function openProfileEditor() {
  if (!currentUser.value) return
  editName.value = currentUser.value.name
  editDept.value = currentUser.value.department
  editYear.value = currentUser.value.yearOfStudy
  editRoll.value = currentUser.value.rollNumber
  editBio.value = currentUser.value.bio
  showProfileEdit.value = !showProfileEdit.value
}

async function saveProfile() {
  savingProfile.value = true
  try {
    await apiRequest('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        name: editName.value,
        department: editDept.value,
        yearOfStudy: editYear.value,
        rollNumber: editRoll.value,
        bio: editBio.value,
      }),
    })
    await refreshSession()
    showProfileEdit.value = false
    pushToast('Profile updated', 'Your campus profile has been saved.', 'success')
  } catch (err) {
    pushToast('Update failed', err instanceof ApiError ? err.message : 'Error', 'error')
  } finally {
    savingProfile.value = false
  }
}

watch(isAuthenticated, () => {
  void loadMyRegistrations()
})

onMounted(() => {
  void loadMyRegistrations()
})

defineExpose({ reload: loadMyRegistrations })
</script>

<template>
  <section class="hub-section">
    <div v-if="!isAuthenticated" class="signin-prompt surface-card">
      <Ticket :size="34" aria-hidden="true" />
      <h2>Your Personal Campus Hub</h2>
      <p>Sign in to access your digital QR passes, waitlist status, saved events, and verified certificates.</p>
      <button type="button" class="btn btn-primary" @click="emit('openAuth')">
        <LogIn :size="16" aria-hidden="true" />
        Sign In or Create Account
      </button>
    </div>

    <template v-else-if="currentUser">
      <!-- Profile & Stats Strip -->
      <div class="hub-hero surface-card">
        <div class="profile-summary">
          <span class="big-avatar" aria-hidden="true">{{ currentUser.name.charAt(0).toUpperCase() }}</span>
          <div>
            <h2>{{ currentUser.name }}</h2>
            <p class="profile-sub">
              {{ currentUser.department }} · {{ currentUser.yearOfStudy }}
              <span v-if="currentUser.rollNumber"> · {{ currentUser.rollNumber }}</span>
            </p>
            <p v-if="currentUser.bio" class="profile-bio">{{ currentUser.bio }}</p>
          </div>
        </div>

        <div class="hub-actions">
          <button type="button" class="btn btn-secondary btn-sm" @click="openProfileEditor">
            <UserCog :size="15" aria-hidden="true" />
            {{ showProfileEdit ? 'Close Editor' : 'Edit Profile' }}
          </button>
        </div>
      </div>

      <form v-if="showProfileEdit" class="profile-form surface-card" @submit.prevent="saveProfile">
        <div class="profile-grid">
          <div class="form-field">
            <label for="prof-name">Full Name</label>
            <input id="prof-name" v-model="editName" type="text" class="form-input" required />
          </div>
          <div class="form-field">
            <label for="prof-dept">Department</label>
            <input id="prof-dept" v-model="editDept" type="text" class="form-input" />
          </div>
          <div class="form-field">
            <label for="prof-year">Year / Designation</label>
            <input id="prof-year" v-model="editYear" type="text" class="form-input" />
          </div>
          <div class="form-field">
            <label for="prof-roll">Roll / ID</label>
            <input id="prof-roll" v-model="editRoll" type="text" class="form-input" />
          </div>
        </div>
        <div class="form-field">
          <label for="prof-bio">Bio</label>
          <input id="prof-bio" v-model="editBio" type="text" class="form-input" />
        </div>
        <button type="submit" class="btn btn-primary btn-sm" :disabled="savingProfile">
          {{ savingProfile ? 'Saving...' : 'Save Profile' }}
        </button>
      </form>

      <div class="kpi-strip">
        <div class="kpi-box surface-card">
          <small>Active Passes</small>
          <strong>{{ registrations.filter((r) => r.status === 'confirmed').length }}</strong>
        </div>
        <div class="kpi-box surface-card">
          <small>Waitlisted</small>
          <strong>{{ registrations.filter((r) => r.status === 'waitlisted').length }}</strong>
        </div>
        <div class="kpi-box surface-card">
          <small>Saved Events</small>
          <strong>{{ bookmarkedEvents.length }}</strong>
        </div>
        <div class="kpi-box surface-card">
          <small>Certificates Earned</small>
          <strong>{{ certificatesEarned }}</strong>
        </div>
      </div>

      <!-- Passes & Certificates -->
      <div class="hub-block">
        <h3>My Event Passes & Certificates</h3>
        <div v-if="loading" class="muted-msg">Loading passes...</div>
        <div v-else-if="registrations.length === 0" class="empty-card surface-card">
          You have not registered for any events yet. Browse the Discover tab to grab a seat!
        </div>
        <div v-else class="passes-grid">
          <article v-for="reg in registrations" :key="reg.id" class="pass-card surface-card">
            <div class="pass-top">
              <span
                class="badge"
                :class="reg.status === 'confirmed' ? 'badge-success' : 'badge-warning'"
              >
                {{ reg.status }}
              </span>
              <span class="mono pass-code">{{ reg.ticketCode }}</span>
            </div>

            <h4>{{ reg.eventTitle }}</h4>
            <p class="pass-meta">
              <Calendar :size="14" aria-hidden="true" />
              {{ new Date(reg.startAt).toLocaleString() }}
            </p>
            <p class="pass-meta">
              <MapPin :size="14" aria-hidden="true" />
              {{ reg.venueName }}
            </p>

            <p v-if="reg.checkedInAt" class="checked-note">
              <CheckCircle2 :size="14" aria-hidden="true" />
              Checked in ({{ new Date(reg.checkedInAt).toLocaleDateString() }})
            </p>

            <div class="pass-btns">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                @click="emit('openTicket', reg.id, false)"
              >
                <QrCode :size="15" aria-hidden="true" />
                QR Pass
              </button>
              <button
                v-if="reg.checkedInAt && reg.certificateEnabled"
                type="button"
                class="btn btn-secondary btn-sm"
                @click="emit('openTicket', reg.id, true)"
              >
                <Award :size="15" aria-hidden="true" />
                Certificate
              </button>
            </div>
          </article>
        </div>
      </div>

      <!-- Bookmarked Events -->
      <div class="hub-block">
        <h3>Saved Events</h3>
        <div v-if="bookmarkedEvents.length === 0" class="empty-card surface-card">
          <Bookmark :size="18" aria-hidden="true" />
          <span>No bookmarked events yet. Tap the bookmark icon on any event card to save it for later.</span>
        </div>
        <div v-else class="saved-grid">
          <div v-for="ev in bookmarkedEvents" :key="ev.id" class="saved-row surface-card">
            <div>
              <span class="badge badge-brand">{{ ev.category }}</span>
              <h4>{{ ev.title }}</h4>
              <small>{{ new Date(ev.startAt).toLocaleDateString() }} · {{ ev.venueName }}</small>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" @click="emit('openDetail', ev)">
              Open
            </button>
          </div>
        </div>
      </div>

      <!-- Payment History & Receipts -->
      <div class="hub-block">
        <h3>
          <Receipt :size="18" style="display:inline;vertical-align:-3px" aria-hidden="true" />
          Payment History &amp; Receipts
        </h3>
        <div v-if="payments.length === 0" class="empty-card surface-card">
          <CreditCard :size="18" aria-hidden="true" />
          <span>No paid event transactions yet. Paid pass receipts and auto-refunds appear here.</span>
        </div>
        <div v-else tabindex="0" role="region" aria-labelledby="my-payments-cap" class="table-wrapper">
          <table class="data-table">
            <caption id="my-payments-cap">Transaction Receipts</caption>
            <thead>
              <tr>
                <th scope="col">Reference</th>
                <th scope="col">Event</th>
                <th scope="col">Method</th>
                <th scope="col">Amount</th>
                <th scope="col">Status</th>
                <th scope="col">Date</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in payments" :key="p.id">
                <th scope="row" class="mono">{{ p.transactionRef }}</th>
                <td data-label="Event">{{ p.eventTitle }}</td>
                <td data-label="Method">
                  {{ p.paymentMethod }}
                  <span v-if="p.cardLast4">({{ p.cardLast4 }})</span>
                  <span v-if="p.promoCode" class="badge badge-brand" style="margin-inline-start:0.35rem">{{ p.promoCode }}</span>
                </td>
                <td data-label="Amount">{{ formatInr(p.amountCents, true) }}</td>
                <td data-label="Status">
                  <span
                    class="badge"
                    :class="
                      p.status === 'paid'
                        ? 'badge-success'
                        : p.status === 'refunded'
                          ? 'badge-warning'
                          : 'badge-neutral'
                    "
                  >
                    {{ p.status }}
                  </span>
                </td>
                <td data-label="Date">{{ new Date(p.createdAt).toLocaleDateString() }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.hub-section {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.signin-prompt {
  padding: 3rem 1.5rem;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.65rem;
}

.signin-prompt h2 {
  margin: 0;
}

.signin-prompt p {
  margin: 0 0 0.5rem;
  color: var(--text-secondary);
  max-inline-size: 46ch;
}

.hub-hero {
  padding: 1.25rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
}

.profile-summary {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.big-avatar {
  inline-size: 56px;
  block-size: 56px;
  border-radius: 50%;
  background: linear-gradient(135deg, #4f46e5, #06b6d4);
  color: #ffffff;
  font-size: 1.35rem;
  font-weight: 800;
  display: grid;
  place-items: center;
  flex: none;
}

.profile-summary h2 {
  margin: 0;
  font-size: 1.25rem;
}

.profile-sub {
  margin: 0.15rem 0 0;
  font-size: 0.86rem;
  color: var(--text-secondary);
}

.profile-bio {
  margin: 0.35rem 0 0;
  font-size: 0.84rem;
  color: var(--text-muted);
}

.profile-form {
  padding: 1.15rem;
}

.profile-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 0.75rem;
}

.kpi-strip {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 0.85rem;
}

.kpi-box {
  padding: 1rem 1.1rem;
}

.kpi-box small {
  display: block;
  color: var(--text-muted);
  font-size: 0.78rem;
  font-weight: 600;
}

.kpi-box strong {
  font-size: 1.6rem;
  font-weight: 800;
}

.hub-block h3 {
  margin: 0 0 0.75rem;
  font-size: 1.12rem;
}

.empty-card {
  padding: 1.5rem;
  display: flex;
  align-items: center;
  gap: 0.65rem;
  color: var(--text-secondary);
}

.passes-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
  gap: 0.9rem;
}

.pass-card {
  padding: 1.05rem;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.pass-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.pass-code {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--brand);
}

.pass-card h4 {
  margin: 0.15rem 0;
  font-size: 1.02rem;
}

.pass-meta {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.82rem;
  color: var(--text-secondary);
}

.checked-note {
  margin: 0.25rem 0 0;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--success);
}

.pass-btns {
  display: flex;
  gap: 0.5rem;
  margin-block-start: auto;
  padding-block-start: 0.55rem;
}

.saved-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
  gap: 0.75rem;
}

.saved-row {
  padding: 0.95rem 1rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.saved-row h4 {
  margin: 0.35rem 0 0.15rem;
  font-size: 0.96rem;
}

.saved-row small {
  color: var(--text-secondary);
  font-size: 0.8rem;
}
</style>
