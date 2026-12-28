import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { request } from './api'
import { auth } from './auth'
import { Field } from './Field'
import { useBacklog, type Sprint } from './Backlog'
import { budget } from './ProjectOperations'
import { critical, risk } from './Risks'
import { deliveries } from './Deliverables'
import { board, report } from './SprintViews'
import { amount } from './Analytics'
import routes from '../../contracts/routes.json'
import { timeline } from './timeline'
import { instant } from './accountApi'
import './summary.css'

const date = (day: string) => new Date(day).toLocaleDateString('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' })
const dateTime = instant
const today = () => new Date().toLocaleDateString('sv-SE')

function usePanel<T>(path: string, schema: z.ZodType<T>) {
  return useQuery({ queryKey: [path], queryFn: ({ signal }) => request(path, schema, signal) })
}

export function ProjectSummary({ projectId, active }: { projectId: string; active: boolean }) {
  const backlog = useBacklog(projectId)
  const sprint = backlog.data?.activeSprint
  const last = backlog.data?.closedSprints[0]
  const finances = usePanel(routes.finance.replace('{id}', projectId), budget)
  const risks = usePanel(routes.risks.replace('{id}', projectId), z.array(risk))
  const items = usePanel(routes.deliverables.replace('{id}', projectId), deliveries)
  const open = risks.data?.filter(r => !r.closed) ?? []
  const urgent = open.filter(r => r.score >= critical)
  const pending = items.data?.filter(d => d.status === 'EN_ATTENTE') ?? []
  const href = (key: string) => '/' + key + '?project=' + projectId
  const alerts = [
    ...urgent.map(r => ({ key: r.id, text: r.description + ' · ' + r.score + '/25', path: 'risks' })),
    ...(finances.data && finances.data.remaining < 0
      ? [{ key: 'budget', text: 'Dépassement du budget de ' + amount(-finances.data.remaining), path: 'finance' }] : []),
    ...pending.map(d => ({ key: d.id, text: 'Version ' + d.version + ' à valider', path: 'deliverables' })),
  ]
  return <div className="project-summary">
    <article className="sprint-overview">
      {backlog.isPending && <p>Chargement du sprint…</p>}
      {backlog.isError && <p role="alert">Sprint indisponible.</p>}
      {sprint ? <ActiveSprint sprint={sprint} projectId={projectId} /> : last ?
        <LastSprint id={last.id} projectId={projectId} /> : backlog.data && <>
          <h3>Aucun sprint en cours</h3><Link to={href('artifacts')}>Voir le backlog</Link>
        </>}
    </article>
    <article className={alerts.length ? 'attention has-alerts' : 'attention'}>
      <h3>À surveiller <span>{alerts.length} {alerts.length === 1 ? 'alerte' : 'alertes'}</span></h3>
      {alerts.length > 0 ? alerts.slice(0, 3).map(a => {
        const risk = urgent.find(r => r.id === a.key)
        return risk ? <div key={a.key}><h4>{risk.description}</h4>
          <strong>{risk.score} / 25</strong>
          <span className="critical-threshold">Seuil critique : {critical} / 25</span>
          <Link to={href('risks')}>Voir les risques →</Link>
        </div> : <Link key={a.key} to={href(a.path)}>{a.text}</Link>
      })
        : finances.isPending || risks.isPending || items.isPending ? <p>Vérification en cours…</p>
        : finances.isError || risks.isError || items.isError ? <p>Certains indicateurs sont indisponibles.</p>
        : <p>Aucune alerte sur le budget, les risques ou les livrables.</p>}
      {alerts.length > 3 && <p>{alerts.length - 3} autres alertes dans les rubriques ci-dessous.</p>}
      {!urgent.length && <small className="critical-threshold">Seuil critique : {critical} / 25</small>}
    </article>
    <h2 className="pilotage">Pilotage du projet</h2>
    <article className="metric">
      <h3>Budget</h3>
      {finances.isError && <p>Budget indisponible.</p>}
      {finances.isPending && <p>Chargement…</p>}
      {finances.data && <><strong>{amount(finances.data.remaining)}</strong>
        <progress aria-label="Budget consommé" value={Math.min(finances.data.spent, finances.data.initialAmount)} max={finances.data.initialAmount || 1} />
        <small>{(finances.data.initialAmount ? finances.data.spent / finances.data.initialAmount * 100 : 0).toLocaleString('fr-FR', {maximumFractionDigits: 1})} % consommés · {amount(finances.data.spent)} / {amount(finances.data.initialAmount)}</small></>}
      <Link to={href('finance')}>Voir le budget</Link>
    </article>
    <article className="metric">
      <h3>Risques ouverts</h3><strong>{open.length}</strong>
      {risks.isError && <p>Risques indisponibles.</p>}
      {risks.isPending && <p>Chargement…</p>}
      {risks.data && !open.length && <p>Aucun risque ouvert.</p>}
      {!!urgent.length && <span className="critical-count">{urgent.length} {urgent.length === 1 ? 'risque critique' : 'risques critiques'}</span>}
      <Link to={href('risks')}>Voir les risques</Link>
    </article>
    <article className="metric">
      <h3>Livrables</h3><strong>{items.data?.length ?? '—'}</strong>
      {items.isError && <p>Livrables indisponibles.</p>}
      {items.isPending && <p>Chargement…</p>}
      {items.data?.length === 0 && <p>Aucun livrable.</p>}
      {[...pending, ...(items.data?.filter(d => d.status !== 'EN_ATTENTE') ?? [])].slice(0, 3).map(d =>
        <span className={'version-tag ' + d.status} key={d.id}>v{d.version} {d.publishedAt ? 'publiée' : d.status === 'VALIDE' ? 'validée' : d.status === 'REJETE' ? 'rejetée' : 'en attente'}</span>)}
      <Link to={href('deliverables')}>Voir les livrables</Link>
    </article>
    <Timeline projectId={projectId} active={active} />
  </div>
}

