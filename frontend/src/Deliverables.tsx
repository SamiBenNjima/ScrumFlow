import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { request } from './api'
import { auth } from './auth'
import { Field } from './Field'
import { useBacklog, type Sprint } from './Backlog'
import { Distribution } from './Analytics'
import { attachment, encodeFile, fileBlob } from './attachments'
import { timeline } from './timeline'
import { instant } from './accountApi'
import './deliverables.css'

const delivery = z.object({
  id: z.uuid(), sprintId: z.uuid(), version: z.string(), description: z.string(),
  status: z.enum(['EN_ATTENTE', 'VALIDE', 'REJETE']), submittedBy: z.string(), approvedBy: z.string().nullable(),
  rejectionReason: z.string().nullable(), submittedAt: z.string(), approvedAt: z.string().nullable(),
  previousId: z.uuid().nullable(), link: z.string().nullable(), filename: z.string().nullable(),
  byteSize: z.number().nullable(), publishedBy: z.string().nullable(), publishedAt: z.string().nullable(),
  milestoneTitle: z.string().nullable(),
})
export const deliveries = z.array(delivery)
type Delivery = z.infer<typeof delivery>
type Milestone = z.infer<typeof timeline>['milestones'][number]
type SprintDetails = Sprint['details']
type Action = { url: string; data?: object }
const date = instant
const state = (item: Delivery) => item.publishedAt ? 'Publié' : item.status === 'VALIDE' ? 'Validé' : item.status === 'REJETE' ? 'Rejeté' : 'En attente de validation'
const show = (node: HTMLDialogElement | null) => { if (node && !node.open) node.showModal() }

