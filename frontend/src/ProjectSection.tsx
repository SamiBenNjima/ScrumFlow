import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { auth } from './auth'
import { getProjects, request } from './api'
import { Field } from './Field'
import { Backlog } from './Backlog'
import { Kanban, Reports } from './SprintViews'
import { Resources, Budget, Risks } from './ProjectOperations'
import { Deliverables } from './Deliverables'
import { ProjectSummary } from './ProjectSummary'
import { team as teamSummary } from './Workspace'
import { Cover } from './Projects'
import { Form, useOperation } from './ProjectOperations'
import { Bars, Distribution } from './Analytics'

const titles = { teams: 'Équipe', stakeholders: 'Parties prenantes', artifacts: 'Backlog',
  kanban: 'Kanban', reporting: 'Rapports', resources: 'Ressources', finance: 'Budget', risks: 'Risques',
  deliverables: 'Livrables', summary: 'Synthèse du projet' }

export function ProjectSection({ section }: { section: keyof typeof titles }) {
  const [params, setParams] = useSearchParams()
  const [choosing, setChoosing] = useState(false)
  const [filter, setFilter] = useState('')
  const storageKey = 'scrumflow.project.' + auth.subject
  const id = params.get('project') ?? localStorage.getItem(storageKey)
  const projects = useQuery({ queryKey: [routes.planning], queryFn: ({ signal }) => getProjects(signal) })
  const teams = useQuery({ queryKey: [routes.teams], queryFn: ({ signal }) => request(routes.teams, z.array(teamSummary), signal) })
  const options = projects.data?.filter(p => !p.archived) ?? []
  const project = projects.data?.find(p => p.id === id && (!p.archived || params.has('project')))
    ?? options.find(p => p.name === 'Portail de formation') ?? options[0]
  useEffect(() => {
    if (project && !project.archived) localStorage.setItem(storageKey, project.id)
  }, [project, storageKey])
  const teamName = teams.data?.find(t => t.id === project?.teamId)?.name
  return <>
    {projects.isPending && <p>Chargement…</p>}
    {projects.isError && <p role="alert">Impossible de charger les projets.</p>}
    {projects.data?.length === 0 && <p>Aucun projet.</p>}
    {project && <>
      <div className="project-context">
        <div><h1>{project.name}</h1>
          <span>{project.archived ? 'Archivé' : project.status === 'ACTIF' ? 'Actif' : project.status === 'TERMINE' ? 'Terminé' : 'Initialisé'}
            {teamName && ' · ' + teamName}</span>
        </div>
        {options.length > 1 && <button onClick={() => { setFilter(''); setChoosing(true) }}>Changer de projet</button>}
      </div>
      <h2 className="section-heading">{titles[section]}</h2>
      {choosing && <dialog className="project-dialog picker" aria-label="Changer de projet" onCancel={() => setChoosing(false)}
        ref={node => { if (node && !node.open) node.showModal() }}>
        <div className="projects-title"><h2>Changer de projet</h2>
          <button onClick={() => setChoosing(false)}>Fermer</button></div>
        <input type="search" aria-label="Rechercher un projet" placeholder="Rechercher un projet"
          value={filter} onChange={e => setFilter(e.target.value)} />
        <div className="project-grid">
          {options.filter(p => p.name.toLowerCase().includes(filter.trim().toLowerCase())).map(p =>
            <button key={p.id} className="project-card" onClick={() => {
              setParams({ project: p.id })
              setChoosing(false)
            }}><Cover item={p} /><strong>{p.name}</strong></button>)}
        </div>
      </dialog>}
      {section === 'teams' && <Team key={project.teamId} path={routes.teams + '/' + project.teamId} />}
      {section === 'stakeholders' && <Stakeholders key={project.id} path={routes.stakeholders.replace('{id}', project.id)} />}
      {section === 'artifacts' && <Backlog key={project.id} projectId={project.id} active={!project.archived && project.status === 'ACTIF'} />}
      {section === 'kanban' && <Kanban key={project.id} projectId={project.id} />}
      {section === 'reporting' && <Reports key={project.id} projectId={project.id} />}
      {section === 'resources' && <Resources key={project.id} projectId={project.id} />}
      {section === 'finance' && <Budget key={project.id} projectId={project.id} />}
      {section === 'risks' && <Risks key={project.id} projectId={project.id} />}
      {section === 'deliverables' && <Deliverables key={project.id} projectId={project.id} />}
      {section === 'summary' && <ProjectSummary key={project.id} projectId={project.id}
        active={project.status === 'ACTIF' && !project.archived} />}
    </>}
  </>
}

const member = z.object({
  userId: z.uuid(), name: z.string(), role: z.string(),
  availabilityPercent: z.number().int().min(0).max(100),
})
const team = z.object({ name: z.string(), members: z.array(member) })

