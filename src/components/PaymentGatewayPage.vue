<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  AlertCircle,
  ArrowLeft,
  Building,
  Calendar,
  CheckCircle2,
  CreditCard,
  Lock,
  MapPin,
  Printer,
  QrCode,
  ShieldCheck,
  Smartphone,
  Tag,
  Users,
  Wallet,
} from 'lucide-vue-next'
import { apiRequest, ApiError } from '../services/api'
import { useAuth } from '../composables/useAuth'
import { useToast } from '../composables/useToast'
import { useFormA11y } from '../composables/useFormA11y'
import { formatInr } from '../utils/currency'
import type { CampusEvent } from '../types'

export interface GatewayOrder {
  event: CampusEvent
  teamName?: string
  teamMembers?: string[]
  notes?: string
}

const props = defineProps<{
  order: GatewayOrder | null
}>()

const emit = defineEmits<{
  back: []
  completed: [registrationId: number]
  openTicket: [registrationId: number]
}>()

const formRef = ref<HTMLFormElement | null>(null)
useFormA11y(formRef)

const { currentUser, refreshSession } = useAuth()
const { pushToast } = useToast()

const stripeEnabled = ref(false)
const paymentMethod = ref<'upi' | 'card' | 'netbanking' | 'campus_wallet' | 'stripe'>('upi')

const teamName = ref('')
const teamMembersText = ref('')
const regNotes = ref('')

const promoInput = ref('')
const appliedPromo = ref<{ code: string; discountPercent: number; discountCents: number } | null>(null)
const promoError = ref('')
const checkingPromo = ref(false)

const upiId = ref('')
const cardName = ref('')
const cardNumber = ref('')
const cardExpiry = ref('')
const cardCvc = ref('')
const bankName = ref('State Bank of India')

const stage = ref<'checkout' | 'authorizing' | 'receipt'>('checkout')
const checkoutError = ref('')
const receiptData = ref<{
  transactionRef: string
  ticketCode: string
  registrationId: number
  amountCents: number
  methodLabel: string
} | null>(null)

const subtotalCents = computed(() => props.order?.event.feeCents ?? 0)
const discountCents = computed(() => appliedPromo.value?.discountCents ?? 0)
const finalCents = computed(() => Math.max(0, subtotalCents.value - discountCents.value))

function resetFromOrder() {
  if (!props.order) return
  stage.value = 'checkout'
  checkoutError.value = ''
  receiptData.value = null
  promoInput.value = ''
  appliedPromo.value = null
  promoError.value = ''
  paymentMethod.value = 'upi'

  teamName.value = props.order.teamName || ''
  teamMembersText.value =
    props.order.teamMembers && props.order.teamMembers.length > 0
      ? props.order.teamMembers.join(', ')
      : currentUser.value?.name || ''
  regNotes.value = props.order.notes || ''

  cardName.value = currentUser.value?.name || ''
  cardNumber.value = ''
  cardExpiry.value = ''
  cardCvc.value = ''
  upiId.value = ''
}

watch(
  () => props.order,
  () => resetFromOrder(),
  { immediate: true }
)

onMounted(async () => {
  try {
    const cfg = await apiRequest<{ stripeEnabled: boolean }>('/api/payments/config')
    stripeEnabled.value = cfg.stripeEnabled
  } catch {
    stripeEnabled.value = false
  }
})

function fillTestCard() {
  paymentMethod.value = 'card'
  cardName.value = currentUser.value?.name || 'Rohan Kapoor'
  cardNumber.value = '4242 4242 4242 4242'
  cardExpiry.value = '12/28'
  cardCvc.value = '424'
}

function selectUpiApp(handle: string) {
  paymentMethod.value = 'upi'
  const slug = (currentUser.value?.name || 'student').toLowerCase().replace(/[^a-z0-9]/g, '')
  upiId.value = `${slug || 'student'}@${handle}`
}

async function applyPromo(preset?: string) {
  const code = (preset ?? promoInput.value).trim()
  if (!code || !props.order) return
  promoInput.value = code
  promoError.value = ''
  checkingPromo.value = true
  try {
    const res = await apiRequest<{
      code: string
      discountPercent: number
      discountCents: number
    }>('/api/payments/validate-promo', {
      method: 'POST',
      body: JSON.stringify({ code, eventId: props.order.event.id }),
    })
    appliedPromo.value = {
      code: res.code,
      discountPercent: res.discountPercent,
      discountCents: res.discountCents,
    }
    pushToast('Promo applied', `${res.code} (${res.discountPercent}% off)`, 'success', 2500)
  } catch (err) {
    appliedPromo.value = null
    promoError.value = err instanceof ApiError ? err.message : 'Invalid promo code.'
  } finally {
    checkingPromo.value = false
  }
}

