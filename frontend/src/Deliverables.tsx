import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { request } from './api'
import { auth } from './auth'
import { Field } from './Field'
import { useBacklog } from './Backlog'
import { budget, Form, risk, useOperation } from './ProjectOperations'
import { report } from './SprintViews'
import { amount, Bars, BudgetRing, Distribution } from './Analytics'

type Props = { projectId: string }
const delivery = z.object({
  id: z.uuid(), sprintId: z.uuid(), version: z.string(), description: z.string(),
  status: z.enum(['EN_ATTENTE', 'VALIDE', 'REJETE']), submittedBy: z.string(), approvedBy: z.string().nullable(),
  rejectionReason: z.string().nullable(),
})
const deliveries = z.array(delivery)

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

function usePanel<T>(path: string, schema: z.ZodType<T>) {
  return useQuery({ queryKey: [path], queryFn: ({ signal }) => request(path, schema, signal) })
}

export function ProjectSummary({ projectId }: Props) {
  const backlog = useBacklog(projectId)
  const latest = backlog.data?.closedSprints[0]
  const finances = usePanel(routes.finance.replace('{id}', projectId), budget)
  const risks = usePanel(routes.risks.replace('{id}', projectId), z.array(risk))
  const items = usePanel(routes.deliverables.replace('{id}', projectId), deliveries)
  return <div className="summary dashboard">
    <article>
      <h2>Budget</h2>
      {finances.isError && <p role="alert">Budget indisponible.</p>}
      {finances.isPending && <p>Chargement…</p>}
      {finances.data && <>
        <p>Solde · {amount(finances.data.remaining)}</p>
        <BudgetRing data={finances.data} />
      </>}
      <Link to={'/finance?project=' + projectId}>Voir le budget</Link>
    </article>
    <article>
      <h2>Risques</h2>
      {risks.isError && <p role="alert">Risques indisponibles.</p>}
      {risks.isPending && <p>Chargement…</p>}
      {risks.data?.length === 0 && <p>Aucun risque déclaré.</p>}
      {risks.data && risks.data.length > 0 && <Bars entries={[
        { label: 'Ouverts', value: risks.data.filter(r => !r.closed).length },
        { label: 'Clôturés', value: risks.data.filter(r => r.closed).length },
      ]} />}
      {risks.data?.map(r => <p key={r.id}>{r.description} · {r.score} / 25{r.closed && ' · Clôturé'}</p>)}
      <Link to={'/risks?project=' + projectId}>Voir les risques</Link>
    </article>
    <article>
      <h2>Livrables</h2>
      {items.isError && <p role="alert">Livrables indisponibles.</p>}
      {items.isPending && <p>Chargement…</p>}
      {items.data?.length === 0 && <p>Aucun livrable.</p>}
      {items.data && items.data.length > 0 && <Bars entries={[
        { label: 'Validés', value: items.data.filter(d => d.status === 'VALIDE').length },
        { label: 'En attente', value: items.data.filter(d => d.status === 'EN_ATTENTE').length },
        { label: 'Rejetés', value: items.data.filter(d => d.status === 'REJETE').length },
      ]} />}
      {items.data?.map(d => <p key={d.id}>Version {d.version} · {d.status === 'VALIDE' ? 'Validée' : d.status === 'REJETE' ? 'Rejetée' : 'En attente'}</p>)}
      <Link to={'/deliverables?project=' + projectId}>Voir les livrables</Link>
    </article>
    <article>
      <h2>Dernier sprint clôturé</h2>
      {backlog.isPending && <p>Chargement…</p>}
      {backlog.isError && <p role="alert">Sprints indisponibles.</p>}
      {backlog.data && !latest && <p>Aucun sprint clôturé.</p>}
      {latest && <SprintPanel id={latest.id} />}
      <Link to={'/reporting?project=' + projectId}>Voir les rapports</Link>
    </article>
  </div>
}

function SprintPanel({ id }: { id: string }) {
  const result = usePanel(routes.reporting.replace('{id}', id), report)
  if (result.isPending) return <p>Chargement…</p>
  if (result.isError) return <p role="alert">Rapport indisponible.</p>
  const { goal, velocity, done, unfinished } = result.data
  return <>
    <p>{goal}</p>
    <p>Vélocité · {velocity} points</p>
    <p>{done.length} / {done.length + unfinished.length} stories terminées</p>
    <Bars entries={[{ label: 'Terminées', value: done.length }, { label: 'À reprendre', value: unfinished.length }]} />
  </>
}
