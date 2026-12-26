import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { auth } from './auth'
import { getProjects, request } from './api'
import { Backlog } from './Backlog'
import { Reports } from './Reports'
import { Kanban } from './Kanban'
import { Risks } from './Risks'
import { Budget } from './Budget'
import { Resources } from './Resources'
import { Deliverables } from './Deliverables'
import { ProjectSummary } from './ProjectSummary'
import { team as teamSummary } from './Workspace'
import { Cover } from './Projects'
import { Team } from './Team'
import { Workspace } from './Workspace'
import { Stakeholders } from './Stakeholders'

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
    {section === 'teams' && <Workspace />}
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
      {section === 'teams' && <Team key={project.id} projectId={project.id} archived={project.archived} path={routes.teams + '/' + project.teamId} />}
      {section === 'stakeholders' && <Stakeholders key={project.id} projectId={project.id} archived={project.archived} />}
      {section === 'artifacts' && <Backlog teamId={project.teamId} key={project.id} projectId={project.id} active={!project.archived && project.status === 'ACTIF'} />}
      {section === 'kanban' && <Kanban key={project.id} teamId={project.teamId} projectId={project.id} />}
      {section === 'reporting' && <Reports key={project.id} projectId={project.id} projectName={project.name} archived={project.archived} />}
      {section === 'resources' && <Resources key={project.id} projectId={project.id} archived={project.archived} />}
      {section === 'finance' && <Budget key={project.id} projectId={project.id} projectName={project.name} archived={project.archived} />}
      {section === 'risks' && <Risks key={project.id} projectId={project.id} teamId={project.teamId} archived={project.archived} />}
      {section === 'deliverables' && <Deliverables key={project.id} projectId={project.id} archived={project.archived} />}
      {section === 'summary' && <ProjectSummary key={project.id} projectId={project.id}
        active={project.status === 'ACTIF' && !project.archived} />}
    </>}
  </>
}
