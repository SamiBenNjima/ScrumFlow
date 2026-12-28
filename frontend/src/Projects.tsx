import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { project, getProjects, request } from './api'
import { auth } from './auth'
import { useAccount } from './accountApi'
import { team } from './Workspace'
import { Field } from './Field'
import routes from '../../contracts/routes.json'
import './projects.css'

type Project = z.infer<typeof project>
type Team = z.infer<typeof team>
const statuses = { ACTIF: 'Actif', INITIALISE: 'Initialisé', TERMINE: 'Terminé' }
const date = (value: string) => new Date(value).toLocaleDateString('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' })
const projectKey = [routes.planning]
const normalized = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function Cover({ item }: { item: Project }) {
  const index = parseInt(item.id.slice(0, 8), 16) % 4
  return <div className={'project-cover cover-' + index}>
    {item.cover && <img src={item.cover} alt="" />}
    <span className="project-badge">{item.archived ? 'Archivé' : statuses[item.status]}</span>
  </div>
}

export async function compress(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error('Choisissez une image JPG, PNG ou WebP de 8 Mo maximum.')
  }
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = 800
  canvas.height = 400
  const context = canvas.getContext('2d')!
  const scale = Math.max(canvas.width / bitmap.width, canvas.height / bitmap.height)
  const width = bitmap.width * scale
  const height = bitmap.height * scale
  context.drawImage(bitmap, (800 - width) / 2, (400 - height) / 2, width, height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.82)
}

function Editor({ item, teams, close }: { item?: Project; teams: Team[]; close: () => void }) {
  const cache = useQueryClient()
  const [cover, setCover] = useState(item?.cover ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = useMutation({
    mutationFn: (data: object) => request(item ? routes.planning + '/' + item.id : routes.planning,
      project, undefined, { method: item ? 'PATCH' : 'POST', data }),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: projectKey })
      close()
    },
  })
  async function upload(file?: File) {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      setCover(await compress(file))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Image illisible.')
    } finally {
      setBusy(false)
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    save.mutate({ ...fields, cover, startDate: fields.startDate || null, endDate: fields.endDate || null })
  }
  return <dialog className="project-dialog" ref={node => { if (node && !node.open) node.showModal() }}
    onCancel={close} aria-label={item ? 'Modifier le projet' : 'Créer un projet'}>
    <h2>{item ? 'Modifier le projet' : 'Créer un projet'}</h2>
    <form onSubmit={submit}>
      <Field label="Nom du projet" name="name" defaultValue={item?.name} required maxLength={120} />
      <Field label="Sous-titre" name="subtitle" defaultValue={item?.subtitle} maxLength={150} />
      <label>Description du projet<textarea name="description" rows={3} defaultValue={item?.description} maxLength={2000} /></label>
      <label>Équipe<select name="teamId" required defaultValue={item?.teamId}>
        {teams.map(t => <option value={t.id} key={t.id}>{t.name}</option>)}
      </select></label>
      <div className="dates">
        <Field label="Début" type="date" name="startDate" defaultValue={item?.startDate ?? ''} />
        <Field label="Échéance" type="date" name="endDate" defaultValue={item?.endDate ?? ''} />
      </div>
      <Field label="Image de couverture" type="file" accept="image/jpeg,image/webp,image/png"
        disabled={busy} onChange={event => upload(event.target.files?.[0])} />
      {cover && <><img className="preview" src={cover} alt="Aperçu de la couverture" />
        <button type="button" onClick={() => setCover(null)}>Utiliser la couverture par défaut</button></>}
      {error && <p role="alert">{error}</p>}
      {save.isError && <p role="alert">{save.error.message}</p>}
      <div className="project-actions">
        <button type="button" onClick={close}>Annuler</button>
        <button className="primary" disabled={busy || save.isPending || !teams.length}>
          {item ? 'Enregistrer' : 'Créer le projet'}
        </button>
      </div>
    </form>
  </dialog>
}