export function Deliverables({ projectId, archived }: { projectId: string; archived: boolean }) {
  const path = routes.deliverables.replace('{id}', projectId)
  const timelinePath = routes.planning + '/' + projectId + '/timeline'
  const cache = useQueryClient()
  const query = useQuery({ queryKey: [path], queryFn: ({ signal }) => request(path, deliveries, signal) })
  const backlog = useBacklog(projectId)
  const po = auth.hasRealmRole('PO') && !archived
  const dev = auth.hasRealmRole('DEV') && !archived
  const milestones = useQuery({
    queryKey: [timelinePath], enabled: po,
    queryFn: ({ signal }) => request(timelinePath, timeline, signal),
  })
  const [filter, setFilter] = useState('')
  const [search, setSearch] = useState('')
  const [sprintId, setSprintId] = useState('')
  const [previous, setPrevious] = useState<Delivery | null>(null)
  const [compare, setCompare] = useState(false)
  const [preview, setPreview] = useState<Delivery | null>(null)
  const save = useMutation({
    mutationFn: ({ url, data }: Action) => request(url, delivery, undefined, { method: 'POST', data }),
    onSuccess: async () => {
      await Promise.all([cache.invalidateQueries({ queryKey: [path] }), cache.invalidateQueries({ queryKey: [timelinePath] })])
      setPrevious(null)
      setFilter('')
      setSearch('')
      setSprintId('')
    },
  })
  if (query.isError || backlog.isError) return <p role="alert">Impossible de charger les livrables ou les sprints.</p>
  if (!query.data || !backlog.data) return <p>Chargement…</p>
  const items = query.data
  const sprints = backlog.data.closedSprints
  const pending = items.filter(item => item.status === 'EN_ATTENTE')
  const visible = items.filter(item => (!filter || state(item) === filter) && (!sprintId || item.sprintId === sprintId)
    && [item.version, item.description, item.submittedBy, item.filename, item.link].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const name = (id: string) => items.find(d => d.id === id)?.version
  const sprint = (id: string) => sprints.find(s => s.id === id)?.goal ?? 'Sprint clôturé'
  return <section className="deliverables">
    {items.length > 0 && <Distribution title="Suivi des versions" entries={[
      { label: 'Validées', value: items.filter(d => d.status === 'VALIDE' && !d.publishedAt).length },
      { label: 'En attente', value: pending.length },
      { label: 'Rejetées', value: items.filter(d => d.status === 'REJETE').length },
      { label: 'Publiées', value: items.filter(d => d.publishedAt).length },
    ]} />}
    {dev && <details open={!!previous || !items.length}>
      <summary>Soumettre un livrable</summary>
      {sprints.length ? <Submission key={previous?.id ?? 'new'} previous={previous} sprints={sprints} busy={save.isPending}
        cancel={() => setPrevious(null)} submit={data => save.mutate({ url: path, data })} />
        : <p>Clôturez un sprint pour soumettre une version.</p>}
    </details>}
    {save.isError && <p role="alert">{save.error.message}</p>}
    <div className="delivery-toolbar">
      <button aria-pressed={filter === 'En attente de validation'} onClick={() => {
        setFilter(filter === 'En attente de validation' ? '' : 'En attente de validation')
        setSearch('')
        setSprintId('')
      }}>File de validation ({pending.length})</button>
      <input aria-label="Rechercher une version" type="search" value={search} placeholder="Version, auteur, fichier…" onChange={e => setSearch(e.target.value)} />
      <select aria-label="Filtrer par état" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="">Tous les états</option>
        {['En attente de validation', 'Validé', 'Rejeté', 'Publié'].map(label => <option key={label}>{label}</option>)}
      </select>
      <select aria-label="Filtrer par sprint" value={sprintId} onChange={e => setSprintId(e.target.value)}>
        <option value="">Tous les sprints</option>
        {sprints.map(s => <option key={s.id} value={s.id}>{s.goal}</option>)}
      </select>
      <button onClick={() => { setSearch(''); setSprintId(''); setFilter('') }}>Réinitialiser</button>
      {items.length >= 2 && <button onClick={() => setCompare(true)}>Comparer les versions</button>}
    </div>
    {!visible.length && <p>{items.length ? 'Aucun livrable dans cette sélection.' : 'Aucun livrable soumis.'}</p>}
    {visible.map(item => {
      const replacement = items.find(d => d.previousId === item.id)
      const url = '/deliverables/' + item.id
      return <article className="delivery-card" key={item.id}>
        <div className="delivery-toolbar"><h2>Version {item.version}</h2>
          <span className={'delivery-status ' + item.status}>{state(item)}</span>
        </div>
        <p>{item.description}</p>
        <p>{sprint(item.sprintId)}</p>
        {item.previousId && <p>Nouvelle soumission après le rejet de la version {name(item.previousId)}</p>}
        {replacement && <p>Remplacée par la version {replacement.version}</p>}
        <div className="delivery-toolbar">
          {item.link && <a href={item.link} target="_blank" rel="noopener noreferrer">Ouvrir le lien · {item.link}</a>}
          {item.filename && <button onClick={() => setPreview(item)}>Aperçu et téléchargement · {item.filename}</button>}
        </div>
        <p>Soumis par {item.submittedBy}{item.approvedBy && (item.status === 'REJETE' ? ' · Rejeté par ' : ' · Validé par ') + item.approvedBy}</p>
        {item.rejectionReason && <p>Motif · {item.rejectionReason}</p>}
        <ol className="delivery-timeline">
          <li>Soumission · {date(item.submittedAt)} · {item.submittedBy}</li>
          {item.approvedAt && <li>{item.status === 'REJETE' ? 'Rejet' : 'Validation'} · {date(item.approvedAt)} · {item.approvedBy}</li>}
          {item.publishedAt && <li>Publication · {date(item.publishedAt)} · {item.publishedBy}
            {item.milestoneTitle && ' · Jalon atteint · ' + item.milestoneTitle}</li>}
        </ol>
        {dev && item.status === 'REJETE' && !replacement &&
          <button onClick={() => { save.reset(); setPrevious(item); window.scrollTo({ top: 0 }) }}>Soumettre une correction</button>}
        {po && item.status === 'EN_ATTENTE' && <>
          <details><summary>Rejeter la version</summary>
            <form onSubmit={e => {
              e.preventDefault()
              save.mutate({ url: url + '/reject', data: Object.fromEntries(new FormData(e.currentTarget)) })
            }}>
              <Field label="Motif du rejet" required name="reason" maxLength={1000} />
              <button disabled={save.isPending}>Confirmer le rejet</button>
            </form>
          </details>
          <button disabled={save.isPending} onClick={() => save.mutate({ url: url + '/approve' })}>Valider la version {item.version}</button>
        </>}
        {po && item.status === 'VALIDE' && !item.publishedAt && <details><summary>Publier la version</summary>
          {milestones.isError && <p role="alert">Jalons indisponibles.</p>}
          <form onSubmit={e => {
            e.preventDefault()
            const milestoneId = new FormData(e.currentTarget).get('milestoneId')
            save.mutate({ url: url + '/publish', data: { milestoneId: milestoneId || null } })
          }}>
            <label>Jalon à atteindre lors de la publication<select name="milestoneId">
              <option value="">Sans jalon</option>
              {milestones.data?.milestones.map((m: Milestone) => <option key={m.id} value={m.id}>{m.title} · {m.dueDate}</option>)}
            </select></label>
            <button disabled={save.isPending || milestones.isPending}>Confirmer la publication</button>
          </form>
        </details>}
      </article>
    })}
    {compare && <Compare items={items} sprint={sprint} close={() => setCompare(false)} />}
    {preview && <Preview item={preview} close={() => setPreview(null)} />}
  </section>
}

function Submission({ previous, sprints, busy, submit, cancel }: {
  previous: Delivery | null; sprints: SprintDetails[]; busy: boolean; submit: (data: object) => void; cancel: () => void
}) {
  const [problem, setProblem] = useState('')
  const [loading, setLoading] = useState(false)
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const file = fields.get('file')
    const link = String(fields.get('link')).trim()
    if (file instanceof File && file.size && link) return setProblem('Sélectionnez un fichier ou indiquez un lien.')
    if (file instanceof File && file.size > 5 * 1024 * 1024) return setProblem('Le fichier dépasse 5 Mo.')
    setProblem('')
    setLoading(true)
    try {
      const attachment = file instanceof File && file.size ? await encodeFile(file) : undefined
      submit({ sprintId: previous?.sprintId ?? fields.get('sprintId'), previousId: previous?.id,
        version: fields.get('version'), description: fields.get('description'), link, file: attachment })
    } catch {
      setProblem('Lecture du fichier impossible.')
    } finally { setLoading(false) }
  }
  return <form onSubmit={send}>
    {previous ? <p>Correction de la version {previous.version} · {previous.rejectionReason}</p>
      : <label>Sprint<select name="sprintId" required>
        {sprints.map(s => <option key={s.id} value={s.id}>{s.goal} · {s.endDate}</option>)}
      </select></label>}
    <Field label="Version" name="version" maxLength={40} required />
    <Field label="Description" name="description" maxLength={1000} defaultValue={previous?.description} required />
    <Field label="Fichier (PDF, JPG, PNG ou TXT, 5 Mo maximum)" name="file" type="file" accept="application/pdf,image/jpeg,image/png,text/plain" />
    <Field label="Lien du livrable" type="url" name="link" maxLength={2048} />
    {problem && <p role="alert">{problem}</p>}
    <button disabled={busy || loading}>Soumettre</button>
    {previous && <button type="button" onClick={cancel}>Annuler la correction</button>}
  </form>
}

