import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { request } from './api'
import { auth } from './auth'
import { instant } from './accountApi'
import { Field } from './Field'
import { roster } from './Workspace'
import { workingDays, availableDays } from './capacity'
import './backlog.css'
import { Distribution } from './Analytics'

const story = z.object({
  id: z.uuid(), title: z.string(), points: z.number().int().positive(),
  description: z.string(), criteria: z.string(), epic: z.string(), ownerId: z.uuid().nullish(),
  urgency: z.enum(['HAUTE', 'NORMALE', 'BASSE']), archived: z.boolean(), delivered: z.boolean(),
})
const details = z.object({
    id: z.uuid(), goal: z.string(), startDate: z.iso.date(), endDate: z.iso.date(),
    capacity: z.number().int().positive(),
})
export const sprint = z.object({
  details,
  stories: z.array(story),
})
const backlog = z.object({ stories: z.array(story), activeSprint: sprint.nullable(), closedSprints: z.array(details),
  backlogCapacity: z.number().int().positive(),
  items: z.array(story), changes: z.array(z.object({ reason: z.string(), author: z.string(), changedAt: z.string() })),
})
export type Sprint = z.infer<typeof sprint>
export type Story = z.infer<typeof story>

function dateAfter(days: number) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toLocaleDateString('sv-SE')
}

export function total(stories: Story[]) {
  return stories.reduce((sum, item) => sum + item.points, 0)
}

export function useBacklog(projectId: string) {
  const path = routes.artifacts.replace('{id}', projectId)
  return useQuery({
    queryKey: [path], queryFn: ({ signal }) => request(path, backlog, signal),
  })
}

export function Backlog({ projectId, teamId, active }: { projectId: string; teamId: string; active: boolean }) {
  const path = routes.artifacts.replace('{id}', projectId)
  const teamPath = routes.teams + '/' + teamId
  const query = useBacklog(projectId)
  const team = useQuery({ queryKey: [teamPath], queryFn: ({ signal }) => request(teamPath, roster, signal) })
  const [editing, setEditing] = useState(false)
  if (query.isPending || team.isPending) return <p>Chargement…</p>
  if (query.isError || team.isError) return <p role="alert">Impossible de charger le backlog ou l’équipe.</p>
  const { stories, activeSprint, items, changes, backlogCapacity } = query.data
  const canPlan = active && (auth.hasRealmRole('SM') || auth.hasRealmRole('PO'))
  const canEdit = active && auth.hasRealmRole('PO')
  const canEstimate = active && auth.hasRealmRole('SM')
  const available = stories.filter(item => !activeSprint?.stories.some(s => s.id === item.id))
  return <section className="backlog">
    <div className="backlog-top">
    <Distribution points title="Répartition des points" unit=" pts" entries={[
      { label: 'Sprint actif', value: total(activeSprint?.stories ?? []) },
      { label: 'Disponibles', value: total(available) },
    ]}>
      <BacklogLimit path={path} capacity={backlogCapacity} used={total(stories)} editable={canEstimate} />
    </Distribution>
    {activeSprint && <article className="planning-panel">
      <small>Planification</small>
      <span className="status">Sprint actif</span>
      <h2>{activeSprint.details.goal}</h2>
      <p>Du {activeSprint.details.startDate} au {activeSprint.details.endDate}</p>
      <p>{total(activeSprint.stories)} / {activeSprint.details.capacity} points</p>
      <Link to={'/kanban?project=' + projectId}>Ouvrir le Kanban</Link>
      {canPlan && <button onClick={() => setEditing(!editing)}>{editing ? 'Annuler' : 'Modifier le sprint'}</button>}
    </article>}
    </div>
    {changes.length > 0 && <details className="sprint-history"><summary><img src="/scrumflow/history.svg" alt="" />Historique des modifications du sprint</summary>
        {changes.map((change, index) => <p key={index}>
          {instant(change.changedAt)} · {change.author} · {change.reason}
        </p>)}
      </details>}
    {canPlan && stories.length > 0 && (!activeSprint || editing) &&
      <SprintForm key={activeSprint?.details.id} stories={stories} projectId={projectId}
        current={activeSprint} team={team.data} close={() => setEditing(false)} />}
    <Directory path={path} projectId={projectId} items={items} current={activeSprint} team={team.data}
      edit={canEdit} estimate={canEstimate} />
  </section>
}

