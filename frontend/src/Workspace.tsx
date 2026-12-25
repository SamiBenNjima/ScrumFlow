import { z } from 'zod'
import { auth } from './auth'
import { Field } from './Field'
import { Form, useOperation } from './ProjectOperations'
import routes from '../../contracts/routes.json'

export const team = z.object({ id: z.uuid(), name: z.string(), members: z.string().nullish() })

export const member = z.object({
  name: z.string(), userId: z.uuid(), role: z.string(), availabilityPercent: z.number(),
  subject: z.string().nullish(), account: z.string().nullish(),
})
export const roster = z.object({
  name: z.string(), members: z.array(member),
  absences: z.array(z.object({ id: z.uuid(), userId: z.uuid(), starts: z.iso.date(), ends: z.iso.date() })),
  assignments: z.array(z.object({ taskId: z.uuid(), userId: z.uuid() })),
})

export function Workspace() {
  const teams = useOperation(routes.teams, z.array(team), team)
  if (auth.hasRealmRole('SM')) return <details>
    <summary>Créer une équipe</summary>
    <Form operation={teams} button="Créer l’équipe">
      <Field name="name" label="Nom de l’équipe" required maxLength={100} />
    </Form>
    {teams.query.data?.map(item => <p key={item.id}>{item.name}</p>)}
  </details>
  return null
}