async function handlePaySubmit() {
  if (!props.order) return
  const ev = props.order.event
  checkoutError.value = ''

  const members = ev.isTeamEvent
    ? teamMembersText.value
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : []

  if (ev.isTeamEvent && !teamName.value.trim()) {
    checkoutError.value = 'Please enter your team name before paying.'
    return
  }

  if (
    finalCents.value > 0 &&
    paymentMethod.value !== 'stripe' &&
    paymentMethod.value !== 'campus_wallet' &&
    paymentMethod.value !== 'netbanking'
  ) {
    const form = formRef.value
    if (form && !form.checkValidity()) {
      form.reportValidity()
      return
    }
  }

  stage.value = 'authorizing'
  try {
    const checkout = await apiRequest<{
      mode: 'instant' | 'stripe' | 'campuspay'
      checkoutUrl?: string
      transactionRef?: string
      registration?: { id: number; ticketCode: string }
      payment?: { id: number; transactionRef: string; amountCents: number }
    }>('/api/payments/create-checkout', {
      method: 'POST',
      body: JSON.stringify({
        eventId: ev.id,
        promoCode: appliedPromo.value?.code || '',
        teamName: teamName.value.trim(),
        teamMembers: members,
        notes: regNotes.value.trim(),
        provider: paymentMethod.value === 'stripe' ? 'stripe' : 'campuspay',
        originUrl: window.location.origin,
      }),
    })

    if (checkout.mode === 'instant' && checkout.registration) {
      await refreshSession()
      receiptData.value = {
        transactionRef: checkout.transactionRef || 'PROMO-WAIVER',
        ticketCode: checkout.registration.ticketCode,
        registrationId: checkout.registration.id,
        amountCents: 0,
        methodLabel: 'Promo Waiver (100% Off)',
      }
      stage.value = 'receipt'
      emit('completed', checkout.registration.id)
      return
    }

    if (checkout.mode === 'stripe' && checkout.checkoutUrl) {
      window.location.href = checkout.checkoutUrl
      return
    }

    if (checkout.mode === 'campuspay' && checkout.payment) {
      await new Promise((r) => window.setTimeout(r, 700))
      const done = await apiRequest<{
        paid: boolean
        transactionRef: string
        registration: { id: number; ticketCode: string }
      }>('/api/payments/complete', {
        method: 'POST',
        body: JSON.stringify({
          paymentId: checkout.payment.id,
          paymentMethod: paymentMethod.value,
          cardNumber: cardNumber.value,
          cardExpiry: cardExpiry.value,
          cardCvc: cardCvc.value,
          upiId: upiId.value,
          bankName: bankName.value,
        }),
      })

      await refreshSession()
      const methodNames: Record<string, string> = {
        upi: `UPI (${upiId.value})`,
        card: `Card (•••• ${cardNumber.value.replace(/\D/g, '').slice(-4)})`,
        netbanking: `NetBanking (${bankName.value})`,
        campus_wallet: 'Campus Student Wallet',
      }
      receiptData.value = {
        transactionRef: done.transactionRef,
        ticketCode: done.registration.ticketCode,
        registrationId: done.registration.id,
        amountCents: checkout.payment.amountCents,
        methodLabel: methodNames[paymentMethod.value] || paymentMethod.value,
      }
      stage.value = 'receipt'
      pushToast('Payment Successful', `Receipt ${done.transactionRef} · Pass ready!`, 'success')
      emit('completed', done.registration.id)
    }
  } catch (err) {
    stage.value = 'checkout'
    checkoutError.value = err instanceof ApiError ? err.message : 'Payment processing failed.'
  }
}

function printReceipt() {
  window.print()
}
</script>

