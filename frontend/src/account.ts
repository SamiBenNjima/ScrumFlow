import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { request } from './api'

const profile = z.object({
  phone: z.string(), avatar: z.string().nullable(), language: z.enum(['fr', 'en']),
  timezone: z.string(), notifications: z.boolean(), theme: z.enum(['light', 'dark']),
})
const invitation = z.object({
  id: z.uuid(), projectId: z.uuid(), project: z.string(), email: z.string(), invitedBy: z.string(), expiresAt: z.string(),
})
const account = z.object({
  profile, administrator: z.boolean(), fullAccess: z.boolean(), invitations: z.array(invitation),
  sessions: z.array(z.object({ sessionId: z.string(), device: z.string(), lastSeen: z.string() })),
})
export const administration = z.object({
  invitations: z.array(invitation),
  users: z.array(z.object({
    subject: z.string(), username: z.string(), email: z.string(), enabled: z.boolean(),
    fullAccess: z.boolean(), projects: z.array(z.uuid()),
  })),
})
export type AccountData = z.infer<typeof account>

export function useAccount() {
  return useQuery({
    queryKey: ['/account'], queryFn: ({ signal }) => request('/account', account, signal),
    refetchInterval: 45000, staleTime: 20000,
  })
}

export function instant(iso: string) {
  return new Date(iso).toLocaleString(document.documentElement.lang === 'en' ? 'en-GB' : 'fr-FR', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: document.documentElement.dataset.zone,
  })
}
