import { useState } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { csvCell, downloadCsv } from './Analytics'
import { auth } from './auth'
import { request } from './api'
import { useBacklog, type Sprint } from './Backlog'
import { board, columns, report } from './SprintViews'
import { Field } from './Field'
import './reports.css'

const history = z.object({
  days: z.array(z.object({ day: z.iso.date(), committed: z.number(), delivered: z.number() })),
  obstacles: z.array(z.object({ title: z.string(), description: z.string(), raisedOn: z.iso.date(), resolvedOn: z.iso.date().nullable() })),
})
const review = z.object({
  notes: z.string(), author: z.string(),
  actions: z.array(z.object({ id: z.uuid(), title: z.string(), done: z.boolean() })),
})
type History = z.infer<typeof history>
type Review = z.infer<typeof review>
type Story = z.infer<typeof report>['done'][number]
type SprintResult = Sprint['details'] & { active: boolean; stories: Story[]; committed: number; delivered: number; remaining: number }
const date = (iso: string) => iso.split('-').reverse().join('/')
const points = (stories: Story[]) => stories.reduce((total, s) => total + s.points, 0)

function result(details: Sprint['details'], stories: Story[], active: boolean): SprintResult {
  const committed = points(stories)
  const delivered = points(stories.filter(s => s.status === 'TERMINE'))
  return { ...details, active, stories, committed, delivered, remaining: committed - delivered }
}

export function Reports({ projectId, projectName, archived }: { projectId: string; projectName: string; archived: boolean }) {
  const backlog = useBacklog(projectId)
  const closed = backlog.data?.closedSprints ?? []
  const active = backlog.data?.activeSprint
  const path = '/sprints/' + active?.details.id
  const current = useQuery({ queryKey: [path], enabled: !!active, queryFn: ({ signal }) => request(path + '/board', board, signal) })
  const reports = useQueries({
    queries: closed.map(s => ({
      queryKey: ['/sprints/' + s.id, 'report'],
      queryFn: ({ signal }) => request('/sprints/' + s.id + '/report', report, signal),
      staleTime: Infinity,
    })),
  })
  const [selected, select] = useState('')
  if (backlog.isError || current.isError || reports.some(r => r.isError)) return <p role="alert">Rapports indisponibles.</p>
  if (!backlog.data || (active && !current.data) || reports.some(r => !r.data)) return <p role="status">Chargement des rapports…</p>
  const results = closed.map((s, i) => {
    const data = reports[i].data!
    return result(s, [...data.done, ...data.unfinished], false)
  })
  if (active && current.data) results.unshift(result(active.details, current.data.tasks, true))
  if (!results.length) return <p>Aucun sprint. <Link to={'/artifacts?project=' + projectId}>Planifier un sprint</Link></p>
  const sprint = results.find(s => s.id === selected) ?? results[0]
  const velocity = results.filter(s => !s.active).reduce((total, s) => total + s.delivered, 0)
  const maximum = Math.max(1, ...results.map(s => s.committed))
  return <section className="reports">
    <article className="comparison">
      <h2>{closed.length ? 'Vélocité moyenne · ' + (velocity / closed.length).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' points' : 'Aucun sprint clôturé.'}</h2>
      <p>{closed.length} {closed.length === 1 ? 'sprint clôturé' : 'sprints clôturés'} · Le sprint actif est exclu de la moyenne.</p>
      <div className="report-legend"><span>Engagés</span><span>Livrés</span><span>Reportés ou restants</span></div>
      {results.map(s => <button className="sprint-result" key={s.id} aria-pressed={s.id === sprint.id} onClick={() => select(s.id)}>
        <span>{s.goal}<small>{date(s.endDate)} · {s.active ? 'Actif' : 'Clôturé'}</small></span>
        <span className="result-bars">
          {[s.committed, s.delivered, s.remaining].map((value, i) => <span key={i}>
            <i style={{ width: value / maximum * 100 + '%' }} />{value}
          </span>)}
        </span>
      </button>)}
    </article>
    <SprintReport key={sprint.id} sprint={sprint} projectName={projectName} projectId={projectId} editable={!archived && auth.hasRealmRole('SM')} />
  </section>
}