function ActiveSprint({ sprint, projectId }: {
  sprint: Sprint; projectId: string
}) {
  const { id, goal, startDate, endDate } = sprint.details
  const path = '/sprints/' + id
  const query = useQuery({ queryKey: [path], queryFn: ({ signal }) => request(path + '/board', board, signal) })
  const days = (Date.parse(endDate) - Date.parse(today())) / 86400000
  const total = sprint.stories.reduce((sum, story) => sum + story.points, 0)
  const done = query.data?.tasks.filter(task => task.status === 'TERMINE').reduce((sum, task) => sum + task.points, 0)
  return <>
    <div className="sprint-meta"><span>Sprint actif</span>{date(startDate)} – {date(endDate)}<strong className={days < 0 ? 'overdue' : ''}>{days < 0 ? 'Échéance dépassée' : days === 0
      ? 'Dernier jour' : days + (days === 1 ? ' jour restant' : ' jours restants')}</strong></div>
    <h3>{goal}</h3>
    {query.isPending && <p>Chargement de l’avancement…</p>}
    {query.isError && <p>Avancement indisponible.</p>}
    {done !== undefined && <><p>Points terminés <b>{done} / {total} pts</b></p>
      <progress aria-label="Points terminés" max={total || 1} value={done} /></>}
    <Link to={'/kanban?project=' + projectId}>Ouvrir le Kanban →</Link>
  </>
}

function LastSprint({ id, projectId }: { id: string; projectId: string }) {
  const result = usePanel(routes.reporting.replace('{id}', id), report)
  return <>
    <h3>Dernier sprint clôturé</h3>
    {result.isPending && <p>Chargement…</p>}
    {result.isError && <p>Rapport indisponible.</p>}
    {result.data && <>
      <p>{result.data.goal}</p>
      <p>Vélocité · {result.data.velocity} points</p>
      <p>{result.data.done.length} / {result.data.done.length + result.data.unfinished.length} stories terminées</p>
    </>}
    <Link to={'/reporting?project=' + projectId}>Voir les rapports</Link>
  </>
}

function Timeline({ projectId, active }: { projectId: string; active: boolean }) {
  const path = '/projects/' + projectId
  const key = path + '/timeline'
  const query = usePanel(key, timeline)
  const cache = useQueryClient()
  const [all, setAll] = useState(false)
  const manage = active && (auth.hasRealmRole('SM') || auth.hasRealmRole('PO'))
  const save = useMutation({
    mutationFn: (data: { id: string } | { title: string; dueDate: string }) => 'id' in data
      ? request(path + '/milestones/' + data.id, z.null(), undefined, { method: 'PATCH' })
      : request(path + '/milestones', timeline.shape.milestones.element, undefined, { method: 'POST', data }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [key] }),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    save.mutate({ title: String(fields.get('title')), dueDate: String(fields.get('dueDate')) },
      { onSuccess: () => form.reset() })
  }
  const items = query.data?.milestones ?? []
  return <>
    <article className="milestones">
      <h3>Prochains jalons</h3>
      {query.isPending && <p>Chargement…</p>}
      {query.isError && <p>Jalons indisponibles.</p>}
      {query.data && !items.length && <p>Aucun jalon prévu.</p>}
      {items.slice(0, all ? items.length : 3).map(item => <div key={item.id} className="milestone">
        <div><b>{item.title}</b><small className={item.dueDate < today() ? 'overdue' : ''}>{date(item.dueDate)}{item.dueDate < today() && ' · En retard'}</small></div>
        {manage && <button disabled={save.isPending} onClick={() => save.mutate({ id: item.id })}>Atteint</button>}
      </div>)}
      {items.length > 3 && <button onClick={() => setAll(!all)}>{all ? 'Réduire' : 'Tous les jalons'}</button>}
      {manage && <details><summary>Ajouter un jalon</summary><form onSubmit={submit}>
        <Field label="Jalon" name="title" required maxLength={150} />
        <Field label="Échéance" type="date" name="dueDate" required />
        <button disabled={save.isPending}>Enregistrer le jalon</button>
      </form></details>}
      {save.isError && <p role="alert">{save.error.message}</p>}
    </article>
    <article className="activity">
      <h3>Activité récente</h3>
      {query.isPending && <p>Chargement…</p>}
      {query.isError && <p>Activité indisponible.</p>}
      {query.data?.activity.length === 0 && <p>Aucune activité enregistrée.</p>}
      {query.data?.activity.map(event => <div key={event.id}>
        <b>{event.label}</b><small>{event.author} · {dateTime(event.occurredAt)}</small>
      </div>)}
    </article>
  </>
}
