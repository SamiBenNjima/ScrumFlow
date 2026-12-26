import { z } from 'zod'

export const timeline = z.object({
  milestones: z.array(z.object({ id: z.uuid(), title: z.string(), dueDate: z.iso.date() })),
  activity: z.array(z.object({ id: z.number(), label: z.string(), author: z.string(), occurredAt: z.string() })),
})