function BacklogLimit({ path, capacity, used, editable }: {
  path: string; capacity: number; used: number; editable: boolean
}) {
  const cache = useQueryClient()
  const [editing, setEditing] = useState(false)
  const save = useMutation({
    mutationFn: (value: number) => request(path + '/capacity', z.null(), undefined,
      { method: 'PATCH', data: { capacity: value } }),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: [path] })
      setEditing(false)
    },
  })
  return <div className="backlog-limit">
    <h3>Capacité du backlog</h3>
    <p>{used} / {capacity} points · {capacity - used} points restants</p>
    <progress aria-label="Capacité du backlog" value={used} max={capacity} />
    {editable && !editing && <button onClick={() => { save.reset(); setEditing(true) }}>Modifier la capacité du backlog</button>}
    {editing && <form onSubmit={event => {
      event.preventDefault()
      save.mutate(Number(new FormData(event.currentTarget).get('capacity')))
    }}>
      <Field label="Limite du backlog en points" name="capacity" type="number" required step={1}
        min={Math.max(1, used)} max={2147483647} defaultValue={capacity} disabled={save.isPending} />
      <small>Minimum {Math.max(1, used)} points. Les stories du sprint actif sont incluses.</small>
      <div className="sprint-actions">
        <button type="button" disabled={save.isPending} onClick={() => setEditing(false)}>Annuler</button>
        <button type="submit" disabled={save.isPending}>Enregistrer la capacité</button>
      </div>
      {save.isError && <p role="alert">{save.error.message}</p>}
    </form>}
  </div>
}

const priorities = { HAUTE: 'Haute', NORMALE: 'Normale', BASSE: 'Basse' }
type Team = z.infer<typeof roster>
type Write = { id?: string; data: object; estimate?: boolean }