function Team({ path }: { path: string }) {
  const operation = useOperation(path, team, member, path + '/members')
  const { query } = operation
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger l’équipe.</p>
  return <>
    <h2>{query.data.name}</h2>
    {query.data.members.length > 0 && <article>
      <h2>Disponibilité de l’équipe</h2>
      <Bars scale={100} format={value => value + ' %'} entries={query.data.members.map(person => ({
        label: person.name + ' · ' + person.role, value: person.availabilityPercent,
      }))} />
    </article>}
    {auth.hasRealmRole('SM') && <details>
      <summary>Ajouter un membre</summary>
      <Form operation={operation} button="Ajouter le membre">
        <Field label="Nom du membre" name="name" required maxLength={100} />
        <label>Rôle <select name="role"><option value="DEV">Développeur</option>
          <option value="SM">Scrum Master</option><option value="PO">Product Owner</option></select></label>
      </Form>
    </details>}
    {query.data.members.map(person => <Member key={person.userId} person={person} path={path} />)}
  </>
}

function Member({ person, path }: { person: z.infer<typeof member>; path: string }) {
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: (availabilityPercent: number) =>
      request(path + '/members/' + person.userId, member, undefined,
        { method: 'PATCH', data: { availabilityPercent } }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    save.mutate(Number(new FormData(event.currentTarget).get('percent')))
  }
  return <article>
    <h2>{person.name} · {person.role}</h2>
    <p>Disponibilité actuelle · {person.availabilityPercent} %</p>
    {auth.hasRealmRole('SM') && <form onSubmit={submit}>
      <Field key={person.availabilityPercent} name="percent" label={'Disponibilité (%) — ' + person.name}
        type="number" required min={0} max={100} step={1} defaultValue={person.availabilityPercent}
        onChange={() => save.reset()} disabled={save.isPending} />
      <button disabled={save.isPending}>Enregistrer</button>
      {save.isSuccess && <span role="status">Disponibilité enregistrée.</span>}
      {save.isError && <span role="alert">{save.error.message}</span>}
    </form>}
  </article>
}

const level = z.enum(['FAIBLE', 'MOYEN', 'ELEVE'])
const stakeholder = z.object({
  id: z.uuid(), name: z.string(), type: z.enum(['CLIENT', 'SPONSOR']),
  email: z.email(), interest: level, influence: level,
})
const levels = { FAIBLE: 'Faible', MOYEN: 'Moyen', ELEVE: 'Élevé' }

function Stakeholders({ path }: { path: string }) {
  const cache = useQueryClient()
  const query = useQuery({
    queryKey: [path], queryFn: ({ signal }) => request(path, z.array(stakeholder), signal),
  })
  const save = useMutation({
    mutationFn: (data: object) => request(path, stakeholder, undefined, { method: 'POST', data }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    save.mutate(Object.fromEntries(new FormData(form)), { onSuccess: () => form.reset() })
  }
  return <>
    {query.data && query.data.length > 0 && <Distribution title="Composition des parties prenantes" entries={[
      { label: 'Clients', value: query.data.filter(p => p.type === 'CLIENT').length },
      { label: 'Sponsors', value: query.data.filter(p => p.type === 'SPONSOR').length },
    ]} />}
    {auth.hasRealmRole('PO') && <article>
      <h2>Ajouter une partie prenante</h2>
      <form onSubmit={submit} onChange={() => save.reset()}>
        <Field name="name" label="Nom" required maxLength={150} pattern=".*\S.*" />
        <Field name="email" label="E-mail" type="email" required maxLength={254} />
        <label>Type <select name="type"><option value="CLIENT">Client</option>
          <option value="SPONSOR">Sponsor</option></select></label>
        {['interest', 'influence'].map(key => <label key={key}>
          {key === 'interest' ? 'Intérêt' : 'Influence'}
          <select name={key} defaultValue="MOYEN">
            {Object.entries(levels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>)}
        <button disabled={save.isPending}>Ajouter</button>
        {save.isSuccess && <span role="status">Partie prenante ajoutée.</span>}
        {save.isError && <span role="alert">{save.error.message}</span>}
      </form>
    </article>}
    {query.isPending && <p>Chargement…</p>}
    {query.isError && <p role="alert">Impossible de charger les parties prenantes.</p>}
    {query.data?.length === 0 && <p>Aucune partie prenante.</p>}
    {query.data?.map(item => <article key={item.id}>
      <h2>{item.name} · {item.type === 'CLIENT' ? 'Client' : 'Sponsor'}</h2>
      <p>{item.email}</p>
      <p>Intérêt {levels[item.interest]} · Influence {levels[item.influence]}</p>
      {auth.hasRealmRole('PO') && <Classification item={item} path={path} />}
    </article>)}
  </>
}

function Classification({ item, path }: { item: z.infer<typeof stakeholder>; path: string }) {
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: (data: object) => request(path + '/' + item.id, stakeholder, undefined, { method: 'PATCH', data }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  return <details><summary>Modifier la classification</summary>
    <form onSubmit={event => {
      event.preventDefault()
      save.mutate(Object.fromEntries(new FormData(event.currentTarget)))
    }}>
      {(['interest', 'influence'] as const).map(key => <label key={key}>
        {key === 'interest' ? 'Intérêt' : 'Influence'}
        <select name={key} defaultValue={item[key]}>
          {Object.entries(levels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>)}
      <button disabled={save.isPending}>Enregistrer</button>
      {save.isError && <p role="alert">{save.error.message}</p>}
    </form>
  </details>
}