<template>
  <div v-if="order" class="hosted-checkout-shell">
    <!-- Authorizing Spinner State -->
    <div v-if="stage === 'authorizing'" class="hosted-center-wrap">
      <div class="auth-state surface-card" role="status">
        <div class="pulse-ring" aria-hidden="true"></div>
        <h1>Authorizing INR Payment...</h1>
        <p>Connecting to CampusPay Gateway for <strong>{{ order.event.title }}</strong>. Do not close or refresh.</p>
      </div>
    </div>

    <!-- Official Payment Receipt & QR Pass Issued -->
    <div v-else-if="stage === 'receipt' && receiptData" class="hosted-center-wrap">
      <div class="receipt-card surface-card">
        <div class="receipt-badge">
          <CheckCircle2 :size="36" aria-hidden="true" />
        </div>
        <h1>Payment Confirmed!</h1>
        <p class="receipt-sub">
          Your entry pass for <strong>{{ order.event.title }}</strong> is confirmed and active.
        </p>

        <dl class="receipt-grid">
          <div>
            <dt>Transaction Reference</dt>
            <dd class="mono">{{ receiptData.transactionRef }}</dd>
          </div>
          <div>
            <dt>Ticket Pass Code</dt>
            <dd class="mono">{{ receiptData.ticketCode }}</dd>
          </div>
          <div>
            <dt>Amount Paid (INR)</dt>
            <dd>{{ formatInr(receiptData.amountCents, true) }}</dd>
          </div>
          <div>
            <dt>Payment Method</dt>
            <dd>{{ receiptData.methodLabel }}</dd>
          </div>
        </dl>

        <div class="receipt-actions">
          <button
            type="button"
            class="btn btn-primary"
            @click="emit('openTicket', receiptData.registrationId)"
          >
            <QrCode :size="17" aria-hidden="true" />
            Open Scannable QR Pass
          </button>
          <button type="button" class="btn btn-secondary" @click="printReceipt">
            <Printer :size="16" aria-hidden="true" />
            Print Receipt
          </button>
          <button type="button" class="btn btn-ghost" @click="emit('back')">
            Return to CampusPulse
          </button>
        </div>
      </div>
    </div>

    <!-- Full-Screen ChatGPT / Stripe-Style Split Hosted Checkout -->
    <div v-else class="split-checkout">
      <!-- Left Column: Merchant Header, INR Price Hero & Order Breakdown -->
      <aside class="left-pane">
        <div class="left-inner">
          <div class="merchant-bar">
            <button type="button" class="back-merchant-btn" @click="emit('back')">
              <ArrowLeft :size="16" aria-hidden="true" />
              <span class="merchant-mark" aria-hidden="true">CP</span>
              <strong>CampusPulse</strong>
            </button>
            <span class="mode-pill">INR ₹ Checkout</span>
          </div>

          <div class="price-hero">
            <p class="pass-kicker">{{ order.event.clubName }} · {{ order.event.category }} Pass</p>
            <div class="big-price">
              <strong>{{ formatInr(finalCents, true) }}</strong>
              <span class="per-pass">per pass</span>
            </div>
            <h1 class="checkout-event-title">{{ order.event.title }}</h1>
            <p class="event-meta-line">
              <Calendar :size="14" aria-hidden="true" />
              {{ new Date(order.event.startAt).toLocaleString() }}
            </p>
            <p class="event-meta-line">
              <MapPin :size="14" aria-hidden="true" />
              {{ order.event.venueName }}
            </p>
          </div>

          <div v-if="order.event.isTeamEvent" class="team-box">
            <h2>
              <Users :size="15" aria-hidden="true" />
              Team Registration Details
            </h2>
            <div class="form-field">
              <label for="gw-team-name">Team Name <span aria-hidden="true">*</span></label>
              <input
                id="gw-team-name"
                v-model="teamName"
                type="text"
                class="form-input"
                placeholder="e.g. Titans Squad"
                required
              />
            </div>
            <div class="form-field" style="margin-block-end: 0">
              <label for="gw-team-members">
                Team Members ({{ order.event.minTeamSize }}–{{ order.event.maxTeamSize }})
              </label>
              <span id="gw-team-hint" class="field-hint">Comma or newline separated names</span>
              <textarea
                id="gw-team-members"
                v-model="teamMembersText"
                class="form-textarea"
                aria-describedby="gw-team-hint"
              ></textarea>
            </div>
          </div>

          <div class="breakdown-card">
            <div class="b-row">
              <span>{{ order.event.title }}</span>
              <strong>{{ formatInr(subtotalCents, true) }}</strong>
            </div>

            <div class="promo-inline">
              <div class="promo-row">
                <div class="promo-input-wrap">
                  <Tag :size="14" aria-hidden="true" />
                  <label for="gw-promo" class="visually-hidden">Promotion code</label>
                  <input
                    id="gw-promo"
                    v-model="promoInput"
                    type="text"
                    class="promo-input mono"
                    placeholder="Add promotion code"
                    autocapitalize="characters"
                  />
                </div>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="checkingPromo || !promoInput.trim()"
                  @click="applyPromo()"
                >
                  {{ checkingPromo ? '...' : 'Apply' }}
                </button>
              </div>
              <div class="promo-hints">
                <button type="button" class="hint-chip mono" @click="applyPromo('EARLYBIRD20')">EARLYBIRD20</button>
                <button type="button" class="hint-chip mono" @click="applyPromo('STUDENT50')">STUDENT50</button>
                <button type="button" class="hint-chip mono" @click="applyPromo('CAMPUSFREE')">CAMPUSFREE</button>
              </div>
              <p v-if="promoError" class="promo-err" role="alert">{{ promoError }}</p>
            </div>

            <div v-if="appliedPromo" class="b-row discount">
              <span>Promo ({{ appliedPromo.code }} · {{ appliedPromo.discountPercent }}% off)</span>
              <strong>-{{ formatInr(discountCents, true) }}</strong>
            </div>
            <div class="b-row">
              <span>Platform &amp; GST</span>
              <span style="color: var(--success); font-weight: 600">₹0.00</span>
            </div>
            <div class="b-row total">
              <span>Total due</span>
              <strong>{{ formatInr(finalCents, true) }}</strong>
            </div>
          </div>
        </div>
      </aside>

      <!-- Right Column: Hosted Payment Form -->
      <main class="right-pane" tabindex="-1">
        <div class="right-inner">
          <div class="account-strip">
            <span class="acct-lbl">Contact information</span>
            <div class="acct-box">
              <strong>{{ currentUser?.name }}</strong>
              <span>{{ currentUser?.email }}</span>
            </div>
          </div>

          <h2 class="pay-heading">Payment method</h2>

          <div v-if="checkoutError" class="checkout-alert" role="alert">
            <AlertCircle :size="17" aria-hidden="true" />
            <span>{{ checkoutError }}</span>
          </div>

          <form ref="formRef" novalidate @submit.prevent="handlePaySubmit">
            <template v-if="finalCents > 0">
              <fieldset class="method-fieldset">
                <legend class="visually-hidden">Choose payment method</legend>
                <div class="method-tabs">
                  <button
                    type="button"
                    class="method-tab"
                    :aria-pressed="paymentMethod === 'upi'"
                    @click="paymentMethod = 'upi'"
                  >
                    <Smartphone :size="17" aria-hidden="true" />
                    <span>UPI</span>
                  </button>
                  <button
                    type="button"
                    class="method-tab"
                    :aria-pressed="paymentMethod === 'card'"
                    @click="paymentMethod = 'card'"
                  >
                    <CreditCard :size="17" aria-hidden="true" />
                    <span>Card</span>
                  </button>
                  <button
                    type="button"
                    class="method-tab"
                    :aria-pressed="paymentMethod === 'netbanking'"
                    @click="paymentMethod = 'netbanking'"
                  >
                    <Building :size="17" aria-hidden="true" />
                    <span>NetBanking</span>
                  </button>
                  <button
                    type="button"
                    class="method-tab"
                    :aria-pressed="paymentMethod === 'campus_wallet'"
                    @click="paymentMethod = 'campus_wallet'"
                  >
                    <Wallet :size="17" aria-hidden="true" />
                    <span>Wallet</span>
                  </button>
                  <button
                    v-if="stripeEnabled"
                    type="button"
                    class="method-tab"
                    :aria-pressed="paymentMethod === 'stripe'"
                    @click="paymentMethod = 'stripe'"
                  >
                    <Lock :size="17" aria-hidden="true" />
                    <span>Stripe</span>
                  </button>
                </div>
              </fieldset>

              <!-- UPI Panel -->
              <div v-if="paymentMethod === 'upi'" class="method-panel">
                <p class="panel-note">Instant pay via Google Pay, PhonePe, Paytm, or BHIM:</p>
                <div class="upi-apps">
                  <button type="button" class="upi-chip" @click="selectUpiApp('okaxis')">Google Pay</button>
                  <button type="button" class="upi-chip" @click="selectUpiApp('ybl')">PhonePe</button>
                  <button type="button" class="upi-chip" @click="selectUpiApp('paytm')">Paytm</button>
                  <button type="button" class="upi-chip" @click="selectUpiApp('upi')">BHIM</button>
                </div>
                <div class="form-field" style="margin-block-end: 0">
                  <label for="gw-upi">UPI ID / VPA <span aria-hidden="true">*</span></label>
                  <span id="gw-upi-hint" class="field-hint">Format: name@okaxis or mobile@ybl</span>
                  <input
                    id="gw-upi"
                    v-model="upiId"
                    type="text"
                    class="form-input"
                    aria-describedby="gw-upi-hint"
                    pattern="[\w.\-]{2,}@[a-zA-Z]{2,}"
                    placeholder="rohan@okaxis"
                    required
                    enterkeyhint="done"
                  />
                </div>
              </div>

              <!-- Card Panel -->
              <div v-else-if="paymentMethod === 'card'" class="method-panel">
                <div class="test-card-bar">
                  <span class="field-hint">RuPay, Visa, Mastercard &amp; Amex</span>
                  <button type="button" class="btn btn-ghost btn-sm" @click="fillTestCard">
                    Fill Test Visa
                  </button>
                </div>

                <div class="form-field">
                  <label for="gw-cc-name">Cardholder name <span aria-hidden="true">*</span></label>
                  <input
                    id="gw-cc-name"
                    v-model="cardName"
                    name="cc-name"
                    type="text"
                    class="form-input"
                    autocomplete="cc-name"
                    maxlength="60"
                    pattern="[\p{L} \-\.]+"
                    required
                    enterkeyhint="next"
                  />
                </div>

                <div class="form-field">
                  <label for="gw-cc-num">Card number <span aria-hidden="true">*</span></label>
                  <span id="gw-cc-num-hint" class="field-hint">13–19 digits (spaces allowed)</span>
                  <input
                    id="gw-cc-num"
                    v-model="cardNumber"
                    name="cc-number"
                    type="text"
                    class="form-input mono"
                    autocomplete="cc-number"
                    inputmode="numeric"
                    maxlength="24"
                    pattern="[\d ]{13,24}"
                    aria-describedby="gw-cc-num-hint"
                    required
                    enterkeyhint="next"
                  />
                </div>

                <div class="two-col">
                  <div class="form-field" style="margin-block-end: 0">
                    <label for="gw-cc-exp">Expiry <span aria-hidden="true">*</span></label>
                    <span id="gw-cc-exp-hint" class="field-hint">Format: MM/YY</span>
                    <input
                      id="gw-cc-exp"
                      v-model="cardExpiry"
                      name="cc-exp"
                      type="text"
                      class="form-input mono"
                      autocomplete="cc-exp"
                      aria-describedby="gw-cc-exp-hint"
                      placeholder="12/28"
                      maxlength="5"
                      pattern="(0[1-9]|1[0-2])\/\d{2}"
                      required
                      enterkeyhint="next"
                    />
                  </div>
                  <div class="form-field" style="margin-block-end: 0">
                    <label for="gw-cc-csc">CVC <span aria-hidden="true">*</span></label>
                    <span id="gw-cc-csc-hint" class="field-hint">3 or 4 digits</span>
                    <input
                      id="gw-cc-csc"
                      v-model="cardCvc"
                      name="cc-csc"
                      type="text"
                      class="form-input mono"
                      autocomplete="cc-csc"
                      inputmode="numeric"
                      aria-describedby="gw-cc-csc-hint"
                      maxlength="4"
                      pattern="[0-9]{3,4}"
                      required
                      enterkeyhint="done"
                    />
                  </div>
                </div>
              </div>

              <!-- NetBanking Panel -->
              <div v-else-if="paymentMethod === 'netbanking'" class="method-panel">
                <div class="form-field" style="margin-block-end: 0">
                  <label for="gw-bank">Select Bank</label>
                  <select id="gw-bank" v-model="bankName" class="form-select">
                    <option>State Bank of India</option>
                    <option>HDFC Bank</option>
                    <option>ICICI Bank</option>
                    <option>Axis Bank</option>
                    <option>Kotak Mahindra Bank</option>
                    <option>Punjab National Bank</option>
                  </select>
                </div>
              </div>

              <!-- Campus Wallet Panel -->
              <div v-else-if="paymentMethod === 'campus_wallet'" class="method-panel">
                <div class="wallet-box">
                  <CheckCircle2 :size="18" aria-hidden="true" />
                  <span>Instant deduction from your verified Campus Student ID Wallet.</span>
                </div>
              </div>

              <!-- Stripe Panel -->
              <div v-else-if="paymentMethod === 'stripe'" class="method-panel">
                <div class="wallet-box">
                  <Lock :size="18" aria-hidden="true" />
                  <span>Redirect to Stripe Hosted Checkout (INR) to complete your payment.</span>
                </div>
              </div>
            </template>

            <button type="submit" class="btn btn-primary pay-submit-btn">
              <Lock :size="16" aria-hidden="true" />
              <span>
                {{ finalCents === 0 ? 'Confirm Free Pass (₹0.00)' : `Pay ${formatInr(finalCents, true)}` }}
              </span>
            </button>

            <p class="secure-footer">
              <ShieldCheck :size="14" aria-hidden="true" />
              <span>Secured by CampusPay · Instant QR Pass &amp; Auto-Refund on cancellation</span>
            </p>
          </form>
        </div>
      </main>
    </div>
  </div>