function Directory({ items, current, team, edit, estimate, path, projectId }: {
  items: Story[]; current: Sprint | null; team: Team; edit: boolean; estimate: boolean; path: string; projectId: string
}) {
  const [search, setSearch] = useState('')
  const [priority, setPriority] = useState('')
  const [state, setState] = useState('open')
  const [owner, setOwner] = useState('')
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: ({ id, data, estimate }: Write) => request('/projects/' + projectId + '/stories' + (id ? '/' + id : '') + (estimate ? '/estimate' : ''),
      story, undefined, { method: id ? 'PATCH' : 'POST', data }),
    onSuccess: async () => {
      await Promise.all([cache.invalidateQueries({ queryKey: [path] }), cache.invalidateQueries({ queryKey: [routes.planning] })])
    },
  })
  const inSprint = (item: Story) => current?.stories.some(s => s.id === item.id) ?? false
  const open = items.filter(s => !s.archived && !s.delivered)
  const visible = items.filter(s => {
    const status = s.archived ? 'archived' : s.delivered ? 'delivered' : inSprint(s) ? 'active' : 'available'
    return (state === status || (state === 'open' && open.includes(s))) &&
      (!priority || s.urgency === priority) && (!owner || s.ownerId === owner) &&
      [s.title, s.description, s.criteria, s.epic].join(' ').toLowerCase().includes(search.trim().toLowerCase())
  })
  const filtered = search || priority || owner || state !== 'open'
  return <article className="directory">
    <h2>Stories du backlog <small>{visible.length} {visible.length > 1 ? 'stories' : 'story'}</small></h2>
    {edit && <details><summary>Ajouter une story</summary>
      <StoryForm team={team} submit={(data, form) => save.mutate({ data }, { onSuccess: () => form.reset() })} busy={save.isPending} />
    </details>}
    <div className="story-filters">
      <input type="search" aria-label="Rechercher une story" placeholder="Titre, epic, description…" value={search} onChange={e => setSearch(e.target.value)} />
      <select aria-label="État" value={state} onChange={e => setState(e.target.value)}>
        <option value="open">En cours et disponibles</option><option value="available">Disponibles</option>
        <option value="active">Sprint actif</option><option value="archived">Archivées</option><option value="delivered">Livrées</option>
      </select>
      <select aria-label="Filtrer par priorité" value={priority} onChange={e => setPriority(e.target.value)}>
        <option value="">Toutes les priorités</option>
        {Object.entries(priorities).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <select aria-label="Filtrer par responsable" value={owner} onChange={e => setOwner(e.target.value)}>
        <option value="">Tous les responsables</option>
        {team.members.map(m => <option key={m.userId} value={m.userId}>{m.name}</option>)}
      </select>
      <button onClick={() => { setSearch(''); setPriority(''); setOwner(''); setState('open') }}>Réinitialiser</button>
    </div>
    {save.isError && !save.variables?.estimate && <p role="alert">{save.error.message}</p>}
    {filtered && edit && <p>Pour réordonner, affichez toutes les stories ouvertes sans filtre.</p>}
    {!visible.length && <p>Aucune story dans cette vue.</p>}
    <div className="story-columns"><span>Story</span><span>Statut</span><span>Priorité</span><span>Responsable</span><span>Points</span>
      {edit && !filtered && <span>Ordre</span>}
    </div>
    {visible.map((item, index) => {
      const committed = inSprint(item)
      const member = team.members.find(m => m.userId === item.ownerId)
      const change = (data: object) => save.mutate({ id: item.id, data })
      return <div className="story-row" key={item.id}>
        <div className="story-actions">
          <span className={'priority ' + item.urgency}>{priorities[item.urgency]}</span>
          <span>{item.archived ? 'Archivée' : item.delivered ? 'Livrée' : committed ? 'Sprint actif' : 'Disponible'}</span>
          {edit && !filtered && <div className="story-order">
            <button aria-label={'Monter ' + item.title} disabled={!index || save.isPending}
              onClick={() => change({ swapWith: visible[index - 1].id })}>↑</button>
            <button aria-label={'Descendre ' + item.title} disabled={index === visible.length - 1 || save.isPending}
              onClick={() => change({ swapWith: visible[index + 1].id })}>↓</button>
          </div>}
        </div>
        <details>
          <summary><img src="/scrumflow/story.svg" alt="" /><span>{item.title}<small>{item.epic || 'Sans epic'}</small></span></summary>
          <p>{item.description || 'Description à préciser'}</p>
          <h3>Critères d’acceptation</h3><p>{item.criteria || 'À préciser'}</p>
          {estimate && !committed && !item.archived && !item.delivered && <form className="story-estimate"
            onChange={() => save.reset()} onSubmit={event => {
              event.preventDefault()
              const points = Number(new FormData(event.currentTarget).get('points'))
              save.mutate({ id: item.id, estimate: true, data: { points } })
            }}>
            <Field key={item.points} name="points" label="Estimation en points" type="number"
              required min={1} max={100} defaultValue={item.points} disabled={save.isPending} />
            <button type="submit" disabled={save.isPending}>Enregistrer l’estimation</button>
            {save.variables?.estimate && save.variables.id === item.id && save.isError && <p role="alert">{save.error.message}</p>}
          </form>}
          {edit && !item.delivered && !item.archived && <details><summary>Modifier la story</summary>
            {committed && <p>Le titre et l’estimation sont fixés pour le sprint actif.</p>}
            <StoryForm team={team} item={item} committed={committed} submit={draft => change({ draft })} busy={save.isPending} />
          </details>}
          {edit && !item.delivered && !committed && <button disabled={save.isPending} onClick={() => change({ archived: !item.archived })}>
            {item.archived ? 'Restaurer' : 'Archiver'}
          </button>}
        </details>
        <span className="story-owner">{member?.name ?? 'Sans responsable'}</span>
        <b>{item.points} pts</b>
      </div>
    })}
  </article>
}

