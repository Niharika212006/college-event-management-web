<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { AlertCircle, CheckCircle2, X } from 'lucide-vue-next'
import { apiRequest, ApiError } from '../services/api'
import { useToast } from '../composables/useToast'
import { attachDialogLightDismiss, useFormA11y } from '../composables/useFormA11y'
import type { CampusEvent, Club, Venue } from '../types'

const emit = defineEmits<{
  saved: []
}>()

const dialogRef = ref<HTMLDialogElement | null>(null)
const formRef = ref<HTMLFormElement | null>(null)
const editingId = ref<number | null>(null)
const clubs = ref<Club[]>([])
const venues = ref<Venue[]>([])

const title = ref('')
const summary = ref('')
const description = ref('')
const category = ref('Workshop')
const clubId = ref<number | ''>('')
const venueId = ref<number | ''>('')
const startLocal = ref('')
const endLocal = ref('')
const capacity = ref(80)
const feeDollars = ref(0)
const isTeamEvent = ref(false)
const minTeamSize = ref(2)
const maxTeamSize = ref(4)
const bannerTheme = ref('indigo')
const tagsInput = ref('')
const certificateEnabled = ref(true)

const clashState = ref<{ checking: boolean; available: boolean | null; message: string }>({
  checking: false,
  available: null,
  message: '',
})
const saving = ref(false)
const formError = ref('')

const { pushToast } = useToast()
useFormA11y(formRef)

let cleanupDismiss: (() => void) | null = null
onMounted(() => {
  if (dialogRef.value) {
    cleanupDismiss = attachDialogLightDismiss(dialogRef.value, () => {
      formError.value = ''
    })
  }
})
onUnmounted(() => cleanupDismiss?.())

function toLocalInput(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

async function loadOptions() {
  const [cRes, vRes] = await Promise.all([
    apiRequest<{ clubs: Club[] }>('/api/clubs'),
    apiRequest<{ venues: Venue[] }>('/api/venues'),
  ])
  clubs.value = cRes.clubs
  venues.value = vRes.venues
}

async function open(existing?: CampusEvent) {
  formError.value = ''
  clashState.value = { checking: false, available: null, message: '' }
  await loadOptions()

  if (existing) {
    editingId.value = existing.id
    title.value = existing.title
    summary.value = existing.summary
    description.value = existing.description
    category.value = existing.category
    clubId.value = existing.clubId ?? ''
    venueId.value = existing.venueId ?? ''
    startLocal.value = toLocalInput(existing.startAt)
    endLocal.value = toLocalInput(existing.endAt)
    capacity.value = existing.capacity
    feeDollars.value = existing.feeCents / 100
    isTeamEvent.value = existing.isTeamEvent
    minTeamSize.value = existing.minTeamSize
    maxTeamSize.value = existing.maxTeamSize
    bannerTheme.value = existing.bannerTheme || 'indigo'
    tagsInput.value = existing.tags.join(', ')
    certificateEnabled.value = existing.certificateEnabled
  } else {
    editingId.value = null
    title.value = ''
    summary.value = ''
    description.value = ''
    category.value = 'Workshop'
    clubId.value = clubs.value[0]?.id ?? ''
    venueId.value = venues.value[0]?.id ?? ''
    const start = new Date(Date.now() + 3 * 86400_000)
    start.setHours(14, 0, 0, 0)
    const end = new Date(start.getTime() + 2 * 3600_000)
    startLocal.value = toLocalInput(start.toISOString())
    endLocal.value = toLocalInput(end.toISOString())
    capacity.value = 60
    feeDollars.value = 0
    isTeamEvent.value = false
    minTeamSize.value = 2
    maxTeamSize.value = 4
    bannerTheme.value = 'indigo'
    tagsInput.value = 'Campus, Hands-on'
    certificateEnabled.value = true
  }

  dialogRef.value?.showModal()
  void checkVenueClash()
}

let clashTimer: number | undefined
watch([venueId, startLocal, endLocal], () => {
  window.clearTimeout(clashTimer)
  clashTimer = window.setTimeout(() => {
    void checkVenueClash()
  }, 260)
})

async function checkVenueClash() {
  if (!venueId.value || !startLocal.value || !endLocal.value) {
    clashState.value = { checking: false, available: null, message: '' }
    return
  }
  const s = new Date(startLocal.value)
  const e = new Date(endLocal.value)
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e <= s) return

  clashState.value.checking = true
  try {
    const params = new URLSearchParams({
      venueId: String(venueId.value),
      startAt: s.toISOString(),
      endAt: e.toISOString(),
    })
    if (editingId.value) params.set('excludeEventId', String(editingId.value))
    const res = await apiRequest<{ available: boolean; clash: { title: string } | null }>(
      `/api/venues/check-clash?${params.toString()}`
    )
    clashState.value = {
      checking: false,
      available: res.available,
      message: res.available
        ? 'Venue is available for this time slot.'
        : `Conflict: "${res.clash?.title}" is already booked at this venue.`,
    }
  } catch {
    clashState.value = { checking: false, available: null, message: '' }
  }
}

