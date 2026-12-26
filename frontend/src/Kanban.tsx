import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { request } from './api'
import { roster } from './Workspace'
import { auth } from './auth'
import { SprintForm, sprint, total, useBacklog, type Sprint, type Story } from './Backlog'
import { Distribution } from './Analytics'
import { board, card, columns } from './SprintViews'
import { Field } from './Field'
import './kanban.css'

type Task = z.infer<typeof card>
type Status = Task['status']
const statuses = Object.keys(columns) as Status[]
const priorities = { HAUTE: 'Haute', NORMALE: 'Normale', BASSE: 'Basse' }
const today = () => new Date().toLocaleDateString('sv-SE')
const date = (iso: string) => iso.split('-').reverse().join('/')
const show = (node: HTMLDialogElement | null) => { if (node && !node.open) node.showModal() }

export function Kanban({ projectId, teamId, active }: { projectId: string; teamId: string; active: boolean }) {
  const query = useBacklog(projectId)
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger le sprint.</p>
  const current = query.data.activeSprint
  if (!current) return <p>Aucun sprint actif. <Link to={'/reporting?project=' + projectId}>Voir les rapports</Link></p>
  return <Board key={current.details.id} projectId={projectId} teamId={teamId} current={current}
    stories={query.data.stories} active={active} />
}

type Write = { url: string; data?: object; method?: 'POST' | 'PATCH' | 'DELETE' }

