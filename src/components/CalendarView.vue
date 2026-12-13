<script setup lang="ts">
import { computed, ref } from 'vue'
import { CalendarDays, ChevronLeft, ChevronRight, Download, MapPin } from 'lucide-vue-next'
import type { CampusEvent } from '../types'
import { downloadEventIcs } from '../utils/ics'

const props = defineProps<{
  events: CampusEvent[]
}>()

const emit = defineEmits<{
  openDetail: [event: CampusEvent]
}>()

const cursor = ref(new Date())
const selectedDayKey = ref<string | null>(null)

const monthLabel = computed(() =>
  new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(cursor.value)
)

function toDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const eventsByDay = computed(() => {
  const map = new Map<string, CampusEvent[]>()
  for (const ev of props.events) {
    if (ev.status !== 'approved') continue
    const key = toDayKey(new Date(ev.startAt))
    const list = map.get(key) || []
    list.push(ev)
    map.set(key, list)
  }
  return map
})

const calendarCells = computed(() => {
  const year = cursor.value.getFullYear()
  const month = cursor.value.getMonth()
  const firstDay = new Date(year, month, 1)
  const startOffset = firstDay.getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const todayKey = toDayKey(new Date())

  const cells: Array<{
    date: Date
    key: string
    inMonth: boolean
    isToday: boolean
    events: CampusEvent[]
  }> = []

  const total = Math.ceil((startOffset + daysInMonth) / 7) * 7
  for (let i = 0; i < total; i++) {
    const d = new Date(year, month, 1 - startOffset + i)
    const key = toDayKey(d)
    cells.push({
      date: d,
      key,
      inMonth: d.getMonth() === month,
      isToday: key === todayKey,
      events: eventsByDay.value.get(key) || [],
    })
  }
  return cells
})

const selectedDayEvents = computed(() => {
  if (selectedDayKey.value) {
    return eventsByDay.value.get(selectedDayKey.value) || []
  }
  const y = cursor.value.getFullYear()
  const m = cursor.value.getMonth()
  return props.events.filter((ev) => {
    const d = new Date(ev.startAt)
    return ev.status === 'approved' && d.getFullYear() === y && d.getMonth() === m
  })
})

function shiftMonth(delta: number) {
  cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() + delta, 1)
  selectedDayKey.value = null
}

function goToday() {
  const now = new Date()
  cursor.value = new Date(now.getFullYear(), now.getMonth(), 1)
  selectedDayKey.value = toDayKey(now)
}
</script>

<template>
  <section class="calendar-section">
    <div class="cal-header surface-card">
      <div class="cal-title">
        <CalendarDays :size="22" aria-hidden="true" />
        <div>
          <h2>{{ monthLabel }}</h2>
          <p class="cal-sub">Click any date to inspect scheduled campus events or export to your calendar.</p>
        </div>
      </div>

      <div class="cal-controls">
        <button type="button" class="btn btn-secondary btn-sm" @click="goToday">Today</button>
        <button type="button" class="icon-btn" aria-label="Previous month" @click="shiftMonth(-1)">
          <ChevronLeft :size="18" aria-hidden="true" />
        </button>
        <button type="button" class="icon-btn" aria-label="Next month" @click="shiftMonth(1)">
          <ChevronRight :size="18" aria-hidden="true" />
        </button>
      </div>
    </div>

    <div class="cal-layout">
      <div class="cal-grid-wrap surface-card">
        <div class="weekdays-row" aria-hidden="true">
          <span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span>
        </div>
        <div class="days-grid">
          <button
            v-for="cell in calendarCells"
            :key="cell.key"
            type="button"
            class="day-cell"
            :class="{
              muted: !cell.inMonth,
              today: cell.isToday,
              selected: selectedDayKey === cell.key,
              hasEvents: cell.events.length > 0,
            }"
            :aria-label="`${cell.date.toDateString()}, ${cell.events.length} events`"
            @click="selectedDayKey = selectedDayKey === cell.key ? null : cell.key"
          >
            <span class="day-num">{{ cell.date.getDate() }}</span>
            <div class="day-pills">
              <span
                v-for="ev in cell.events.slice(0, 2)"
                :key="ev.id"
                class="mini-ev"
                :style="{ borderInlineStartColor: ev.clubAccent }"
              >
                {{ ev.title }}
              </span>
              <span v-if="cell.events.length > 2" class="more-count">
                +{{ cell.events.length - 2 }} more
              </span>
            </div>
          </button>
        </div>
      </div>

      <aside class="agenda-panel surface-card">
        <h3>
          {{
            selectedDayKey
              ? `Events on ${new Date(selectedDayKey + 'T12:00:00').toLocaleDateString()}`
              : `All ${monthLabel} Events`
          }}
        </h3>
        <div v-if="selectedDayEvents.length === 0" class="empty-agenda">
          No approved events scheduled for this selection.
        </div>
        <ul v-else class="agenda-cards">
          <li v-for="ev in selectedDayEvents" :key="ev.id" class="agenda-row">
            <div class="agenda-row-head">
              <span class="badge badge-brand">{{ ev.category }}</span>
              <small>{{ new Date(ev.startAt).toLocaleDateString() }}</small>
            </div>
            <button type="button" class="agenda-ev-title" @click="emit('openDetail', ev)">
              {{ ev.title }}
            </button>
            <p class="agenda-venue">
              <MapPin :size="13" aria-hidden="true" />
              {{ ev.venueName }}
            </p>
            <div class="agenda-foot">
              <button type="button" class="btn btn-secondary btn-sm" @click="emit('openDetail', ev)">
                Open Details
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                @click="
                  downloadEventIcs({
                    id: ev.id,
                    title: ev.title,
                    description: ev.summary,
                    location: ev.venueName,
                    startAt: ev.startAt,
                    endAt: ev.endAt,
                  })
                "
              >
                <Download :size="14" aria-hidden="true" />
                .ICS
              </button>
            </div>
          </li>
        </ul>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.calendar-section {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.cal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 1rem;
  padding: 1rem 1.2rem;
}