function Preview({ item, close }: { item: Delivery; close: () => void }) {
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const file = useQuery({
    queryKey: ['/deliverables/' + item.id, 'file'],
    queryFn: ({ signal }) => request('/deliverables/' + item.id + '/file', attachment, signal),
    gcTime: 0,
  })
  useEffect(() => {
    if (!file.data) return
    const blob = fileBlob(file.data)
    const objectUrl = URL.createObjectURL(blob)
    setUrl(objectUrl)
    if (blob.type === 'text/plain') blob.text().then(setText)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file.data])
  return <dialog className="project-dialog delivery-preview" ref={show} onCancel={close} aria-label="Aperçu du livrable">
    <h2>{item.filename}</h2>
    {file.isError && <p role="alert">Fichier indisponible.</p>}
    {file.isPending && <p>Chargement…</p>}
    {url && <>
      {file.data?.contentType === 'text/plain' ? <pre>{text}</pre> : file.data?.contentType === 'application/pdf'
        ? <iframe title="Aperçu PDF" src={url} /> : <img src={url} alt={item.filename ?? ''} />}
      <a href={url} download={item.filename ?? ''}>Télécharger</a>
    </>}
    <button onClick={close}>Fermer</button>
  </dialog>
}

function Compare({ items, sprint, close }: { items: Delivery[]; sprint: (id: string) => string; close: () => void }) {
  const [left, setLeft] = useState(items[1].id)
  const [right, setRight] = useState(items[0].id)
  const pair = [left, right].map(id => items.find(item => item.id === id)!)
  const rows = [
    ['Sprint', ...pair.map(d => sprint(d.sprintId))], ['Description', ...pair.map(d => d.description)],
    ['Statut', ...pair.map(state)], ['Auteur', ...pair.map(d => d.submittedBy)],
    ['Soumission', ...pair.map(d => date(d.submittedAt))],
    ['Document', ...pair.map(d => d.filename ? d.filename + ' · ' + d.byteSize + ' octets' : d.link || '—')],
    ['Décision', ...pair.map(d => d.rejectionReason || d.approvedBy || '—')],
    ['Jalon', ...pair.map(d => d.milestoneTitle || '—')],
  ]
  return <dialog ref={show} className="project-dialog comparison-dialog" aria-label="Comparer les versions" onCancel={close}>
    <h2>Comparer les versions</h2>
    <div className="delivery-toolbar">
      {[left, right].map((value, index) => <label key={index}>{index ? 'Version B' : 'Version A'}
        <select value={value} onChange={e => (index ? setRight : setLeft)(e.target.value)}>
          {items.map(d => <option key={d.id} value={d.id} disabled={d.id === (index ? left : right)}>{d.version}</option>)}
        </select>
      </label>)}
    </div>
    <table><thead><tr><th>Champ</th><th>{pair[0].version}</th><th>{pair[1].version}</th></tr></thead>
      <tbody>{rows.map(([label, a, b]) => <tr key={label} className={a !== b ? 'changed' : ''}>
        <th scope="row">{label}</th><td>{a}</td><td>{b}</td>
      </tr>)}</tbody>
    </table>
    <button onClick={close}>Fermer</button>
  </dialog>
}
