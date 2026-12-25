import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { request } from './api'
import { auth } from './auth'
import { Field } from './Field'
import { useBacklog } from './Backlog'
import { Form, useOperation } from './ProjectOperations'
import { Distribution } from './Analytics'

type Props = { projectId: string }
const delivery = z.object({
  id: z.uuid(), sprintId: z.uuid(), version: z.string(), description: z.string(),
  status: z.enum(['EN_ATTENTE', 'VALIDE', 'REJETE']), submittedBy: z.string(), approvedBy: z.string().nullable(),
  rejectionReason: z.string().nullable(),
})
export const deliveries = z.array(delivery)

export function Deliverables({ projectId }: Props) {
  const path = routes.deliverables.replace('{id}', projectId)
  const operation = useOperation(path, deliveries, delivery)
  const backlog = useBacklog(projectId)
  const cache = useQueryClient()
  const approve = useMutation({
    mutationFn: (id: string) => request('/deliverables/' + id + '/approve', delivery, undefined, { method: 'POST' }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  const sprints = backlog.data?.closedSprints ?? []
  if (operation.query.isPending) return <p>Chargement…</p>
  if (operation.query.isError) return <p role="alert">Impossible de charger les livrables.</p>
  return <>
    {operation.query.data.length > 0 && <Distribution title="Suivi des versions" entries={[
      { label: 'Validées', value: operation.query.data.filter(d => d.status === 'VALIDE').length },
      { label: 'En attente', value: operation.query.data.filter(d => d.status === 'EN_ATTENTE').length },
      { label: 'Rejetées', value: operation.query.data.filter(d => d.status === 'REJETE').length },
    ]} />}
    {auth.hasRealmRole('DEV') && <article>
      <h2>Soumettre un livrable</h2>
      {backlog.isError && <p role="alert">Impossible de charger les sprints.</p>}
      {backlog.isPending && <p>Chargement des sprints…</p>}
      {backlog.isSuccess && !sprints.length && <p>Clôturez un sprint pour soumettre une version.</p>}
      {sprints.length > 0 && <Form operation={operation} button="Soumettre">
        <label>Sprint <select name="sprintId" required>
          {sprints.map(s => <option key={s.id} value={s.id}>{s.goal} · {s.endDate}</option>)}
        </select></label>
        <Field label="Version" name="version" maxLength={40} required />
        <Field label="Description" name="description" maxLength={1000} required />
      </Form>}
    </article>}
    {approve.isError && <p role="alert">{approve.error.message}</p>}
    {!operation.query.data.length && <p>Aucun livrable soumis.</p>}
    {operation.query.data.map(item => <article key={item.id}>
      <span className="status">{item.status === 'VALIDE' ? 'Validé' : item.status === 'REJETE' ? 'Rejeté' : 'En attente de validation'}</span>
      <h2>Version {item.version}</h2>
      <p>{item.description}</p>
      <p>{sprints.find(s => s.id === item.sprintId)?.goal}</p>
      <p>Soumis par {item.submittedBy}{item.approvedBy && (item.status === 'REJETE' ? ' · Rejeté par ' : ' · Validé par ') + item.approvedBy}</p>
      {item.rejectionReason && <p>Motif · {item.rejectionReason}</p>}
      {item.status === 'EN_ATTENTE' && auth.hasRealmRole('PO') && <Reject path={path} id={item.id} />}
      {item.status === 'EN_ATTENTE' && auth.hasRealmRole('PO') &&
        <button disabled={approve.isPending} onClick={() => approve.mutate(item.id)}>Valider la version {item.version}</button>}
    </article>)}
  </>
}

function Reject({ path, id }: { path: string; id: string }) {
  const operation = useOperation(path, deliveries, delivery, '/deliverables/' + id + '/reject')
  return <details><summary>Rejeter la version</summary>
    <Form operation={operation} button="Confirmer le rejet">
      <Field label="Motif du rejet" required name="reason" maxLength={1000} />
    </Form>
  </details>
}
