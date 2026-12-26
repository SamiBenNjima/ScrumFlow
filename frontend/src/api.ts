import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { auth } from './auth'

export const project = z.object({
  id: z.uuid(),
  teamId: z.uuid(),
  name: z.string(),
  description: z.string(),
  subtitle: z.string().default(''),
  cover: z.string().nullish(),
  archived: z.boolean().default(false),
  updatedAt: z.string().optional(),
  startDate: z.iso.date().nullish(),
  endDate: z.iso.date().nullish(),
  deadline: z.iso.date().nullish(),
  donePoints: z.number().nullish(),
  totalPoints: z.number().nullish(),
  status: z.enum(['ACTIF', 'INITIALISE', 'TERMINE']),
})
export const projects = z.array(project)

export class PendingResult extends Error {}
export class NotFound extends Error {}

export async function request<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal,
  write?: { method: 'POST' | 'PATCH' | 'DELETE'; data?: object }) {
  await auth.updateToken(30)
  const response = await fetch('/api/v1' + path, {
    headers: { Authorization: 'Bearer ' + auth.token, 'Content-Type': 'application/json' },
    method: write?.method,
    body: write ? JSON.stringify(write.data) : undefined,
    signal,
  })
  if (response.status === 202) throw new PendingResult('Génération en cours.')
  if (response.status === 204) return schema.parse(null)
  if (response.status === 404) throw new NotFound('Ressource introuvable.')
  if (response.status === 409) {
    if (path.startsWith('/teams/')) throw new Error('Conflit dans l’équipe. Vérifiez le compte, les dates ou les affectations.')
    if (path.endsWith('/state')) throw new Error('Clôturez le sprint actif avant de terminer ou d’archiver le projet.')
    if (path.endsWith('/budget/lines')) throw new Error('La répartition dépasse le budget initial ou le budget est clôturé.')
    if (path.includes('/expenses') || path.endsWith('/budget/state')) throw new Error('Budget clôturé, référence déjà utilisée ou dépense modifiée. Actualisez les données.')
    if (path.endsWith('/budget')) throw new Error('Un budget existe déjà.')
    if (path.endsWith('/publish')) throw new Error('Vérifiez la validation de la version et la disponibilité du jalon.')
    if (path.endsWith('/reject')) throw new Error('Ce livrable a déjà été traité.')
    if (path.endsWith('/deliverables')) throw new Error('Cette version existe déjà ou le rejet a déjà une nouvelle soumission.')
    if (path.startsWith('/rooms')) throw new Error('Ce nom est déjà utilisé ou la ressource a des réservations.')
    if (path.includes('/reservations/')) throw new Error('Cette ressource est indisponible sur le créneau demandé.')
    if (path.endsWith('/reservations')) throw new Error('Cette ressource est déjà réservée sur ce créneau.')
    if (path.startsWith('/tasks/')) throw new Error('Le tableau est figé ou la tâche a changé.')
    if (path.includes('/close?revision=')) throw new Error('Le tableau a changé. Vérifiez le nouveau récapitulatif avant de confirmer.')
    if (path.includes('/stakeholders') && write?.method === 'DELETE') throw new Error('Le projet est archivé.')
    if (path.includes('/stakeholders')) throw new Error('Cette adresse e-mail existe déjà pour ce projet.')
    if (path.includes('/risks/')) throw new Error('Le risque a changé, est clôturé ou contient des actions à terminer.')
    const error = await response.json()
    if (error.code === 'BACKLOG_CAPACITY_EXCEEDED') {
      throw new Error(`Capacité du backlog dépassée. ${error.points} points pour une limite de ${error.capacity}.`)
    }
    if (path.includes('/stories/')) throw new Error('Cette story est archivée, livrée ou engagée dans le sprint.')
    if (error.code === 'CAPACITY_EXCEEDED') {
      throw new Error(`Sprint refusé. ${error.points} points sélectionnés pour une capacité de ${error.capacity}.`)
    }
    if (path.includes('/sprints/')) throw new Error('Modification refusée. Vérifiez le sprint et les tâches déjà commencées.')
    throw new Error('Un sprint est déjà actif ou le projet est indisponible.')
  }
  if (response.status === 403) throw new Error('Accès refusé.')
  if (response.status === 400) throw new Error('Vérifiez les valeurs saisies.')
  if (!response.ok) throw new Error('Erreur API ' + response.status)
  return schema.parse(await response.json())
}

export function getProjects(signal: AbortSignal) {
  return request(routes.planning, projects, signal)
}
