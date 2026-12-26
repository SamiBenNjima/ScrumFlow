import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { request } from './api'
import { auth } from './auth'
import { Field } from './Field'
import { useBacklog } from './Backlog'
import './stakeholders.css'

const level = z.enum(['FAIBLE', 'MOYEN', 'ELEVE'])
const levels = { FAIBLE: 'Faible', MOYEN: 'Moyen', ELEVE: 'Élevé' }
const types = { CLIENT: 'Client', SPONSOR: 'Sponsor' }
const stakeholder = z.object({
  id: z.uuid(), name: z.string(), type: z.enum(['CLIENT', 'SPONSOR']),
  email: z.email(), interest: level, influence: level, archived: z.boolean(),
  phone: z.string().nullish(), nextContact: z.iso.date().nullish(),
})
const followUp = z.object({
  exchanges: z.array(z.object({ id: z.uuid(), exchangedOn: z.iso.date(), channel: z.string(), notes: z.string(), author: z.string() })),
  expectations: z.array(z.object({ id: z.uuid(), description: z.string(), feature: z.string(), storyId: z.uuid().nullable(), storyTitle: z.string().nullable() })),
})
type Contact = z.infer<typeof stakeholder>
const date = (value: string) => value.split('-').reverse().join('/')
const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const today = () => new Date().toLocaleDateString('sv-SE')

function Options({ values }: { values: Record<string, string> }) {
  return <>{Object.entries(values).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</>
}

function ContactForm({ path, item }: { path: string; item?: Contact }) {
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: (data: object) => request(item ? path + '/' + item.id : path, stakeholder, undefined,
      { method: item ? 'PATCH' : 'POST', data }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = Object.fromEntries(new FormData(form))
    save.mutate({ ...values, nextContact: values.nextContact || null, phone: values.phone || null },
      { onSuccess: () => { if (!item) form.reset() } })
  }
  return <form onSubmit={submit} onChange={() => save.reset()}>
    <Field label="Nom" name="name" required maxLength={150} defaultValue={item?.name} />
    <Field label="E-mail" name="email" type="email" required maxLength={254} defaultValue={item?.email} />
    <Field label="Téléphone" name="phone" type="tel" maxLength={30} pattern="[+0-9(). \-]{5,30}" defaultValue={item?.phone ?? ''} />
    <label>Type<select name="type" defaultValue={item?.type}><Options values={types} /></select></label>
    <label>Intérêt<select name="interest" defaultValue={item?.interest ?? 'MOYEN'}><Options values={levels} /></select></label>
    <label>Influence<select name="influence" defaultValue={item?.influence ?? 'MOYEN'}><Options values={levels} /></select></label>
    <Field label="Prochaine prise de contact" name="nextContact" type="date" defaultValue={item?.nextContact ?? ''} />
    <button disabled={save.isPending}>{item ? 'Enregistrer' : 'Ajouter'}</button>
    {save.isSuccess && <span role="status">Coordonnées enregistrées.</span>}
    {save.isError && <span role="alert">{save.error.message}</span>}
  </form>
}

export function Stakeholders({ projectId, archived }: { projectId: string; archived: boolean }) {
  const path = routes.stakeholders.replace('{id}', projectId)
  const query = useQuery({ queryKey: [path], queryFn: ({ signal }) => request(path, z.array(stakeholder), signal) })
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [interest, setInterest] = useState('')
  const [influence, setInfluence] = useState('')
  const [archive, setArchive] = useState(false)
  const manage = auth.hasRealmRole('PO') && !archived
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger les parties prenantes.</p>
  const directory = query.data.filter(p => p.archived === archive)
  const matched = directory.filter(p => (!type || p.type === type) &&
    normalize([p.name, p.email, p.phone].join(' ')).includes(normalize(search.trim())))
  const visible = matched.filter(p => (!interest || p.interest === interest) && (!influence || p.influence === influence))
  const reset = () => { setSearch(''); setType(''); setInterest(''); setInfluence('') }
  return <section className="contacts">
    <div className="contact-toolbar">
      <h2>Annuaire · {visible.length} sur {directory.length}</h2>
      <button aria-pressed={archive} onClick={() => { reset(); setArchive(!archive) }}>
        {archive ? 'Voir les actifs' : 'Archives (' + (query.data.length - directory.length) + ')'}
      </button>
    </div>
    {manage && !archive && <details><summary>Ajouter une partie prenante</summary><ContactForm path={path} /></details>}
    <article>
      <div className="contact-filters">
        <input type="search" aria-label="Rechercher" placeholder="Nom, e-mail, téléphone" value={search} onChange={e => setSearch(e.target.value)} />
        <select aria-label="Filtrer par type" value={type} onChange={e => setType(e.target.value)}>
          <option value="">Tous les types</option><Options values={types} />
        </select>
        <select aria-label="Filtrer par intérêt" value={interest} onChange={e => setInterest(e.target.value)}>
          <option value="">Tout intérêt</option><Options values={levels} />
        </select>
        <select aria-label="Filtrer par influence" value={influence} onChange={e => setInfluence(e.target.value)}>
          <option value="">Toute influence</option><Options values={levels} />
        </select>
        <button onClick={() => { reset(); setArchive(false) }}>Réinitialiser</button>
      </div>
      <h2>Matrice intérêt–influence</h2>
      <div className="contact-matrix">
        <span>Influence ↓</span>
        {level.options.map(x => <span key={x}>Intérêt {levels[x].toLowerCase()}</span>)}
        {[...level.options].reverse().map(y => <div key={y} className="matrix-row">
          <span>{levels[y]}</span>
          {level.options.map((x, index) => {
            const group = matched.filter(p => p.interest === x && p.influence === y)
            const selected = x === interest && y === influence
            return <button key={x} className={'weight-' + (index + level.options.indexOf(y))}
              aria-label={'Intérêt ' + levels[x] + ', influence ' + levels[y] + ' · ' + group.length}
              aria-pressed={selected} onClick={() => { setInterest(selected ? '' : x); setInfluence(selected ? '' : y) }}>
              <strong>{group.length}</strong>
              {group.map(p => <span key={p.id}>{p.name}</span>)}
            </button>
          })}
        </div>)}
      </div>
    </article>
    {!visible.length && <p>{directory.length ? 'Aucun résultat.' : 'Aucune partie prenante.'}</p>}
    {visible.map(p => <Profile key={p.id} item={p} path={path} projectId={projectId} manage={manage} />)}
  </section>
}

function Profile({ item, path, projectId, manage }: { item: Contact; path: string; projectId: string; manage: boolean }) {
  const cache = useQueryClient()
  const [open, setOpen] = useState(false)
  const url = path + '/' + item.id
  const change = useMutation({
    mutationFn: (action: 'archive' | 'delete') => action === 'delete'
      ? request(url, z.null(), undefined, { method: 'DELETE' })
      : request(url + '/archive', z.null(), undefined, { method: 'PATCH', data: { archived: !item.archived } }),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: [path] })
      cache.removeQueries({ queryKey: [url], type: 'inactive' })
    },
  })
  return <article>
    <div className="contact-toolbar">
      <h2>{item.name} · {types[item.type]}</h2>
      {manage && <div className="contact-actions">
        <button disabled={change.isPending} onClick={() => change.mutate('archive')}>{item.archived ? 'Restaurer' : 'Archiver'}</button>
        <button className="delete-action" disabled={change.isPending} onClick={() => {
          if (window.confirm('Supprimer définitivement « ' + item.name + ' » (' + item.email + ') ?\n'
            + 'Les échanges et les attentes de cette partie prenante seront également supprimés.')) {
            change.mutate('delete')
          }
        }}>Supprimer</button>
      </div>}
    </div>
    {change.isError && <p role="alert">{change.error.message}</p>}
    <p><a href={'mailto:' + item.email}>{item.email}</a>{item.phone && <a href={'tel:' + item.phone}>{item.phone}</a>}</p>
    <p>Intérêt {levels[item.interest]} · Influence {levels[item.influence]}</p>
    <p className={item.nextContact && item.nextContact < today() ? 'late' : ''}>
      {item.nextContact ? 'Prochain contact · ' + date(item.nextContact) + (item.nextContact < today() ? ' · En retard' : '') : 'Aucun contact planifié'}
    </p>
    {manage && !item.archived && <details><summary>Modifier la partie prenante</summary><ContactForm item={item} path={path} /></details>}
    <details onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>Échanges et attentes</summary>
      {open && <FollowUp url={url} projectId={projectId} manage={manage && !item.archived} />}
    </details>
  </article>
}

