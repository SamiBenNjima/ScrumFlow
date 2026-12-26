import type { z } from 'zod'
import type { roster } from './Workspace'

type Team = z.infer<typeof roster>

export function workingDays(start: string, end: string) {
  const dates: string[] = []
  const date = new Date(start)
  while (dates.length < 3660 && date.toISOString().slice(0, 10) <= end) {
    if (date.getUTCDay() % 6 !== 0) dates.push(date.toISOString().slice(0, 10))
    date.setUTCDate(date.getUTCDate() + 1)
  }
  return dates
}

export function availableDays(team: Team, userId: string, dates: string[]) {
  const periods = team.absences.filter(a => a.userId === userId)
  const available = dates.filter(d => !periods.some(a => a.starts <= d && d <= a.ends))
  const percent = team.members.find(m => m.userId === userId)?.availabilityPercent ?? 0
  return available.length * percent / 100
}