function StoryForm({ team, item, committed, submit, busy }: {
  team: Team; item?: Story; committed?: boolean; submit: (data: object, form: HTMLFormElement) => void; busy: boolean
}) {
  return <form onSubmit={event => {
    event.preventDefault()
    const form = event.currentTarget
    const draft = Object.fromEntries(new FormData(form))
    submit({ ...draft, points: Number(draft.points), ownerId: draft.ownerId || null }, form)
  }}>
    <Field name="title" label="Besoin utilisateur" maxLength={200} required defaultValue={item?.title} readOnly={committed} />
    <label>Description<textarea name="description" maxLength={4000} defaultValue={item?.description} /></label>
    <label>Critères d’acceptation<textarea name="criteria" maxLength={4000} defaultValue={item?.criteria} /></label>
    <Field name="points" label="Estimation en points" type="number" min={1} max={100} required defaultValue={item?.points} readOnly={committed} />
    <Field name="epic" label="Epic" maxLength={150} defaultValue={item?.epic} />
    <label>Responsable<select name="ownerId" defaultValue={item?.ownerId ?? ''}>
      <option value="">Sans responsable</option>
      {team.members.map(m => <option key={m.userId} value={m.userId}>{m.name}</option>)}
    </select></label>
    <label>Priorité<select name="urgency" defaultValue={item?.urgency ?? 'NORMALE'}>
      {Object.entries(priorities).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select></label>
    <button disabled={busy}>{item ? 'Enregistrer la story' : 'Ajouter au backlog'}</button>
  </form>
}

export function SprintForm({ stories, projectId, current, team, close, modal = false }: {
  stories: Story[]; projectId: string; current: Sprint | null; team: Team; close: () => void; modal?: boolean
}) {
  const cache = useQueryClient()
  const path = routes.artifacts.replace('{id}', projectId)
  const [ids, setIds] = useState<string[]>(current?.stories.map(s => s.id) ?? [])
  const [previousIds] = useState(() => current?.stories.map(s => s.id))
  const [capacity, setCapacity] = useState(current?.details.capacity ?? 8)
  const [startDate, setStartDate] = useState(current?.details.startDate ?? dateAfter(0))
  const [endDate, setEndDate] = useState(current?.details.endDate ?? dateAfter(13))
  const dates = workingDays(startDate, endDate)
  const days = team.members.reduce((sum, m) => sum + availableDays(team, m.userId, dates), 0)
  const selected = stories.filter(item => ids.includes(item.id))
  const points = total(selected)
  const start = useMutation({
    mutationFn: (data: object) => request(routes.planning + '/' + projectId + '/sprints' + (current ? '/' + current.details.id : ''),
      sprint, undefined, { method: current ? 'PATCH' : 'POST', data }),
    onSuccess: activeSprint => {
      cache.setQueryData<z.infer<typeof backlog>>([path], old => old && { ...old, activeSprint })
      close()
      return cache.invalidateQueries()
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    start.mutate({ ...fields, capacity, previousIds, storyIds: selected.map(s => s.id) })
  }

  const content = <>
    <h2>{current ? 'Modifier le sprint actif' : 'Planifier un sprint'}</h2>
    <form className="sprint-form" onSubmit={submit} onChange={() => start.reset()}>
      <Field name="goal" label="Objectif du sprint" defaultValue={current?.details.goal} required maxLength={250} pattern=".*\S.*" />
      <div className="dates">
        <Field name="startDate" label="Début" type="date" required value={startDate} readOnly={!!current}
          onChange={event => setStartDate(event.target.value)} />
        <Field name="endDate" label="Fin" type="date" required min={startDate} value={endDate} onChange={event => setEndDate(event.target.value)} />
      </div>
      <Field name="capacity" label="Capacité en points" type="number" required min={1}
        step={1} value={capacity || ''} onChange={event => setCapacity(Number(event.target.value))} />
      <p>{team.name} · {days.toLocaleString('fr-FR')} jours-personnes disponibles sur {dates.length} jours ouvrés</p>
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
      {current && <label>Motif de la modification<textarea name="reason" required maxLength={500} /></label>}
      <div className="sprint-actions">
        {modal && <button type="button" disabled={start.isPending} onClick={close}>Annuler</button>}
        <button type="submit" disabled={!selected.length || start.isPending}>{current ? 'Enregistrer le sprint' : 'Démarrer le sprint'}</button>
      </div>
      {start.isError && <span role="alert">{start.error.message}</span>}
    </form>
  </>
  if (!modal) return <article>{content}</article>
  return <dialog className="project-dialog sprint-dialog" aria-label="Modifier le sprint actif"
    ref={node => { if (node && !node.open) node.showModal() }}
    onCancel={event => { if (start.isPending) event.preventDefault(); else close() }}>
    {content}
  </dialog>
}
