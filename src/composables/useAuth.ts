import { computed, ref } from 'vue'
import { apiRequest, setStoredToken, getStoredToken } from '../services/api'
import type { NotificationItem, User, UserStats } from '../types'

const currentUser = ref<User | null>(null)
const userStats = ref<UserStats>({
  confirmedCount: 0,
  waitlistedCount: 0,
  bookmarkCount: 0,
  unreadNotifications: 0,
})
const notifications = ref<NotificationItem[]>([])
const authLoading = ref(false)
const authInitialized = ref(false)

export function useAuth() {
  const isAuthenticated = computed(() => Boolean(currentUser.value))
  const isAdmin = computed(() => currentUser.value?.role === 'admin')
  const isOrganizer = computed(
    () => currentUser.value?.role === 'organizer' || currentUser.value?.role === 'admin'
  )

  async function refreshSession() {
    const token = getStoredToken()
    if (!token) {
      currentUser.value = null
      notifications.value = []
      authInitialized.value = true
      return
    }

    try {
      const data = await apiRequest<{ user: User; stats: UserStats }>('/api/auth/me')
      currentUser.value = data.user
      userStats.value = data.stats
      await fetchNotifications()
    } catch {
      setStoredToken(null)
      currentUser.value = null
      notifications.value = []
    } finally {
      authInitialized.value = true
    }
  }

  async function fetchNotifications() {
    if (!currentUser.value) return
    try {
      const data = await apiRequest<{ notifications: NotificationItem[] }>('/api/notifications')
      notifications.value = data.notifications
      userStats.value.unreadNotifications = data.notifications.filter((n) => !n.isRead).length
    } catch {
      // ignore background notification errors
    }
  }

  async function markAllNotificationsRead() {
    if (!currentUser.value) return
    await apiRequest('/api/notifications/read-all', { method: 'POST' })
    notifications.value = notifications.value.map((n) => ({ ...n, isRead: 1 }))
    userStats.value.unreadNotifications = 0
  }

  async function login(email: string, password: string) {
    authLoading.value = true
    try {
      const data = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      setStoredToken(data.token)
      currentUser.value = data.user
      await refreshSession()
      return data.user
    } finally {
      authLoading.value = false
    }
  }

  async function register(payload: {
    name: string
    email: string
    password: string
    role: 'student' | 'organizer'
    department: string
    yearOfStudy: string
    rollNumber: string
  }) {
    authLoading.value = true
    try {
      const data = await apiRequest<{ token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setStoredToken(data.token)
      currentUser.value = data.user
      await refreshSession()
      return data.user
    } finally {
      authLoading.value = false
    }
  }

  function logout() {
    setStoredToken(null)
    currentUser.value = null
    notifications.value = []
    userStats.value = {
      confirmedCount: 0,
      waitlistedCount: 0,
      bookmarkCount: 0,
      unreadNotifications: 0,
    }
  }

  return {
    currentUser,
    userStats,
    notifications,
    authLoading,
    authInitialized,
    isAuthenticated,
    isAdmin,
    isOrganizer,
    refreshSession,
    fetchNotifications,
    markAllNotificationsRead,
    login,
    register,
    logout,
  }
}
