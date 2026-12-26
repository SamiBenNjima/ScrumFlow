import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { request } from './api'
import { useBacklog } from './Backlog'
import { Bars } from './Analytics'

export const columns = { A_FAIRE: 'À faire', EN_COURS: 'En cours', EN_REVUE: 'En revue', TERMINE: 'Terminé' }
const task = z.object({ title: z.string(), points: z.number(), status: z.enum(Object.keys(columns) as [keyof typeof columns]) })
export const card = task.extend({
  id: z.uuid(), priority: z.enum(['HAUTE', 'NORMALE', 'BASSE']), dueDate: z.iso.date().nullish(),
  blocker: z.string(), subtasks: z.array(z.object({ id: z.uuid(), title: z.string(), done: z.boolean() })),
})
export const board = z.object({ frozen: z.boolean(), revision: z.number(), tasks: z.array(card) })
export const report = z.object({ goal: z.string(), velocity: z.number(), done: z.array(task), unfinished: z.array(task) })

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