</template>

<style scoped>
.hosted-checkout-shell {
  min-block-size: 100dvh;
  background: var(--bg-page);
}

.hosted-center-wrap {
  min-block-size: 100dvh;
  display: grid;
  place-items: center;
  padding: 1.5rem;
}

.split-checkout {
  min-block-size: 100dvh;
  display: grid;
  grid-template-columns: 1fr 1fr;
}

.left-pane {
  background: var(--bg-elevated);
  border-inline-end: 1px solid var(--border-color);
  display: flex;
  justify-content: flex-end;
  padding: 2.5rem 2.75rem;
}

.left-inner {
  inline-size: min(460px, 100%);
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.right-pane {
  background: var(--bg-surface);
  display: flex;
  justify-content: flex-start;
  padding: 2.5rem 2.75rem;
}

.right-inner {
  inline-size: min(460px, 100%);
}

.merchant-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.back-merchant-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  padding: 0.35rem 0.65rem 0.35rem 0.35rem;
  border-radius: 999px;
  border: 1px solid var(--border-color);
  background: var(--bg-surface);
  cursor: pointer;
  font-size: 0.9rem;
}

.back-merchant-btn:hover {
  border-color: var(--brand);
}

.merchant-mark {
  inline-size: 26px;
  block-size: 26px;
  border-radius: 50%;
  background: linear-gradient(135deg, #4f46e5, #06b6d4);
  color: #ffffff;
  font-size: 0.72rem;
  font-weight: 800;
  display: grid;
  place-items: center;
}

.mode-pill {
  padding: 0.22rem 0.65rem;
  border-radius: 999px;
  background: var(--warning-soft);
  color: var(--warning);
  font-size: 0.74rem;
  font-weight: 700;
}

.pass-kicker {
  margin: 0;
  font-size: 0.84rem;
  font-weight: 700;
  color: var(--text-secondary);
}

.big-price {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  margin: 0.35rem 0 0.75rem;
}

.big-price strong {
  font-size: 2.4rem;
  font-weight: 800;
  letter-spacing: -0.03em;
}

.per-pass {
  font-size: 0.86rem;
  color: var(--text-muted);
}

.checkout-event-title {
  margin: 0 0 0.55rem;
  font-size: 1.25rem;
  line-height: 1.3;
}

.event-meta-line {
  margin: 0.22rem 0 0;
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.84rem;
  color: var(--text-secondary);
}

.team-box {
  padding: 1rem;
  border-radius: var(--radius-md);
  background: var(--bg-surface);
  border: 1px solid var(--border-color);
}

.team-box h2 {
  margin: 0 0 0.65rem;
  font-size: 0.94rem;
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.breakdown-card {
  padding: 1rem 1.1rem;
  border-radius: var(--radius-md);
  background: var(--bg-surface);
  border: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.b-row {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  font-size: 0.9rem;
}

.b-row.discount {
  color: var(--success);
}

.b-row.total {
  padding-block-start: 0.65rem;
  border-top: 1px solid var(--border-color);
  font-size: 1.12rem;
}

.promo-inline {
  padding-block: 0.5rem;
  border-block: 1px dashed var(--border-color);
}

.promo-row {
  display: flex;
  gap: 0.45rem;
}

.promo-input-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 0.45rem;
  padding-inline: 0.7rem;
  min-block-size: 38px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
}

.promo-input {
  border: 0;
  background: transparent;
  inline-size: 100%;
  outline: none;
  font-size: 0.84rem;
}

.promo-hints {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-block-start: 0.4rem;
}

.hint-chip {
  padding: 0.14rem 0.45rem;
  border-radius: 6px;
  border: 1px solid var(--border-color);
  background: var(--bg-muted);
  font-size: 0.7rem;
  cursor: pointer;
}

.promo-err {
  margin: 0.35rem 0 0;
  color: var(--danger);
  font-size: 0.78rem;
}

.account-strip {
  margin-block-end: 1.25rem;
}

.acct-lbl {
  display: block;
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--text-secondary);
  margin-block-end: 0.4rem;
}

.acct-box {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.4rem;
  padding: 0.75rem 0.9rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-color);
  background: var(--bg-elevated);
  font-size: 0.86rem;
}