function FollowUp({ url, projectId, manage }: { url: string; projectId: string; manage: boolean }) {
  const cache = useQueryClient()
  const query = useQuery({ queryKey: [url], queryFn: ({ signal }) => request(url, followUp, signal) })
  const backlog = useBacklog(projectId)
  const stories = new Map([...(backlog.data?.stories ?? []), ...(backlog.data?.activeSprint?.stories ?? [])].map(s => [s.id, s.title]))
  const save = useMutation({
    mutationFn: ({ endpoint, data }: { endpoint: string; data: object }) =>
      request(url + '/' + endpoint, z.null(), undefined, { method: 'POST', data }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [url] }),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = Object.fromEntries(new FormData(form))
    save.mutate({ endpoint: form.name, data: { ...data, storyId: data.storyId || null } },
      { onSuccess: () => form.reset() })
  }
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Historique indisponible.</p>
  const { exchanges, expectations } = query.data
  return <div className="follow-up">
    {save.isError && <p role="alert">{save.error.message}</p>}
    <section>
      <h3>Échanges ({exchanges.length})</h3>
      {exchanges.map(note => <div key={note.id}>
        <b>{date(note.exchangedOn)} · {note.channel} · {note.author}</b><p>{note.notes}</p>
      </div>)}
      {manage && <form name="exchanges" onSubmit={submit}>
        <Field name="exchangedOn" label="Date de l’échange" type="date" required defaultValue={today()} />
        <label>Canal<select name="channel"><option>Réunion</option><option>E-mail</option><option>Téléphone</option></select></label>
        <label>Compte rendu<textarea name="notes" required maxLength={2000} /></label>
        <button disabled={save.isPending}>Ajouter l’échange</button>
      </form>}
    </section>
    <section>
      <h3>Attentes ({expectations.length})</h3>
      {expectations.map(need => <div key={need.id}>
        <b>{need.feature}</b><p>{need.description}</p>
        {need.storyId && <Link to={'/artifacts?project=' + projectId}>Story · {stories.get(need.storyId) ?? need.storyTitle}</Link>}
      </div>)}
      {manage && <form name="expectations" onSubmit={submit}>
        <label>Attente<textarea name="description" required maxLength={1000} /></label>
        <Field label="Fonctionnalité" name="feature" required maxLength={150} list={'features-' + url} />
        <datalist id={'features-' + url}>
          {[...new Set(expectations.map(n => n.feature))].map(feature => <option key={feature} value={feature} />)}
        </datalist>
        <label>Story<select name="storyId" disabled={!backlog.data}>
          <option value="">À définir</option>
          {[...stories].map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select></label>
        {backlog.isError && <p role="alert">Backlog indisponible.</p>}
        <button disabled={save.isPending}>Ajouter l’attente</button>
      </form>}
    </section>
  </div>
}
