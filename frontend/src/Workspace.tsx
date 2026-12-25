import { z } from 'zod'
import { auth } from './auth'
import { Field } from './Field'
import { Form, useOperation } from './ProjectOperations'
import { project, projects } from './api'
import routes from '../../contracts/routes.json'

const team = z.object({ id: z.uuid(), name: z.string() })

export function Workspace() {
  const teams = useOperation(routes.teams, z.array(team), team)
  const creation = useOperation(routes.planning, projects, project)
  if (auth.hasRealmRole('SM')) return <details>
    <summary>Créer une équipe</summary>
    <Form operation={teams} button="Créer l’équipe">
      <Field name="name" label="Nom de l’équipe" required maxLength={100} />
    </Form>
    {teams.query.data?.map(item => <p key={item.id}>{item.name}</p>)}
  </details>
  if (!auth.hasRealmRole('PO')) return null
  return <details>
    <summary>Créer un projet</summary>
    {teams.query.isError && <p role="alert">Impossible de charger les équipes.</p>}
    {teams.query.data?.length === 0 && <p>Le Scrum Master doit d’abord créer une équipe.</p>}
    {!!teams.query.data?.length && <Form operation={creation} button="Créer le projet">
      <Field name="name" label="Nom du projet" required maxLength={120} />
      <Field name="description" label="Description du projet" maxLength={2000} />
      <label>Équipe <select name="teamId" required>
        {teams.query.data.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
    </Form>}
  </details>
}