function SprintReport({ sprint, projectName, projectId, editable }: {
  sprint: SprintResult; projectName: string; projectId: string; editable: boolean
}) {
  const path = '/sprints/' + sprint.id
  const progress = useQuery({ queryKey: [path, 'history'], queryFn: ({ signal }) => request(path + '/history', history, signal) })
  const notes = useQuery({ queryKey: [path, 'review'], queryFn: ({ signal }) => request(path + '/review', review, signal) })
  const done = sprint.stories.filter(t => t.status === 'TERMINE')
  const remaining = sprint.stories.filter(t => t.status !== 'TERMINE')
  function exportCsv() {
    const lines = ['Projet;Sprint;Début;Fin;État du sprint;Engagés;Livrés;Reportés;Restants;Story;Points;Statut']
    for (const story of sprint.stories) {
      lines.push([csvCell(projectName), csvCell(sprint.goal), sprint.startDate, sprint.endDate,
        sprint.active ? 'Actif' : 'Clôturé', sprint.committed, sprint.delivered,
        sprint.active ? '' : sprint.remaining, sprint.active ? sprint.remaining : '',
        csvCell(story.title), story.points, columns[story.status]].join(';'))
    }
    downloadCsv('rapport-' + sprint.id, lines)
  }
  return <section className="sprint-report">
    <article>
      <div className="report-tools">
        <h2>{sprint.goal}</h2>
        <button onClick={() => window.print()}>Exporter en PDF</button>
        <button onClick={exportCsv}>Exporter en CSV</button>
      </div>
      <h2 className="report-print">{projectName} · {sprint.goal}</h2>
      <p>Du {date(sprint.startDate)} au {date(sprint.endDate)} · {sprint.active ? 'Sprint actif' : 'Sprint clôturé'}</p>
      <div className="report-metrics">
        <div><strong>{sprint.committed}</strong> Points engagés</div>
        <div><strong>{sprint.delivered}</strong> Points livrés</div>
        <div><strong>{sprint.remaining}</strong> {sprint.active ? 'Points restants' : 'Points reportés'}</div>
      </div>
      <h3>{sprint.active ? 'Avancement' : 'Vélocité'} · {sprint.delivered} points</h3>
      <p>{done.length} / {sprint.stories.length} stories terminées</p>
      <h3>Incrément livré</h3>
      {done.map((s, i) => <p key={i}>{s.title} · {s.points} points</p>)}
      {!done.length && <p>Aucune story livrée.</p>}
      <h3>{sprint.active ? 'Stories en cours ou à faire' : 'Stories à reprendre'}</h3>
      {remaining.map((s, i) => <p key={i}>{s.title} · {s.points} points · {columns[s.status]}</p>)}
      {!remaining.length && <p>Aucune story inachevée.</p>}
      <Link to={'/artifacts?project=' + projectId}>Voir le backlog</Link>
    </article>
    {progress.isError && <p role="alert">Historique indisponible.</p>}
    {progress.data && <HistoryCharts data={progress.data} start={sprint.startDate} />}
    {notes.isError && <p role="alert">Rétrospective indisponible.</p>}
    {notes.data && <Retrospective path={path} data={notes.data} editable={editable} />}
  </section>
}

