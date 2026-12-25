import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { request } from './api'
import { auth } from './auth'
import { Field } from './Field'
import { Form, useOperation } from './ProjectOperations'
import { Distribution } from './Analytics'

const story = z.object({ id: z.uuid(), title: z.string(), points: z.number().int().positive() })
const details = z.object({
    id: z.uuid(), goal: z.string(), startDate: z.iso.date(), endDate: z.iso.date(),
    capacity: z.number().int().positive(),
})
const sprint = z.object({
  details,
  stories: z.array(story),
})
const backlog = z.object({ stories: z.array(story), activeSprint: sprint.nullable(), closedSprints: z.array(details) })
export type Sprint = z.infer<typeof sprint>
type Story = z.infer<typeof story>

function dateAfter(days: number) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toLocaleDateString('sv-SE')
}

function total(stories: Story[]) {
  return stories.reduce((sum, item) => sum + item.points, 0)
}

export function useBacklog(projectId: string) {
  const path = routes.artifacts.replace('{id}', projectId)
  return useQuery({
    queryKey: [path], queryFn: ({ signal }) => request(path, backlog, signal),
  })
}

export function Backlog({ projectId, active }: { projectId: string; active: boolean }) {
  const path = routes.artifacts.replace('{id}', projectId)
  const query = useBacklog(projectId)
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger le backlog.</p>
  const { stories, activeSprint } = query.data
  const canStart = active && (auth.hasRealmRole('SM') || auth.hasRealmRole('PO'))
  const planning = !activeSprint && canStart && stories.length > 0
  const available = stories.filter(item => !activeSprint?.stories.some(s => s.id === item.id))
  return <>
    {stories.length > 0 && <Distribution title="Répartition des points" unit=" pts" entries={[
      { label: 'Sprint actif', value: total(activeSprint?.stories ?? []) },
      { label: 'Disponibles', value: total(available) },
    ]} />}
    {active && auth.hasRealmRole('PO') && <AddStory projectId={projectId} path={path} />}
    {planning && <SprintForm stories={stories} projectId={projectId} path={path} />}
    {activeSprint && <article>
      <span className="status">Sprint actif</span>
      <h2>{activeSprint.details.goal}</h2>
      <p>Du {activeSprint.details.startDate} au {activeSprint.details.endDate}</p>
      <p>{total(activeSprint.stories)} / {activeSprint.details.capacity} points</p>
      <StoryList stories={activeSprint.stories} />
      <Link to={'/kanban?project=' + projectId}>Ouvrir le Kanban</Link>
    </article>}
    {!planning && <article>
      <h2>Stories disponibles</h2>
      <StoryList stories={available} />
    </article>}
  </>
}

function AddStory({ projectId, path }: { projectId: string; path: string }) {
  const operation = useOperation(path, backlog, story, '/projects/' + projectId + '/stories')
  return <details><summary>Ajouter une story</summary>
    <Form operation={operation} button="Ajouter au backlog">
      <Field name="title" label="Besoin utilisateur" maxLength={200} required />
      <Field name="points" label="Estimation en points" type="number" min={1} max={100} required />
    </Form>
  </details>
}

function StoryList({ stories }: { stories: Story[] }) {
  return stories.length ? <ul>{stories.map(item =>
    <li key={item.id}>{item.title} · {item.points} points</li>)}</ul> : <p>Aucune story disponible.</p>
}

function SprintForm({ stories, projectId, path }: { stories: Story[]; projectId: string; path: string }) {
  const cache = useQueryClient()
  const [ids, setIds] = useState<string[]>([])
  const [capacity, setCapacity] = useState(8)
  const [startDate, setStartDate] = useState(dateAfter(0))
  const points = total(stories.filter(item => ids.includes(item.id)))
  const start = useMutation({
    mutationFn: (data: object) => request(routes.planning + '/' + projectId + '/sprints',
      sprint, undefined, { method: 'POST', data }),
    onSuccess: activeSprint => {
      cache.setQueryData<z.infer<typeof backlog>>([path], old => old && { ...old, activeSprint })
      return cache.invalidateQueries({ queryKey: [path] })
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    start.mutate({ ...fields, capacity, storyIds: ids })
  }

  return <article>
    <h2>Planifier un sprint</h2>
    <form className="sprint-form" onSubmit={submit} onChange={() => start.reset()}>
      <Field name="goal" label="Objectif du sprint" required maxLength={250} pattern=".*\S.*" />
      <div className="dates">
        <Field name="startDate" label="Début" type="date" required value={startDate}
          onChange={event => setStartDate(event.target.value)} />
        <Field name="endDate" label="Fin" type="date" required min={startDate} defaultValue={dateAfter(13)} />
      </div>
      <Field name="capacity" label="Capacité en points" type="number" required min={1}
        step={1} value={capacity || ''} onChange={event => setCapacity(Number(event.target.value))} />
      <fieldset disabled={start.isPending}>
        <legend>Stories du backlog</legend>
        {stories.map(item => <label key={item.id}>
          <input type="checkbox" checked={ids.includes(item.id)}
            onChange={event => setIds(event.target.checked ? [...ids, item.id] : ids.filter(id => id !== item.id))} />
          {item.title} · {item.points} points
        </label>)}
      </fieldset>
      <progress aria-label="Capacité du sprint" max={capacity || 1} value={Math.min(points, capacity)}
        className={points > capacity ? 'overload' : ''} />
      <output aria-live="polite" className={points > capacity ? 'overload' : ''}>
        {points} / {capacity} points · {points > capacity
          ? 'Dépassement de ' + (points - capacity) + ' points'
          : 'Reste ' + (capacity - points) + ' points'}
      </output>
      <button disabled={!ids.length || start.isPending}>Démarrer le sprint</button>
      {start.isError && <span role="alert">{start.error.message}</span>}
    </form>
  </article>
}