.cal-title {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.cal-title h2 {
  margin: 0;
  font-size: 1.2rem;
}

.cal-sub {
  margin: 0.1rem 0 0;
  font-size: 0.84rem;
  color: var(--text-secondary);
}

.cal-controls {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.cal-layout {
  display: grid;
  grid-template-columns: 1.7fr 1fr;
  gap: 1rem;
  align-items: start;
}

.cal-grid-wrap {
  padding: 0.85rem;
}

.weekdays-row {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  text-align: center;
  font-size: 0.76rem;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--text-muted);
  padding-block-end: 0.5rem;
}

.days-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 0.35rem;
}

.day-cell {
  min-block-size: 88px;
  padding: 0.4rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-color);
  background: var(--bg-surface);
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 0.25rem;
  text-align: start;
  cursor: pointer;
}

.day-cell.muted {
  opacity: 0.42;
}

.day-cell.today {
  border-color: var(--brand);
  background: var(--brand-soft);
}

.day-cell.selected {
  outline: 2px solid var(--brand);
}

.day-num {
  font-size: 0.78rem;
  font-weight: 700;
}

.day-pills {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.mini-ev {
  font-size: 0.68rem;
  font-weight: 600;
  padding: 0.14rem 0.3rem;
  border-radius: 4px;
  background: var(--bg-muted);
  border-inline-start: 3px solid var(--brand);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.more-count {
  font-size: 0.67rem;
  color: var(--brand);
  font-weight: 700;
}

.agenda-panel {
  padding: 1rem;
}

.agenda-panel h3 {
  margin: 0 0 0.85rem;
  font-size: 1rem;
}

.empty-agenda {
  color: var(--text-muted);
  font-size: 0.88rem;
  padding: 1rem 0;
}

.agenda-cards {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.agenda-row {
  padding: 0.85rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-color);
  background: var(--bg-elevated);
}

.agenda-row-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-block-end: 0.4rem;
}

.agenda-ev-title {
  padding: 0;
  border: 0;
  background: transparent;
  text-align: start;
  font-weight: 700;
  font-size: 0.94rem;
  cursor: pointer;
}

.agenda-ev-title:hover {
  color: var(--brand);
}

.agenda-venue {
  margin: 0.3rem 0 0.6rem;
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.8rem;
  color: var(--text-secondary);
}

.agenda-foot {
  display: flex;
  gap: 0.5rem;
}

@media (max-width: 920px) {
  .cal-layout {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 600px) {
  .day-cell {
    min-block-size: 56px;
  }
  .mini-ev {
    display: none;
  }
  .day-cell.has-events .day-num::after,
  .day-cell.hasEvents .day-num::after {
    content: ' •';
    color: var(--brand);
  }
}
</style>
