import { ref } from 'vue'

export interface ToastItem {
  id: number
  title: string
  message?: string
  variant: 'success' | 'error' | 'info' | 'warning'
}

const toasts = ref<ToastItem[]>([])
let nextId = 1

export function useToast() {
  function pushToast(
    title: string,
    message?: string,
    variant: ToastItem['variant'] = 'info',
    durationMs = 4500
  ) {
    const id = nextId++
    toasts.value.push({ id, title, message, variant })
    window.setTimeout(() => {
      dismissToast(id)
    }, durationMs)
  }

  function dismissToast(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  return {
    toasts,
    pushToast,
    dismissToast,
  }
}