.acct-box span {
  color: var(--text-secondary);
}

.pay-heading {
  margin: 0 0 0.75rem;
  font-size: 1.05rem;
}

.checkout-alert {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.7rem 0.9rem;
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 0.86rem;
  font-weight: 600;
  margin-block-end: 1rem;
}

.method-fieldset {
  border: 0;
  padding: 0;
  margin: 0 0 1rem;
}

.method-tabs {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(92px, 1fr));
  gap: 0.45rem;
}

.method-tab {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  min-block-size: 58px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--bg-elevated);
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
}

.method-tab[aria-pressed='true'] {
  background: var(--brand-soft);
  border-color: var(--brand);
  color: var(--brand);
}

.method-panel {
  padding: 1rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-color);
  background: var(--bg-elevated);
  margin-block-end: 1.1rem;
}

.panel-note {
  margin: 0 0 0.6rem;
  font-size: 0.82rem;
  color: var(--text-secondary);
}

.upi-apps {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  margin-block-end: 0.85rem;
}

.upi-chip {
  padding: 0.32rem 0.72rem;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--bg-surface);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}

.upi-chip:hover {
  border-color: var(--brand);
  color: var(--brand);
}

.test-card-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-block-end: 0.5rem;
}

.two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
}

.wallet-box {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  color: var(--brand);
  font-weight: 600;
  font-size: 0.86rem;
}