function HistoryCharts({ data, start }: { data: History; start: string }) {
  const { days, obstacles } = data
  const max = Math.max(1, ...days.map(d => d.committed))
  const x = (index: number) => 24 + (days.length > 1 ? index / (days.length - 1) : 0) * 316
  const y = (n: number) => 120 - 105 * n / max
  return <>
    <article>
      <h2>Historique quotidien</h2>
      {!days.length && <p>Aucune mesure enregistrée pour ce sprint.</p>}
      {!!days.length && <>
        {days[0].day > start && <p>Mesures disponibles à partir du {date(days[0].day)}.</p>}
        <div className="report-charts">
          {['Burndown', 'Burnup'].map((title, index) => {
            const values = days.map(d => index ? d.delivered : d.committed - d.delivered)
            return <section key={title}>
              <h3>{title} · {index ? 'Livrés' : 'Restants'}</h3>
              <svg viewBox="0 0 360 148" role="img" aria-label={title + ' en points'}>
                {[0, max / 2, max].map(n => <g key={n}>
                  <text x="0" y={y(n) + 4}>{n}</text>
                  <line x1="24" x2="340" y1={y(n)} y2={y(n)} stroke="#dbe4f2" />
                </g>)}
                {index === 1 && <polyline fill="none" stroke="#6d7e96" strokeDasharray="5 3" strokeWidth="2"
                  points={days.map((d, i) => x(i) + ',' + y(d.committed)).join(' ')} />}
                <polyline fill="none" stroke={index ? '#00866d' : '#306dec'} strokeWidth="2.5"
                  points={values.map((n, i) => x(i) + ',' + y(n)).join(' ')} />
                {days.map((d, i) => <circle key={d.day} cx={x(i)} cy={y(values[i])} r="3" fill={index ? '#00866d' : '#306dec'}>
                  <title>{date(d.day)} · {values[i]} points</title>
                </circle>)}
                <text x="24" y="141">{date(days[0].day)}</text>
                {days.length > 1 && <text x="340" y="141" textAnchor="end">{date(days[days.length - 1].day)}</text>}
              </svg>
              {index === 1 && <small>Pointillés · Points engagés</small>}
            </section>
          })}
        </div>
        <details><summary>Mesures par jour</summary>
          <table><thead><tr><th>Date</th><th>Engagés</th><th>Livrés</th><th>Restants</th></tr></thead>
            <tbody>{days.map(d => <tr key={d.day}><td>{date(d.day)}</td><td>{d.committed}</td><td>{d.delivered}</td><td>{d.committed - d.delivered}</td></tr>)}</tbody>
          </table>
        </details>
      </>}
    </article>
    <article><h2>Obstacles</h2>
      {!obstacles.length && <p>Aucun blocage enregistré.</p>}
      {obstacles.map((o, i) => <p key={i}>{date(o.raisedOn)} · <b>{o.title}</b> · {o.description} · {o.resolvedOn ? 'Résolu le ' + date(o.resolvedOn) : 'Ouvert'}</p>)}
    </article>
  </>
}

function Retrospective({ path, data, editable }: { path: string; data: Review; editable: boolean }) {
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: ({ suffix, values, method = 'PATCH' }: { suffix: string; values: object; method?: 'PATCH' | 'POST' }) =>
      request(path + suffix, z.null(), undefined, { method, data: values }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [path, 'review'] }),
  })
  return <article>
    <h2>Rétrospective</h2>
    <p className="retrospective-notes">{data.notes || 'Aucune note.'}</p>
    {data.notes && <small>Dernière modification · {data.author}</small>}
    {editable && <form onSubmit={event => {
      event.preventDefault()
      save.mutate({ suffix: '/review', values: Object.fromEntries(new FormData(event.currentTarget)) })
    }}>
      <label>Notes de rétrospective<textarea name="notes" defaultValue={data.notes} maxLength={4000} /></label>
      <button disabled={save.isPending}>Enregistrer la rétrospective</button>
    </form>}
    <h3>Actions du sprint suivant</h3>
    {!data.actions.length && <p>Aucune action planifiée.</p>}
    {data.actions.map(action => <label className="next-action" key={action.id}>
      <input type="checkbox" checked={action.done} disabled={!editable || save.isPending}
        onChange={e => save.mutate({ suffix: '/actions/' + action.id, values: { done: e.target.checked } })} />
      {action.title} <span>{action.done ? 'Réalisée' : 'À faire'}</span>
    </label>)}
    {editable && <form onSubmit={event => {
      event.preventDefault()
      const form = event.currentTarget
      save.mutate({ suffix: '/actions', method: 'POST', values: Object.fromEntries(new FormData(form)) },
        { onSuccess: () => form.reset() })
    }}>
      <Field name="title" label="Nouvelle action" required maxLength={250} />
      <button disabled={save.isPending}>Ajouter l’action</button>
    </form>}
    {save.isError && <p role="alert">{save.error.message}</p>}
  </article>
}
