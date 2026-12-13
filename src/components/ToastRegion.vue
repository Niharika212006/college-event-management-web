<script setup lang="ts">
import { CheckCircle2, AlertTriangle, Info, X, ShieldAlert } from 'lucide-vue-next'
import { useToast } from '../composables/useToast'

const { toasts, dismissToast } = useToast()
</script>

<template>
  <div class="toast-region" aria-live="polite" aria-atomic="false">
    <div
      v-for="toast in toasts"
      :key="toast.id"
      class="toast-item"
      :class="`toast-${toast.variant}`"
      :role="toast.variant === 'error' ? 'alert' : 'status'"
    >
      <span class="toast-icon" aria-hidden="true">
        <CheckCircle2 v-if="toast.variant === 'success'" :size="18" />
        <ShieldAlert v-else-if="toast.variant === 'error'" :size="18" />
        <AlertTriangle v-else-if="toast.variant === 'warning'" :size="18" />
        <Info v-else :size="18" />
      </span>
      <div class="toast-copy">
        <p class="toast-title">{{ toast.title }}</p>
        <p v-if="toast.message" class="toast-msg">{{ toast.message }}</p>
      </div>
      <button
        type="button"
        class="toast-close"
        aria-label="Dismiss notification"
        @click="dismissToast(toast.id)"
      >
        <X :size="16" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.toast-region {
  position: fixed;
  inset-block-end: 1.25rem;
  inset-inline-end: 1.25rem;
  z-index: 900;
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  inline-size: min(380px, calc(100dvw - 2rem));
  pointer-events: none;
}

.toast-item {
  pointer-events: auto;
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 0.85rem 1rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-color);
  background: var(--bg-surface);
  box-shadow: var(--shadow-lg);
}

.toast-icon {
  flex: none;
  margin-block-start: 0.12rem;
}

.toast-success .toast-icon {
  color: var(--success);
}
.toast-error .toast-icon {
  color: var(--danger);
}
.toast-warning .toast-icon {
  color: var(--warning);
}
.toast-info .toast-icon {
  color: var(--brand);
}

.toast-copy {
  flex: 1;
  min-inline-size: 0;
}

.toast-title {
  margin: 0;
  font-weight: 700;
  font-size: 0.9rem;
}

.toast-msg {
  margin: 0.18rem 0 0;
  font-size: 0.82rem;
  color: var(--text-secondary);
}

.toast-close {
  background: transparent;
  border: 0;
  padding: 0.25rem;
  border-radius: 6px;
  cursor: pointer;
  color: var(--text-muted);
}

.toast-close:hover {
  background: var(--bg-muted);
  color: var(--text-primary);
}
</style>
