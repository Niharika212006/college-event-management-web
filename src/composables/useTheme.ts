import { computed, onMounted, onUnmounted, ref } from 'vue'

export type ThemeChoice = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'color-scheme'

function readStoredChoice(): ThemeChoice {
  try {
    const val = localStorage.getItem(STORAGE_KEY)
    if (val === 'light' || val === 'dark') return val
  } catch {
    // ignore
  }
  return 'system'
}

const themeChoice = ref<ThemeChoice>(readStoredChoice())
const systemPrefersDark = ref(
  typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
)

function applyMetaContent(choice: ThemeChoice) {
  const meta = document.querySelector('meta[name="color-scheme"]')
  if (meta) {
    meta.setAttribute('content', choice === 'system' ? 'light dark' : choice)
  }
}

export function useTheme() {
  const resolvedScheme = computed<'light' | 'dark'>(() => {
    if (themeChoice.value === 'system') {
      return systemPrefersDark.value ? 'dark' : 'light'
    }
    return themeChoice.value
  })

  function setTheme(next: ThemeChoice) {
    themeChoice.value = next
    try {
      if (next === 'system') localStorage.removeItem(STORAGE_KEY)
      else localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // ignore
    }
    applyMetaContent(next)
  }

  let mq: MediaQueryList | null = null
  const onMqChange = (e: MediaQueryListEvent) => {
    systemPrefersDark.value = e.matches
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      themeChoice.value = readStoredChoice()
      applyMetaContent(themeChoice.value)
    }
  }

  onMounted(() => {
    applyMetaContent(themeChoice.value)
    mq = window.matchMedia('(prefers-color-scheme: dark)')
    systemPrefersDark.value = mq.matches
    mq.addEventListener('change', onMqChange)
    window.addEventListener('storage', onStorage)
  })

  onUnmounted(() => {
    mq?.removeEventListener('change', onMqChange)
    window.removeEventListener('storage', onStorage)
  })

  return {
    themeChoice,
    resolvedScheme,
    setTheme,
  }
}