function Board({ projectId, teamId, current, stories, active }: {
  projectId: string; teamId: string; current: Sprint; stories: Story[]; active: boolean
}) {
  const { id, goal, capacity } = current.details
  const cache = useQueryClient()
  const path = '/sprints/' + id
  const teamPath = '/teams/' + teamId
  const query = useQuery({ queryKey: [path], queryFn: ({ signal }) => request(path + '/board', board, signal) })
  const team = useQuery({ queryKey: [teamPath], queryFn: ({ signal }) => request(teamPath, roster, signal) })
  const [search, setSearch] = useState('')
  const [owner, setOwner] = useState('')
  const [priority, setPriority] = useState('')
  const [filter, setFilter] = useState('')
  const [mine, setMine] = useState(false)
  const [dragging, setDragging] = useState('')
  const [selected, setSelected] = useState('')
  const [review, setReview] = useState(false)
  const [action, setAction] = useState<'add' | 'edit' | null>(null)
  const save = useMutation({
    mutationFn: ({ url, data, method = 'PATCH' }: Write) =>
      request(url, url.endsWith('/status') ? card.omit({ subtasks: true }) : z.null(), undefined, { method, data }),
    onSettled: (_, __, change) => cache.invalidateQueries({ queryKey: [change.url.startsWith('/teams/') ? teamPath : path] }),
  })
  const close = useMutation({
    mutationFn: (revision: number) => request(path + '/close?revision=' + revision, z.object({ sprintId: z.uuid() }),
      undefined, { method: 'POST' }),
    onSuccess: () => cache.invalidateQueries(),
    onError: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  if (query.isError || team.isError) return <p role="alert">Impossible de charger le tableau ou l’équipe.</p>
  if (!query.data || !team.data) return <p>Chargement…</p>
  const { tasks, frozen, revision } = query.data
  const { assignments, members } = team.data
  const owners = new Map(assignments.map(a => [a.taskId, a.userId]))
  const me = members.find(m => m.subject === auth.subject)
  const sm = auth.hasRealmRole('SM')
  const dev = auth.hasRealmRole('DEV')
  const canAdd = active && !frozen && auth.hasRealmRole('PO')
  const canEdit = active && !frozen && sm
  const committed = total(current.stories)
  const movable = dev && !frozen && !save.isPending
  const overdue = (t: Task) => t.status !== 'TERMINE' && !!t.dueDate && t.dueDate < today()
  const visible = tasks.filter(t => {
    const assigned = owners.get(t.id)
    return (!mine || (!!me && assigned === me.userId)) &&
      (!owner || (owner === 'none' ? !assigned : owner === assigned)) &&
      (!priority || t.priority === priority) &&
      (!filter || (filter === 'blocked' ? !!t.blocker : overdue(t))) &&
      t.title.toLowerCase().includes(search.trim().toLowerCase())
  })
  const detail = tasks.find(t => t.id === selected)
  const taskOwner = (task: Task) => {
    const userId = owners.get(task.id)
    if (!canEdit || task.status === 'TERMINE') {
      return <p className="task-owner"><img src="/scrumflow/user.svg" alt="" />
        {members.find(m => m.userId === userId)?.name ?? 'Sans responsable'}
      </p>
    }
    return <label className="task-assignment">Responsable
      <select aria-label={'Responsable — ' + task.title} value={userId ?? ''} disabled={save.isPending}
        onChange={e => save.mutate({
          url: teamPath + '/tasks/' + task.id, method: 'POST', data: { projectId, userId: e.target.value || null },
        })}>
        <option value="">Sans responsable</option>
        {members.map(m => <option key={m.userId} value={m.userId}>
          {m.name} · {m.account ?? 'Compte à associer'}
        </option>)}
      </select>
    </label>
  }
  const resetFilters = () => {
    setSearch('')
    setPriority('')
    setOwner('')
    setFilter('')
    setMine(false)
  }
  const move = (task: Task, status: Status) => {
    if (!movable || status === task.status) return
    save.mutate({ url: '/tasks/' + task.id + '/status', data: { status } }, {
      onSuccess: () => document.getElementById('task-' + task.id)?.focus(),
    })
  }
  return <section className="kanban">
    <Distribution points title={goal} unit=" pts" entries={statuses.map(status => ({
      label: columns[status], value: tasks.filter(t => t.status === status).reduce((sum, t) => sum + t.points, 0),
    }))} />
    <div className="kanban-heading">
      <div>
        <h2>Tableau du sprint</h2>
        <p>{committed} / {capacity} points engagés · {capacity - committed} points disponibles</p>
      </div>
      {canEdit && <button className="primary" onClick={() => setAction('edit')}>Modifier le sprint</button>}
      {canAdd && <button className="primary" onClick={() => setAction('add')}>Ajouter une tâche</button>}
    </div>
    {action === 'edit' && canEdit && <SprintForm modal projectId={projectId} current={current}
      stories={stories} team={team.data} close={() => setAction(null)} />}
    {action === 'add' && canAdd && <AddTask projectId={projectId} current={current}
      available={stories.filter(item => !current.stories.some(s => s.id === item.id))}
      dismiss={() => setAction(null)} added={() => { resetFilters(); setAction(null) }} />}
    <div className="kanban-filters">
      <button aria-pressed={mine} onClick={() => { setMine(!mine); setOwner('') }}>Mes tâches</button>
      <input type="search" aria-label="Rechercher une tâche" placeholder="Rechercher une tâche" value={search} onChange={e => setSearch(e.target.value)} />
      <select aria-label="Filtrer par responsable" value={owner} onChange={e => { setMine(false); setOwner(e.target.value) }}>
        <option value="">Tous les responsables</option><option value="none">Sans responsable</option>
        {members.map(m => <option key={m.userId} value={m.userId}>{m.name}</option>)}
      </select>
      <select aria-label="Filtrer par priorité" value={priority} onChange={e => setPriority(e.target.value)}>
        <option value="">Toutes les priorités</option>
        {Object.entries(priorities).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select>
      <select aria-label="Filtrer par suivi" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">Tous les suivis</option><option value="blocked">Bloquées</option><option value="late">En retard</option>
      </select>
      <button onClick={resetFilters}>Réinitialiser</button>
    </div>
    {mine && !me && <p>Associez votre compte à votre fiche dans <Link to={'/teams?project=' + projectId}>Équipe</Link> pour voir vos tâches.</p>}
    <p role="status">{visible.length} sur {tasks.length} tâches{dev && !frozen && ' · Glissez une carte ou utilisez ← et → sur son titre.'}</p>
    {save.isError && !detail && <p role="alert">{save.error.message}</p>}
    <div className="board">
      {statuses.map(status => <section key={status} aria-label={columns[status]} className={dragging ? 'drop-target' : ''}
        onDragOver={e => { if (dragging && movable) e.preventDefault() }}
        onDrop={e => {
          e.preventDefault()
          const source = tasks.find(t => t.id === dragging)
          if (source) move(source, status)
          setDragging('')
        }}>
        <h3>{columns[status]} <span className="column-count">{visible.filter(t => t.status === status).length}</span></h3>
        {!visible.some(t => t.status === status) && <div className="empty-lane">
          <img src={'/scrumflow/' + (status === 'TERMINE' ? 'check1' : 'empty') + '.svg'} alt="" />
          Aucune tâche {columns[status].toLowerCase()}
        </div>}
        {visible.filter(t => t.status === status).map(t => <article key={t.id} draggable={movable}
          onDragStart={e => {
            e.dataTransfer.setData('text/plain', t.id)
            e.dataTransfer.effectAllowed = 'move'
            setDragging(t.id)
          }} onDragEnd={() => setDragging('')}>
          <div className="task-meta"><img src="/scrumflow/story2.svg" alt="" />Story <b>{t.points} pts</b></div>
          <button id={'task-' + t.id} className="task-title" onClick={() => { save.reset(); setSelected(t.id) }}
            aria-keyshortcuts={dev ? 'ArrowLeft ArrowRight' : undefined}
            onKeyDown={e => {
              if (!movable || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
              e.preventDefault()
              const next = statuses[statuses.indexOf(status) + (e.key === 'ArrowRight' ? 1 : -1)]
              if (next) move(t, next)
            }}>{t.title}</button>
          <span className={'task-priority ' + t.priority}>{priorities[t.priority]}</span>
          {t.dueDate && <p className={overdue(t) ? 'warning' : ''}><img src="/scrumflow/calendar1.svg" alt="" />{date(t.dueDate)}{overdue(t) && ' · En retard'}</p>}
          {taskOwner(t)}
          {t.blocker && <p className="warning">Bloquée · {t.blocker}</p>}
          {!!t.subtasks.length && <p><img src="/scrumflow/check.svg" alt="" />{t.subtasks.filter(s => s.done).length} / {t.subtasks.length} sous-tâches</p>}
          {dev && !frozen && <label>Statut
            <select aria-label={'Statut — ' + t.title} value={status} disabled={!movable}
              onChange={e => move(t, e.target.value as Status)}>
              {statuses.map(key => <option key={key} value={key}>{columns[key]}</option>)}
            </select>
          </label>}
        </article>)}
      </section>)}
    </div>
    {sm && !frozen && <button disabled={save.isPending} onClick={() => { close.reset(); setReview(true) }}>Clôturer le sprint</button>}
    {detail && <TaskDetails item={detail} owner={taskOwner(detail)}
      edit={!frozen && (sm || dev)}
      busy={save.isPending} error={save.error?.message} write={save.mutate} dismiss={() => setSelected('')} />}
    {review && <dialog className="project-dialog" ref={show} onCancel={() => setReview(false)} aria-label="Récapitulatif du sprint">
      <h2>Récapitulatif du sprint</h2>
      <p>{goal} · Toutes les tâches, y compris celles masquées par les filtres.</p>
      {['Terminées', 'Reportées'].map((label, index) => {
        const group = tasks.filter(t => (t.status === 'TERMINE') === (index === 0))
        return <section key={label}>
          <h3>{label} · {group.length} · {group.reduce((sum, t) => sum + t.points, 0)} points</h3>
          {group.map(t => <p key={t.id}>{t.title} · {t.points} points · {columns[t.status]}</p>)}
        </section>
      })}
      {close.isError && <p role="alert">{close.error.message}</p>}
      <div className="kanban-actions">
        <button disabled={close.isPending} onClick={() => setReview(false)}>Annuler</button>
        <button disabled={close.isPending || query.isFetching} onClick={() => close.mutate(revision)}>Confirmer la clôture</button>
      </div>
    </dialog>}
  </section>
}

function AddTask({ projectId, current, available, dismiss, added }: {
  projectId: string; current: Sprint; available: Story[]; dismiss: () => void; added: () => void
}) {
  const cache = useQueryClient()
  const { id, goal, capacity, startDate, endDate } = current.details
  const [newId] = useState(() => crypto.randomUUID())
  const [storyId, setStoryId] = useState('')
  const [estimate, setEstimate] = useState(1)
  const existing = available.find(item => item.id === storyId)
  const used = total(current.stories)
  const projected = used + (existing?.points ?? estimate)
  const add = useMutation({
    mutationFn: (data: object) => request(routes.planning + '/' + projectId + '/sprints/' + id + '/tasks',
      sprint, undefined, { method: 'POST', data }),
    onSuccess: async () => {
      await cache.invalidateQueries()
      added()
    },
    onError: () => cache.invalidateQueries({ queryKey: [routes.artifacts.replace('{id}', projectId)] }),
  })
  return <dialog className="project-dialog task-dialog" ref={show} aria-label="Ajouter une tâche"
    onCancel={event => { if (add.isPending) event.preventDefault(); else dismiss() }}>
    <h2>Ajouter une tâche</h2>
    <p><b>Sprint actif</b> · {goal}</p>
    <p>{date(startDate)} – {date(endDate)} · {used} / {capacity} points engagés</p>
    <form onChange={() => add.reset()} onSubmit={event => {
      event.preventDefault()
      if (projected > capacity || add.isPending || (storyId && !existing)) return
      const fields = new FormData(event.currentTarget)
      add.mutate(existing ? { storyId } : {
        storyId: newId,
        draft: { title: fields.get('title'), points: estimate, description: fields.get('description') },
      })
    }}>
      {available.length > 0 && <label>Story du backlog
        <select value={storyId} onChange={event => setStoryId(event.target.value)} disabled={add.isPending}>
          <option value="">Créer une nouvelle story</option>
          {available.map(item => <option key={item.id} value={item.id}>{item.title} · {item.points} pts</option>)}
        </select>
      </label>}
      {!storyId && <>
        <Field name="title" label="Titre de la tâche" required maxLength={200} pattern=".*\S.*" disabled={add.isPending} />
        <Field name="points" label="Estimation en points" required type="number" min={1} max={100}
          value={estimate || ''} onChange={event => setEstimate(Number(event.target.value))} disabled={add.isPending} />
        <label>Description<textarea name="description" maxLength={4000} disabled={add.isPending} /></label>
      </>}
      {storyId && !existing && <p role="alert">Cette story n’est plus disponible. Choisissez une autre story.</p>}
      <output aria-live="polite" className={projected > capacity ? 'overload' : ''}>
        Après ajout · {projected} / {capacity} points
        {projected > capacity && ' · Dépassement de ' + (projected - capacity) + ' points'}
      </output>
      {projected > capacity && <Link to={'/artifacts?project=' + projectId}>Modifier le sprint dans le backlog</Link>}
      {add.isError && <p role="alert">{add.error.message}</p>}
      <div className="kanban-actions">
        <button type="button" disabled={add.isPending} onClick={dismiss}>Annuler</button>
        <button disabled={add.isPending || projected > capacity || (storyId ? !existing : !estimate)}>Ajouter au sprint</button>
      </div>
    </form>
  </dialog>
}

function TaskDetails({ item, owner, edit, busy, error, write, dismiss }: {
  item: Task; owner: ReactNode; edit: boolean
  busy: boolean; error?: string; write: (change: Write, options?: { onSuccess: () => void }) => void; dismiss: () => void
}) {
  const url = '/tasks/' + item.id
  return <dialog className="project-dialog task-dialog" ref={show} onCancel={dismiss} aria-label={item.title}>
    <h2>{item.title}</h2>
    <p>{columns[item.status]} · {item.points} points</p>
    {owner}
    {edit ? <form onSubmit={event => {
      event.preventDefault()
      const fields = Object.fromEntries(new FormData(event.currentTarget))
      write({ url: url + '/details', data: { ...fields, dueDate: fields.dueDate || null } })
    }}>
      <label>Priorité<select name="priority" defaultValue={item.priority}>
        {Object.entries(priorities).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select></label>
      <Field label="Échéance" type="date" name="dueDate" defaultValue={item.dueDate ?? ''} />
      <label>Blocage<textarea name="blocker" maxLength={500} defaultValue={item.blocker} placeholder="Laisser vide pour lever le blocage" /></label>
      <button disabled={busy}>Enregistrer les détails</button>
    </form> : <p>Priorité {priorities[item.priority]} · {item.dueDate ? date(item.dueDate) : 'Sans échéance'} · {item.blocker || 'Aucun blocage'}</p>}
    <h3>Sous-tâches</h3>
    {item.subtasks.map(s => <div className="subtask" key={s.id}>
      <label><input type="checkbox" checked={s.done} disabled={!edit || busy}
        onChange={e => write({ url: url + '/subtasks/' + s.id, data: { done: e.target.checked } })} />{s.title}</label>
      {edit && <button aria-label={'Supprimer ' + s.title} disabled={busy}
        onClick={() => write({ url: url + '/subtasks/' + s.id, method: 'DELETE' })}>Supprimer</button>}
    </div>)}
    {edit && <form onSubmit={event => {
      event.preventDefault()
      const form = event.currentTarget
      write({ url: url + '/subtasks', method: 'POST', data: Object.fromEntries(new FormData(form)) },
        { onSuccess: () => form.reset() })
    }}>
      <Field name="title" label="Nouvelle sous-tâche" required maxLength={200} />
      <button disabled={busy}>Ajouter la sous-tâche</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    <div className="kanban-actions"><button disabled={busy} onClick={dismiss}>Fermer</button></div>
  </dialog>
}
