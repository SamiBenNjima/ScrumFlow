import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { auth } from './auth'
import { request } from './api'
import { Field } from './Field'
import { useOperation } from './ProjectOperations'
import { useState } from 'react'
import { member, roster } from './Workspace'
import { useBacklog } from './Backlog'
import { board } from './SprintViews'
import { availableDays } from './capacity'
import './team.css'

type Person = z.infer<typeof member>
type Absence = z.infer<typeof roster>['absences'][number]
const roles = { DEV: 'Développeur', SM: 'Scrum Master', PO: 'Product Owner' }
const day = (date: Date) => date.toISOString().slice(0, 10)
const french = (iso: string) => iso.split('-').reverse().join('/')

function nextSprint(end?: string) {
  const date = new Date(end && end > day(new Date()) ? end : day(new Date()))
  const dates: string[] = []
  while (dates.length < 10) {
    date.setUTCDate(date.getUTCDate() + 1)
    if (date.getUTCDay() % 6 !== 0) dates.push(day(date))
  }
  return dates
}

function Role({ value = 'DEV' }: { value?: string }) {
  return <label>Rôle<select name="role" defaultValue={value}>
    {Object.entries(roles).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
  </select></label>
}

type Change = { url: string; data?: object; method?: 'POST' | 'PATCH' | 'DELETE' }

const messages = z.array(z.object({
  id: z.number(), author: z.string(), role: z.enum(['DEV', 'SM', 'PO']),
  body: z.string(), sentAt: z.string(),
}))

function TeamChat({ url, archived }: { url: string; archived: boolean }) {
  const [body, setBody] = useState('')
  const [open, setOpen] = useState(false)
  const history = useQuery({
    queryKey: [url, auth.subject], enabled: open, refetchInterval: 5000, retry: false,
    queryFn: ({ signal }) => request(url, messages, signal),
  })
  const send = useMutation({
    mutationFn: () => request(url, z.null(), undefined, { method: 'POST', data: { body } }),
    onSuccess: () => {
      setBody('')
      void history.refetch()
    },
  })
  return <details className="team-chat" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Discussion d’équipe</summary>
    {history.isError ? <p role="alert">Discussion indisponible.</p> : <>
      <div role="log" aria-label="Messages de l’équipe" tabIndex={0}>
        {history.data?.length === 0 && <p>Envoyez le premier message.</p>}
        {history.data?.map(message => <article key={message.id}>
          <strong>{message.author}</strong> · {roles[message.role]} · {new Date(message.sentAt).toLocaleString('fr-FR')}
          <p>{message.body}</p>
        </article>)}
      </div>
      {!archived && <form onSubmit={event => {
        event.preventDefault()
        if (body.trim() && !send.isPending) send.mutate()
      }}>
        <textarea aria-label="Message" placeholder="Votre message" maxLength={2000}
          disabled={send.isPending} value={body} onChange={event => setBody(event.target.value)} />
        <button className="primary" disabled={!body.trim() || send.isPending}>Envoyer</button>
      </form>}
      {send.isError && <p role="alert">Envoi impossible. Réessayez.</p>}
    </>}
  </details>
}

export function Team({ path, projectId, archived }: { path: string; projectId: string; archived: boolean }) {
  const [adding, setAdding] = useState(false)
  const cache = useQueryClient()
  const operation = useOperation(path, roster, member, path + '/members')
  const { query } = operation
  const backlog = useBacklog(projectId)
  const sprint = backlog.data?.activeSprint?.details
  const boardPath = '/sprints/' + sprint?.id
  const tasks = useQuery({
    queryKey: [boardPath], enabled: !!sprint,
    queryFn: ({ signal }) => request(boardPath + '/board', board, signal),
  })
  const save = useMutation({
    mutationFn: ({ url, data, method = 'POST' }: Change) =>
      request(path + url, method === 'PATCH' ? member : z.null(), undefined, { method, data }),
    onSuccess: async () => {
      await Promise.all([cache.invalidateQueries({ queryKey: [path] }), cache.invalidateQueries({ queryKey: ['/teams'] })])
    },
  })
  if (query.isError || backlog.isError || tasks.isError) return <p role="alert">Impossible de charger l’équipe ou le sprint.</p>
  if (!query.data || !backlog.data || (sprint && !tasks.data)) return <p>Chargement…</p>
  const { members, absences, assignments, name } = query.data
  const dates = nextSprint(sprint?.endDate)
  const owners = new Map(assignments.map(a => [a.taskId, a.userId]))
  const open = tasks.data?.tasks.filter(t => t.status !== 'TERMINE') ?? []
  const manage = auth.hasRealmRole('SM')
  const linked = members.some(m => m.subject === auth.subject)
  const cards = members.map(person => {
    const periods = absences.filter(a => a.userId === person.userId)
    const absent = (d: string) => periods.some(a => a.starts <= d && d <= a.ends)
    const capacity = availableDays(query.data!, person.userId, dates)
    const work = open.filter(t => owners.get(t.id) === person.userId)
    return { person, periods, capacity, work, away: absent(day(new Date())) }
  })
  return <section className="roster">
    {linked && <TeamChat key={path} url={path + '/messages'} archived={archived} />}
    <div className="roster-head">
      <h2>{name} · {members.length} membres</h2>
      {manage && <button className="primary" onClick={() => { operation.save.reset(); setAdding(true) }}>Ajouter un membre</button>}
      {adding && <dialog className="project-dialog member-dialog" aria-label="Ajouter un membre"
        ref={node => { if (node && !node.open) node.showModal() }}
        onCancel={event => { if (operation.save.isPending) event.preventDefault(); else setAdding(false) }}>
        <h2>Ajouter un membre</h2>
        <p>Équipe {name}</p>
        <form onSubmit={event => {
          event.preventDefault()
          const data = Object.fromEntries(new FormData(event.currentTarget))
          operation.save.mutate(data, { onSuccess: () => {
            cache.invalidateQueries({ queryKey: ['/teams'] })
            setAdding(false)
          } })
        }}>
          <Field label="Nom du membre" name="name" required maxLength={100} pattern=".*\\S.*" autoFocus />
          <Role />
          {operation.save.isError && <p role="alert">{operation.save.error.message}</p>}
          <div className="project-actions">
            <button type="button" disabled={operation.save.isPending} onClick={() => setAdding(false)}>Annuler</button>
            <button className="primary" disabled={operation.save.isPending}>Ajouter le membre</button>
          </div>
        </form>
      </dialog>}
    </div>
    <article className="roster-overview">
      <h2>Disponibilité de l’équipe</h2>
      <p>Prochain sprint · {french(dates[0])} au {french(dates[9])} · 10 jours ouvrés</p>
      <div className="roster-stats">
        <div><strong>{cards.reduce((sum, c) => sum + c.capacity, 0).toLocaleString('fr-FR')}</strong> jours-personnes</div>
        <div><strong>{cards.filter(c => c.away).length}</strong> en absence</div>
        <div><strong>{open.filter(t => !owners.has(t.id)).length} / {open.length}</strong> tâches à affecter</div>
      </div>
    </article>
    {save.isError && <p role="alert">{save.error.message}</p>}
    <div className="roster-grid">
      {cards.map(({ person, work, periods, capacity, away }) => {
        const url = '/members/' + person.userId
        const own = person.subject === auth.subject
        return <article key={person.userId}>
          <div className="roster-head">
            <span className="initials" aria-hidden>{person.name.split(/\s+/).slice(0, 2).map(n => n[0]).join('')}</span>
            <div><h2>{person.name}</h2>{roles[person.role as keyof typeof roles]}</div>
          </div>
          <p>Disponibilité actuelle · {away ? 0 : person.availabilityPercent} %</p>
          <progress aria-label="Disponibilité" value={away ? 0 : person.availabilityPercent} max={100} />
          <div className="roster-stats">
            <div><strong>{capacity.toLocaleString('fr-FR')} j</strong> Prochain sprint</div>
            <div><strong>{work.length}</strong> Tâches ouvertes</div>
          </div>
          {work.map(t => <p key={t.id}>{t.title} · {t.points} pts</p>)}
          <p>{person.account ? 'Keycloak · ' + person.account : 'Compte à associer'}</p>
          {own && <button disabled={save.isPending} onClick={() => save.mutate({ url: url + '/link', method: 'DELETE' })}>Dissocier mon compte</button>}
          {!linked && !person.subject && auth.hasRealmRole(person.role) &&
            <button disabled={save.isPending} onClick={() => save.mutate({ url: url + '/link' })}>Associer mon compte</button>}
          <details><summary>Absences ({periods.length})</summary>
            {periods.map(a => <p key={a.id}>{french(a.starts)} – {french(a.ends)}
              {manage && <button disabled={save.isPending} onClick={() => save.mutate({ url: url + '/absences/' + a.id, method: 'DELETE' })}>Annuler</button>}
            </p>)}
            {manage && <form onSubmit={event => {
              event.preventDefault()
              const form = event.currentTarget
              save.mutate({ url: url + '/absences', data: Object.fromEntries(new FormData(form)) },
                { onSuccess: () => form.reset() })
            }}>
              <Field label="Début" name="starts" required type="date" />
              <Field label="Fin" name="ends" required type="date" />
              <button disabled={save.isPending}>Ajouter l’absence</button>
            </form>}
          </details>
          {manage && <details><summary>Gérer le membre</summary>
            <form onSubmit={event => {
              event.preventDefault()
              const fields = new FormData(event.currentTarget)
              save.mutate({ url, method: 'PATCH', data: {
                availabilityPercent: Number(fields.get('percent')), role: fields.get('role'),
              } })
            }}>
              <Role value={person.role} />
              <Field name="percent" label={'Disponibilité (%) — ' + person.name} type="number"
                required min={0} max={100} defaultValue={person.availabilityPercent} />
              <button disabled={save.isPending}>Enregistrer</button>
            </form>
            <form onSubmit={event => {
              event.preventDefault()
              const replacementId = new FormData(event.currentTarget).get('replacementId')
              if (confirm('Retirer ' + person.name + ' de l’équipe ' + name + ' ?')) {
                save.mutate({ url: url + '/remove', data: { replacementId } })
              }
            }}>
              {assignments.some(a => a.userId === person.userId) && <label>Transférer toutes les tâches de l’équipe à
                <select required name="replacementId"><option value="">Choisir un membre</option>
                  {members.filter(m => m !== person).map(m => <option key={m.userId} value={m.userId}>{m.name}</option>)}
                </select>
              </label>}
              <button className="remove" disabled={save.isPending}>Retirer le membre</button>
            </form>
          </details>}
        </article>
      })}
    </div>
    <article>
      <h2>Tâches du sprint actif</h2>
      {!open.length && <p>Aucune tâche ouverte.</p>}
      {open.map(t => <div className="assignment" key={t.id}>
        <span>{t.title} · {t.points} pts</span>
        {manage && !archived && !tasks.data?.frozen ?
          <select aria-label={'Responsable — ' + t.title} value={owners.get(t.id) ?? ''} disabled={save.isPending}
            onChange={e => save.mutate({ url: '/tasks/' + t.id, data: { projectId, userId: e.target.value || null } })}>
            <option value="">Non attribuée</option>
            {members.map(m => <option key={m.userId} value={m.userId}>{m.name}</option>)}
          </select> : <span>{members.find(m => m.userId === owners.get(t.id))?.name ?? 'Non attribuée'}</span>}
      </div>)}
    </article>
  </section>
}
