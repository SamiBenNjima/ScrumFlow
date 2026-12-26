import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import routes from '../../contracts/routes.json'
import { auth } from './auth'
import { getProjects } from './api'
import { Backlog } from './Backlog'
import { Reports } from './Reports'
import { Kanban } from './Kanban'
import { Risks } from './Risks'
import { Budget } from './Budget'
import { Resources } from './Resources'
import { Deliverables } from './Deliverables'
import { ProjectSummary } from './ProjectSummary'
import { Team } from './Team'
import { Workspace } from './Workspace'
import { Stakeholders } from './Stakeholders'

const titles = { teams: 'Équipe', stakeholders: 'Parties prenantes', artifacts: 'Backlog',
  kanban: 'Kanban', reporting: 'Rapports', resources: 'Ressources', finance: 'Budget', risks: 'Risques',
  deliverables: 'Livrables', summary: 'Synthèse' }

const captions = {
  summary: 'Suivez le sprint actif, les jalons et les points de vigilance.',
  artifacts: 'Priorisez les stories et préparez le prochain sprint.',
  kanban: 'Visualisez le travail du sprint et repérez les tâches en attente.',
  reporting: 'Comparez les sprints et suivez les points livrés.',
}
const order = ['summary', 'artifacts', 'kanban', 'reporting', 'deliverables', 'teams', 'stakeholders', 'resources', 'finance', 'risks']

export function useSelectedProject() {
  const [params] = useSearchParams()
  const storageKey = 'scrumflow.project.' + auth.subject
  const id = params.get('project') ?? localStorage.getItem(storageKey)
  const projects = useQuery({ queryKey: [routes.planning], queryFn: ({ signal }) => getProjects(signal) })
  const options = projects.data?.filter(p => !p.archived) ?? []
  const project = projects.data?.find(p => p.id === id && (!p.archived || params.has('project')))
    ?? options.find(p => p.name === 'Portail de formation') ?? options[0]
  return { project, projects, storageKey }
}

export function ProjectSection({ section }: { section: keyof typeof titles }) {
  const { project, projects, storageKey } = useSelectedProject()
  useEffect(() => {
    if (project && !project.archived) localStorage.setItem(storageKey, project.id)
  }, [project, storageKey])
  return <>
    {projects.isPending && <p>Chargement…</p>}
    {projects.isError && <p role="alert">Impossible de charger les projets.</p>}
    {projects.data?.length === 0 && <p>Aucun projet.</p>}
    {section === 'teams' && <Workspace />}
    {project && <>
      <div className="project-context">
        <div><small>{project.name} / {String(order.indexOf(section) + 1).padStart(2, '0')}</small>
          <h1>{titles[section]}</h1>
          {section in captions && <p>{captions[section as keyof typeof captions]}</p>}
        </div>
        <span>{project.archived ? 'Archivé' : project.status === 'ACTIF' ? 'Projet actif' : project.status === 'TERMINE' ? 'Terminé' : 'Initialisé'}</span>
      </div>
      {section === 'teams' && <Team key={project.id} projectId={project.id} archived={project.archived} path={routes.teams + '/' + project.teamId} />}
      {section === 'stakeholders' && <Stakeholders key={project.id} projectId={project.id} archived={project.archived} />}
      {section === 'artifacts' && <Backlog teamId={project.teamId} key={project.id} projectId={project.id} active={!project.archived && project.status === 'ACTIF'} />}
      {section === 'kanban' && <Kanban key={project.id} teamId={project.teamId} projectId={project.id}
        active={!project.archived && project.status === 'ACTIF'} />}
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