export function Projects() {
  const section = useLocation().state?.section
  const destination = ['summary', 'teams', 'stakeholders', 'artifacts', 'kanban', 'reporting', 'resources', 'finance', 'risks', 'deliverables']
    .includes(section) ? section : 'summary'
  const cache = useQueryClient()
  const query = useQuery({ queryKey: projectKey, queryFn: ({ signal }) => getProjects(signal) })
  const teams = useQuery({ queryKey: [routes.teams], queryFn: ({ signal }) => request(routes.teams, z.array(team), signal) })
  const [filter, setFilter] = useState('')
  const [status, setStatus] = useState('')
  const [teamId, setTeamId] = useState('')
  const [sort, setSort] = useState('name')
  const [editor, setEditor] = useState<Project | 'new' | null>(null)
  const account = useAccount()
  const manage = auth.hasRealmRole('PO') && account.data?.fullAccess
  const group = new Map(teams.data?.map(t => [t.id, t]))
  const state = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      request(routes.planning + '/' + id + '/state', project, undefined, { method: 'PATCH', data: { action } }),
    onSuccess: () => cache.invalidateQueries({ queryKey: projectKey }),
  })
  const visible = (query.data ?? []).filter(p =>
    (status === 'ARCHIVE' ? p.archived : !p.archived && (!status || p.status === status))
    && (!teamId || p.teamId === teamId)
    && normalized([p.name, p.subtitle, p.description, group.get(p.teamId)?.name].join(' ')).includes(normalized(filter.trim())))
  visible.sort((a, b) => {
    if (sort === 'date') return (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999')
    if (sort === 'activity') return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
    return a.name.localeCompare(b.name, 'fr')
  })
  return <>
    <div className="projects-title">
      <h1>Projets <span>{visible.length}</span></h1>
      {manage && <button className="primary" onClick={() => setEditor('new')}>+ Créer un projet</button>}
    </div>
    <div className="project-filters">
      <input type="search" aria-label="Rechercher un projet" placeholder="Rechercher un projet" value={filter}
        onChange={e => setFilter(e.target.value)} />
      <select aria-label="Statut" value={status} onChange={e => setStatus(e.target.value)}>
        <option value="">Tous les statuts</option>
        {Object.entries(statuses).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        <option value="ARCHIVE">Archivés</option>
      </select>
      <select aria-label="Équipe" value={teamId} onChange={e => setTeamId(e.target.value)}>
        <option value="">Toutes les équipes</option>
        {teams.data?.map(t => <option value={t.id} key={t.id}>{t.name}</option>)}
      </select>
      <select aria-label="Trier par" value={sort} onChange={e => setSort(e.target.value)}>
        <option value="name">Nom</option><option value="date">Échéance</option>
        <option value="activity">Dernière activité Scrum</option>
      </select>
      <button onClick={() => { setFilter(''); setStatus(''); setTeamId(''); setSort('name') }}>Réinitialiser</button>
    </div>
    {query.isPending && <p>Chargement…</p>}
    {query.isError && <p role="alert">Impossible de charger les projets.</p>}
    {teams.isError && <p role="alert">Équipes indisponibles.</p>}
    {state.isError && <p role="alert">{state.error.message}</p>}
    {query.isSuccess && visible.length === 0 && <p>Aucun projet pour cette sélection.</p>}
    <div className="project-grid">
      {visible.map(item => {
        const team = group.get(item.teamId)
        const percent = item.totalPoints ? Math.round(100 * (item.donePoints ?? 0) / item.totalPoints) : 0
        const action = (value: string) => {
          if (value === 'RESTAURER' || window.confirm(value === 'TERMINER'
            ? 'Terminer ce projet ? La planification sera verrouillée.' : 'Archiver ce projet ?')) {
            state.mutate({ id: item.id, action: value })
          }
        }
        return <article key={item.id} className="project-card">
          <Link to={'/' + destination + '?project=' + item.id} aria-label={(destination === 'summary' ? 'Voir la synthèse de ' : 'Ouvrir ') + item.name}>
            <Cover item={item} />
            <div className="card-content">
              <h2>{item.name}</h2>
              <strong>{item.subtitle || team?.name || 'Projet Scrum'}</strong>
              <p>{item.description}</p>
              <div className="progress-label"><span>Avancement</span><b>{item.totalPoints ? percent + ' %' : '—'}</b></div>
              <progress aria-label="Points livrés" value={percent} max={100} />
              <div className="card-meta">{item.deadline ? 'Échéance · ' + date(item.deadline) : 'Échéance à définir'}</div>
              <div className="card-meta" title={team?.members ?? ''}>{team?.members || 'Aucun membre renseigné'}</div>
            </div>
          </Link>
          {manage && <div className="project-actions">
            {!item.archived && item.status !== 'TERMINE' && <>
              <button onClick={() => setEditor(item)}>Modifier</button>
              <button disabled={state.isPending} onClick={() => action('TERMINER')}>Terminer</button>
            </>}
            <button disabled={state.isPending} onClick={() => action(item.archived ? 'RESTAURER' : 'ARCHIVER')}>
              {item.archived ? 'Restaurer' : 'Archiver'}
            </button>
          </div>}
        </article>
      })}
    </div>
    {editor && <Editor item={editor === 'new' ? undefined : editor} teams={teams.data ?? []} close={() => setEditor(null)} />}
  </>
}
