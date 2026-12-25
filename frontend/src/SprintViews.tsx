import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { request } from './api'
import { roster } from './Workspace'
import { auth } from './auth'
import { useBacklog } from './Backlog'
import { Bars, Distribution } from './Analytics'

const columns = { A_FAIRE: 'À faire', EN_COURS: 'En cours', EN_REVUE: 'En revue', TERMINE: 'Terminé' }
const task = z.object({ title: z.string(), points: z.number(), status: z.enum(Object.keys(columns) as [keyof typeof columns]) })
const card = task.extend({ id: z.uuid() })
export const board = z.object({ frozen: z.boolean(), tasks: z.array(card) })
export const report = z.object({ goal: z.string(), velocity: z.number(), done: z.array(task), unfinished: z.array(task) })

export function Kanban({ projectId, teamId }: { projectId: string; teamId: string }) {
  const query = useBacklog(projectId)
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger le sprint.</p>
  const active = query.data.activeSprint
  if (!active) return <p>Aucun sprint actif. <Link to={'/reporting?project=' + projectId}>Voir les rapports</Link></p>
  return <Board teamId={teamId} key={active.details.id} id={active.details.id} goal={active.details.goal} />
}

function Board({ id, goal, teamId }: { id: string; goal: string; teamId: string }) {
  const teamPath = '/teams/' + teamId
  const team = useQuery({ queryKey: [teamPath], queryFn: ({ signal }) => request(teamPath, roster, signal) })
  const cache = useQueryClient()
  const path = '/sprints/' + id
  const query = useQuery({
    queryKey: [path], queryFn: ({ signal }) => request(path + '/board', board, signal),
  })
  const move = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      request('/tasks/' + id + '/status', card, undefined, { method: 'PATCH', data: { status } }),
    onSettled: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  const close = useMutation({
    mutationFn: () => request(path + '/close', z.object({ sprintId: z.uuid() }), undefined, { method: 'POST' }),
    onSuccess: () => cache.invalidateQueries(),
  })
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger le tableau.</p>
  const { tasks, frozen } = query.data
  const owners = new Map(team.data?.assignments.map(a => [a.taskId, team.data?.members.find(m => m.userId === a.userId)?.name]))
  return <>
    <h2>{goal}</h2>
    <Distribution title="Avancement du sprint" unit=" pts" entries={Object.entries(columns).map(([status, label]) => ({
      label, value: tasks.filter(task => task.status === status).reduce((total, task) => total + task.points, 0),
    }))} />
    <div className="board">
      {Object.entries(columns).map(([status, name]) => <section key={status}>
        <h3>{name} <span className="column-count">{tasks.filter(t => t.status === status).length}</span></h3>
        {tasks.filter(item => item.status === status).map(item => <article key={item.id}>
          <strong>{item.title}</strong>
          <p>{item.points} points {owners.has(item.id) && ' · ' + owners.get(item.id)}</p>
          {auth.hasRealmRole('DEV') && !frozen && <label>Statut
            <select aria-label={'Statut — ' + item.title} value={status} disabled={move.isPending}
              onChange={e => move.mutate({ id: item.id, status: e.target.value })}>
              {Object.entries(columns).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>}
        </article>)}
      </section>)}
    </div>
    {auth.hasRealmRole('SM') && <button disabled={close.isPending}
      onClick={() => close.mutate()}>Clôturer le sprint</button>}
    {move.isError && <p role="alert">{move.error.message}</p>}
    {close.isError && <p role="alert">{close.error.message}</p>}
  </>
}

export function Reports({ projectId }: { projectId: string }) {
  const query = useBacklog(projectId)
  const [selected, select] = useState('')
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger les sprints.</p>
  const sprints = query.data.closedSprints
  if (!sprints.length) return <p>Aucun sprint clôturé.</p>
  const id = selected || sprints[0].id
  return <>
    <label>Sprint <select value={id} onChange={e => select(e.target.value)}>
      {sprints.map(s => <option key={s.id} value={s.id}>{s.goal} · {s.endDate}</option>)}
    </select></label>
    <Summary key={id} id={id} projectId={projectId} />
  </>
}

function Summary({ id, projectId }: { id: string; projectId: string }) {
  const path = '/sprints/' + id
  const result = useQuery({
    queryKey: [path, 'report'], queryFn: ({ signal }) => request(path + '/report', report, signal),
  })
  const increment = useQuery({
    queryKey: [path, 'increment'], queryFn: ({ signal }) => request(path + '/increment', z.array(task), signal),
  })
  if (result.isPending || increment.isPending) return <p role="status">Génération du rapport et de l’incrément…</p>
  if (result.isError || increment.isError) return <p role="alert">Résultats indisponibles. <button onClick={() => {
    result.refetch()
    increment.refetch()
  }}>Réessayer</button></p>
  const { velocity, done, unfinished } = result.data
  return <>
    <article>
      <h2>Vélocité · {velocity} points</h2>
      <p>{done.length} / {done.length + unfinished.length} stories terminées</p>
      <Bars entries={[
        { label: 'Points livrés', value: velocity },
        { label: 'Points à reprendre', value: unfinished.reduce((sum, item) => sum + item.points, 0) },
      ]} />
    </article>
    <article>
      <h2>Incrément livré</h2>
      {increment.data.map(t => <p key={t.title}>{t.title} · {t.points} points</p>)}
      {!increment.data.length && <p>Aucune story livrée.</p>}
    </article>
    <article>
      <h2>Stories à reprendre</h2>
      {unfinished.map(t => <p key={t.title}>{t.title} · {t.points} points · {columns[t.status]}</p>)}
      {!unfinished.length && <p>Aucune story inachevée.</p>}
      <Link to={'/artifacts?project=' + projectId}>Voir le backlog</Link>
    </article>
  </>
}
