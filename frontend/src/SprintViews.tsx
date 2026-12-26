import { z } from 'zod'

export const columns = { A_FAIRE: 'À faire', EN_COURS: 'En cours', EN_REVUE: 'En revue', TERMINE: 'Terminé' }
const task = z.object({ title: z.string(), points: z.number(), status: z.enum(Object.keys(columns) as [keyof typeof columns]) })
export const card = task.extend({
  id: z.uuid(), priority: z.enum(['HAUTE', 'NORMALE', 'BASSE']), dueDate: z.iso.date().nullish(),
  blocker: z.string(), subtasks: z.array(z.object({ id: z.uuid(), title: z.string(), done: z.boolean() })),
})
export const board = z.object({ frozen: z.boolean(), revision: z.number(), tasks: z.array(card) })
export const report = z.object({ goal: z.string(), velocity: z.number(), done: z.array(task), unfinished: z.array(task) })