async function handleSubmit() {
  formError.value = ''
  const form = formRef.value
  if (form && !form.checkValidity()) {
    form.reportValidity()
    return
  }

  const payload = {
    title: title.value.trim(),
    summary: summary.value.trim(),
    description: description.value.trim() || summary.value.trim(),
    category: category.value,
    clubId: clubId.value || null,
    venueId: venueId.value || null,
    startAt: new Date(startLocal.value).toISOString(),
    endAt: new Date(endLocal.value).toISOString(),
    capacity: Number(capacity.value),
    feeCents: Math.round(Number(feeDollars.value || 0) * 100),
    isTeamEvent: isTeamEvent.value,
    minTeamSize: Number(minTeamSize.value),
    maxTeamSize: Number(maxTeamSize.value),
    bannerTheme: bannerTheme.value,
    tags: tagsInput.value
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
    certificateEnabled: certificateEnabled.value,
  }

  saving.value = true
  try {
    if (editingId.value) {
      await apiRequest(`/api/events/${editingId.value}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
      pushToast('Event updated', 'Your changes are live.', 'success')
    } else {
      const res = await apiRequest<{ status: string; message: string }>('/api/events', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      pushToast(
        res.status === 'approved' ? 'Event Published!' : 'Submitted for Approval',
        res.message,
        res.status === 'approved' ? 'success' : 'info'
      )
    }
    emit('saved')
    dialogRef.value?.close()
  } catch (err) {
    formError.value = err instanceof ApiError ? err.message : 'Unable to save event.'
  } finally {
    saving.value = false
  }
}

function close() {
  dialogRef.value?.close()
}

defineExpose({ open, close })
</script>

<template>
  <dialog ref="dialogRef" class="dialog-wide" closedby="any" aria-labelledby="editor-dialog-title">
    <div class="dialog-header">
      <h1 id="editor-dialog-title">{{ editingId ? 'Edit Campus Event' : 'Host a New Campus Event' }}</h1>
      <button type="button" class="icon-btn" aria-label="Close editor" @click="close">
        <X :size="18" aria-hidden="true" />
      </button>
    </div>

    <div class="dialog-body">
      <div v-if="formError" class="clash-banner error" role="alert">
        <AlertCircle :size="17" aria-hidden="true" />
        <span>{{ formError }}</span>
      </div>

      <form ref="formRef" novalidate @submit.prevent="handleSubmit">
        <div class="form-field">
          <label for="ev-title">Event Title <span aria-hidden="true">*</span></label>
          <input
            id="ev-title"
            v-model="title"
            type="text"
            class="form-input"
            required
            minlength="4"
            autofocus
          />
        </div>

        <div class="form-field">
          <label for="ev-summary">Short Summary <span aria-hidden="true">*</span></label>
          <input
            id="ev-summary"
            v-model="summary"
            type="text"
            class="form-input"
            required
            minlength="10"
          />
        </div>

        <div class="form-field">
          <label for="ev-desc">Full Description</label>
          <textarea id="ev-desc" v-model="description" class="form-textarea"></textarea>
        </div>

        <div class="grid-3">
          <div class="form-field">
            <label for="ev-cat">Category</label>
            <select id="ev-cat" v-model="category" class="form-select">
              <option>Hackathon</option>
              <option>Workshop</option>
              <option>Tech Talk</option>
              <option>Cultural</option>
              <option>Seminar</option>
              <option>Sports</option>
            </select>
          </div>
          <div class="form-field">
            <label for="ev-club">Organizing Club</label>
            <select id="ev-club" v-model="clubId" class="form-select">
              <option v-for="c in clubs" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
          </div>
          <div class="form-field">
            <label for="ev-theme">Banner Theme</label>
            <select id="ev-theme" v-model="bannerTheme" class="form-select">
              <option value="indigo">Indigo Pulse</option>
              <option value="cyan">Cyan Wave</option>
              <option value="rose">Aurora Rose</option>
              <option value="amber">Solar Amber</option>
              <option value="emerald">Emerald Arena</option>
              <option value="violet">Creative Violet</option>
            </select>
          </div>
        </div>

        <div class="grid-3">
          <div class="form-field">
            <label for="ev-venue">Venue</label>
            <select id="ev-venue" v-model="venueId" class="form-select">
              <option v-for="v in venues" :key="v.id" :value="v.id">
                {{ v.name }} (Cap {{ v.capacity }})
              </option>
            </select>
          </div>
          <div class="form-field">
            <label for="ev-start">Starts At <span aria-hidden="true">*</span></label>
            <input id="ev-start" v-model="startLocal" type="datetime-local" class="form-input" required />
          </div>
          <div class="form-field">
            <label for="ev-end">Ends At <span aria-hidden="true">*</span></label>
            <input id="ev-end" v-model="endLocal" type="datetime-local" class="form-input" required />
          </div>
        </div>

        <div
          v-if="clashState.available !== null"
          class="clash-banner"
          :class="clashState.available ? 'ok' : 'error'"
          role="status"
        >
          <CheckCircle2 v-if="clashState.available" :size="16" aria-hidden="true" />
          <AlertCircle v-else :size="16" aria-hidden="true" />
          <span>{{ clashState.message }}</span>
        </div>

        <div class="grid-3">
          <div class="form-field">
            <label for="ev-cap">Seat Capacity <span aria-hidden="true">*</span></label>
            <input id="ev-cap" v-model.number="capacity" type="number" min="1" max="5000" class="form-input" required />
          </div>
          <div class="form-field">
            <label for="ev-fee">Ticket Fee (INR ₹)</label>
            <input id="ev-fee" v-model.number="feeDollars" type="number" min="0" step="1" class="form-input" />
          </div>
          <div class="form-field">
            <label for="ev-tags">Tags (comma separated)</label>
            <input id="ev-tags" v-model="tagsInput" type="text" class="form-input" />
          </div>
        </div>

        <div class="checks-row">
          <label class="check-label">
            <input v-model="isTeamEvent" type="checkbox" />
            <span>Team-based registration</span>
          </label>
          <label class="check-label">
            <input v-model="certificateEnabled" type="checkbox" />
            <span>Issue verified certificate after check-in</span>
          </label>
        </div>

        <div v-if="isTeamEvent" class="grid-2">
          <div class="form-field">
            <label for="ev-min">Min Team Size</label>
            <input id="ev-min" v-model.number="minTeamSize" type="number" min="1" max="10" class="form-input" />
          </div>
          <div class="form-field">
            <label for="ev-max">Max Team Size</label>
            <input id="ev-max" v-model.number="maxTeamSize" type="number" min="1" max="12" class="form-input" />
          </div>
        </div>

        <div class="editor-actions">
          <button type="button" class="btn btn-secondary" @click="close">Cancel</button>
          <button
            type="submit"
            class="btn btn-primary"
            :disabled="saving || clashState.available === false"
          >
            {{ saving ? 'Saving...' : editingId ? 'Save Changes' : 'Submit Event' }}
          </button>
        </div>
      </form>
    </div>
  </dialog>
</template>

<style scoped>
.grid-3 {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.75rem;
}

.grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
}

.clash-banner {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.68rem 0.9rem;
  border-radius: var(--radius-sm);
  font-size: 0.85rem;
  font-weight: 600;
  margin-block-end: 1rem;
}

.clash-banner.ok {
  background: var(--success-soft);
  color: var(--success);
}

.clash-banner.error {
  background: var(--danger-soft);
  color: var(--danger);
}

.checks-row {
  display: flex;
  flex-wrap: wrap;
  gap: 1.25rem;
  margin-block-end: 1rem;
}

.check-label {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
}

.editor-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.65rem;
  padding-block-start: 0.5rem;
}

@media (max-width: 720px) {
  .grid-3,
  .grid-2 {
    grid-template-columns: 1fr;
  }
}
</style>