.pay-submit-btn {
  inline-size: 100%;
  min-block-size: 48px;
  font-size: 1rem;
}

.secure-footer {
  margin: 0.75rem 0 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  font-size: 0.78rem;
  color: var(--text-muted);
}

.auth-state,
.receipt-card {
  inline-size: min(620px, 100%);
  padding: 2.5rem 1.75rem;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
}

.pulse-ring {
  inline-size: 52px;
  block-size: 52px;
  border-radius: 50%;
  border: 4px solid var(--brand-soft);
  border-top-color: var(--brand);
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.receipt-badge {
  inline-size: 64px;
  block-size: 64px;
  border-radius: 50%;
  background: var(--success-soft);
  color: var(--success);
  display: grid;
  place-items: center;
}

.receipt-sub {
  margin: 0;
  color: var(--text-secondary);
}

.receipt-grid {
  margin: 0.75rem 0;
  inline-size: 100%;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.85rem;
  padding: 1rem;
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  border: 1px solid var(--border-color);
  text-align: start;
}

.receipt-grid dt {
  font-size: 0.74rem;
  text-transform: uppercase;
  color: var(--text-muted);
  font-weight: 700;
}

.receipt-grid dd {
  margin: 0.15rem 0 0;
  font-weight: 700;
}

.receipt-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.65rem;
  margin-block-start: 0.5rem;
}

@media (max-width: 900px) {
  .split-checkout {
    grid-template-columns: 1fr;
  }
  .left-pane,
  .right-pane {
    justify-content: center;
    padding: 1.5rem 1.25rem;
    border-inline-end: 0;
  }
  .left-pane {
    border-bottom: 1px solid var(--border-color);
  }
}

@media (max-width: 520px) {
  .two-col,
  .receipt-grid {
    grid-template-columns: 1fr;
  }
}
</style>
