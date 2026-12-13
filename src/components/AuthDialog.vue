<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { AlertCircle, Eye, EyeOff, KeyRound, ShieldCheck, UserPlus, X } from 'lucide-vue-next'
import { useAuth } from '../composables/useAuth'
import { useToast } from '../composables/useToast'
import { attachDialogLightDismiss, useFormA11y } from '../composables/useFormA11y'
import { ApiError } from '../services/api'

const emit = defineEmits<{
  authenticated: []
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const formRef = ref<HTMLFormElement | null>(null)
const mode = ref<'login' | 'register'>('login')
const showPassword = ref(false)
const submitting = ref(false)
const serverError = ref('')

const email = ref('')
const password = ref('')
const name = ref('')
const role = ref<'student' | 'organizer'>('student')
const department = ref('Computer Science & Engineering')
const yearOfStudy = ref('2nd Year')
const rollNumber = ref('')

const { login, register } = useAuth()
const { pushToast } = useToast()

useFormA11y(formRef)

let cleanupDismiss: (() => void) | null = null
onMounted(() => {
  if (dialogRef.value) {
    cleanupDismiss = attachDialogLightDismiss(dialogRef.value, () => {
      serverError.value = ''
    })
  }
})
onUnmounted(() => cleanupDismiss?.())

function open(initialMode: 'login' | 'register' = 'login') {
  mode.value = initialMode
  serverError.value = ''
  dialogRef.value?.showModal()
}

function close() {
  dialogRef.value?.close()
}

async function handleSubmit() {
  serverError.value = ''
  const form = formRef.value
  if (form && !form.checkValidity()) {
    form.reportValidity()
    const firstInvalid = form.querySelector(':invalid') as HTMLElement | null
    firstInvalid?.focus()
    return
  }

  submitting.value = true
  try {
    if (mode.value === 'login') {
      const user = await login(email.value, password.value)
      pushToast('Signed in', `Welcome back, ${user.name}!`, 'success')
    } else {
      const user = await register({
        name: name.value,
        email: email.value,
        password: password.value,
        role: role.value,
        department: department.value,
        yearOfStudy: yearOfStudy.value,
        rollNumber: rollNumber.value,
      })
      pushToast('Account created', `Welcome to CampusPulse, ${user.name}!`, 'success')
    }
    emit('authenticated')
    close()
  } catch (err) {
    serverError.value = err instanceof ApiError ? err.message : 'Unable to authenticate.'
  } finally {
    submitting.value = false
  }
}

async function demoLogin(demoEmail: string, demoPassword: string) {
  serverError.value = ''
  submitting.value = true
  try {
    const user = await login(demoEmail, demoPassword)
    pushToast('Demo session active', `Signed in as ${user.name} (${user.role}).`, 'success')
    emit('authenticated')
    close()
  } catch (err) {
    serverError.value = err instanceof ApiError ? err.message : 'Demo login failed.'
  } finally {
    submitting.value = false
  }
}

defineExpose({ open, close })
</script>

<template>
  <dialog ref="dialogRef" class="dialog-compact" closedby="any" aria-labelledby="auth-dialog-title">
    <div class="dialog-header">
      <h1 id="auth-dialog-title">
        {{ mode === 'login' ? 'Sign in to CampusPulse' : 'Create Campus Account' }}
      </h1>
      <button type="button" class="icon-btn" aria-label="Close dialog" @click="close">
        <X :size="18" aria-hidden="true" />
      </button>
    </div>

    <div class="dialog-body">
      <div class="auth-tabs" role="tablist" aria-label="Authentication mode">
        <button
          type="button"
          role="tab"
          :aria-selected="mode === 'login'"
          class="auth-tab"
          @click="
            mode = 'login';
            serverError = '';
          "
        >
          <KeyRound :size="15" aria-hidden="true" />
          Sign In
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="mode === 'register'"
          class="auth-tab"
          @click="
            mode = 'register';
            serverError = '';
          "
        >
          <UserPlus :size="15" aria-hidden="true" />
          Create Account
        </button>
      </div>

      <div v-if="serverError" class="server-alert" role="alert">
        <AlertCircle :size="17" aria-hidden="true" />
        <span>{{ serverError }}</span>
      </div>

      <form ref="formRef" novalidate @submit.prevent="handleSubmit">
        <template v-if="mode === 'register'">
          <div class="form-field">
            <label for="auth-name">Full name <span aria-hidden="true">*</span></label>
            <input
              id="auth-name"
              v-model="name"
              name="name"
              type="text"
              class="form-input"
              autocomplete="name"
              required
              minlength="2"
              data-error="auth-name-error"
              autofocus
            />
            <div id="auth-name-error" class="field-error">
              <AlertCircle :size="14" aria-hidden="true" />
              <span>Please enter your full name (at least 2 characters).</span>
            </div>
          </div>

          <div class="two-col">
            <div class="form-field">
              <label for="auth-dept">Department</label>
              <input
                id="auth-dept"
                v-model="department"
                name="department"
                type="text"
                class="form-input"
              />
            </div>
            <div class="form-field">
              <label for="auth-roll">Roll / ID Number</label>
              <input
                id="auth-roll"
                v-model="rollNumber"
                name="rollNumber"
                type="text"
                class="form-input"
                placeholder="e.g. CS24B019"
                autocorrect="off"
                autocapitalize="characters"
              />
            </div>
          </div>

          <div class="two-col">
            <div class="form-field">
              <label for="auth-year">Year of study</label>
              <select id="auth-year" v-model="yearOfStudy" name="yearOfStudy" class="form-select">
                <option>1st Year</option>
                <option>2nd Year</option>
                <option>3rd Year</option>
                <option>4th Year</option>
                <option>Postgraduate</option>
              </select>
            </div>
            <div class="form-field">
              <label for="auth-role">Account type</label>
              <select id="auth-role" v-model="role" name="role" class="form-select">
                <option value="student">Student</option>
                <option value="organizer">Club Organizer</option>
              </select>
            </div>
          </div>
        </template>

        <div class="form-field">
          <label for="auth-email">Campus email <span aria-hidden="true">*</span></label>
          <span id="auth-email-hint" class="field-hint">Format: name@campus.edu</span>
          <input
            id="auth-email"
            v-model="email"
            name="email"
            type="email"
            class="form-input"
            autocomplete="username"
            autocorrect="off"
            autocapitalize="none"
            spellcheck="false"
            required
            aria-describedby="auth-email-hint"
            data-error="auth-email-error"
            :autofocus="mode === 'login'"
          />
          <div id="auth-email-error" class="field-error">
            <AlertCircle :size="14" aria-hidden="true" />
            <span>Enter a valid email address like you@campus.edu.</span>
          </div>
        </div>

        <div class="form-field">
          <div class="label-row">
            <label for="auth-password">Password <span aria-hidden="true">*</span></label>
            <button
              type="button"
              class="pw-toggle"
              :aria-pressed="showPassword"
              :aria-label="showPassword ? 'Hide password' : 'Show password'"
              @click="showPassword = !showPassword"
            >
              <EyeOff v-if="showPassword" :size="15" aria-hidden="true" />
              <Eye v-else :size="15" aria-hidden="true" />
              <span>{{ showPassword ? 'Hide' : 'Show' }}</span>
            </button>
          </div>
          <span id="auth-pw-hint" class="field-hint">Minimum 6 characters.</span>
          <input
            id="auth-password"
            v-model="password"
            name="password"
            :type="showPassword ? 'text' : 'password'"
            class="form-input"
            :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
            minlength="6"
            required
            aria-describedby="auth-pw-hint"
            data-error="auth-pw-error"
          />
          <div id="auth-pw-error" class="field-error">
            <AlertCircle :size="14" aria-hidden="true" />
            <span>Password must be at least 6 characters.</span>
          </div>
        </div>

        <button type="submit" class="btn btn-primary submit-full" :disabled="submitting">
          {{ submitting ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account' }}
        </button>
      </form>

      <div class="demo-box">
        <div class="demo-head">
          <ShieldCheck :size="16" aria-hidden="true" />
          <span>Quick Demo Accounts (1-Click Sign In)</span>
        </div>
        <div class="demo-grid">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="submitting"
            @click="demoLogin('student@campus.edu', 'Student@123')"
          >
            Student Demo
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="submitting"
            @click="demoLogin('organizer@campus.edu', 'Organizer@123')"
          >
            Organizer Demo
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="submitting"
            @click="demoLogin('admin@campus.edu', 'Admin@123')"
          >
            Admin Demo
          </button>
        </div>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.auth-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.4rem;
  padding: 0.3rem;
  border-radius: var(--radius-sm);
  background: var(--bg-muted);
  margin-block-end: 1.1rem;
}

.auth-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-block-size: 38px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-weight: 600;
  font-size: 0.88rem;
  cursor: pointer;
}

.auth-tab[aria-selected='true'] {
  background: var(--bg-surface);
  color: var(--text-primary);
  box-shadow: var(--shadow-sm);
}

.server-alert {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  padding: 0.7rem 0.9rem;
  border-radius: var(--radius-sm);
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 0.86rem;
  font-weight: 600;
  margin-block-end: 1rem;
}

.two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
}

.label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.pw-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  border: 0;
  background: transparent;
  color: var(--brand);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  padding: 0.2rem 0.4rem;
}

.submit-full {
  inline-size: 100%;
  margin-block-start: 0.35rem;
}

.demo-box {
  margin-block-start: 1.25rem;
  padding-block-start: 1rem;
  border-top: 1px dashed var(--border-strong);
}

.demo-head {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--text-secondary);
  margin-block-end: 0.65rem;
}

.demo-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.45rem;
}

@media (max-width: 480px) {
  .two-col,
  .demo-grid {
    grid-template-columns: 1fr;
  }
}
</style>
