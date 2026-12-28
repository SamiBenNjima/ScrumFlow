import './style.css'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { Projects } from './Projects'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { auth, logout } from './auth'
import { PendingResult, request } from './api'
import { team } from './Workspace'
import { z } from 'zod'
import { ProjectSection, useSelectedProject } from './ProjectSection'
import { useAccount } from './accountApi'
import { Account, Notifications } from './Account'
import './design.css'

const root = createRoot(document.getElementById('root')!)
const queryClient = new QueryClient({ defaultOptions: { queries: {
  retry: (count, error) => error instanceof PendingResult && count < 10,
  retryDelay: 1000,
} } })
const role = () => ['PO', 'SM', 'DEV'].find(name => auth.hasRealmRole(name))


function Navigation({ account }: { account: NonNullable<ReturnType<typeof useAccount>['data']> }) {
  const section = useLocation().pathname.slice(1)
  const { project } = useSelectedProject()
  const teams = useQuery({ queryKey: ['/teams'], queryFn: ({signal}) => request('/teams', z.array(team), signal) })
  const teamName = teams.data?.find(t => t.id === project?.teamId)?.name
  const english = account.profile.language === 'en'
  const links = english ? {
    planning: 'Projects', summary: 'Overview', teams: 'Team', stakeholders: 'Stakeholders',
    artifacts: 'Backlog', kanban: 'Kanban', reporting: 'Reports', resources: 'Resources',
    finance: 'Budget', risks: 'Risks', deliverables: 'Deliverables', identity: 'My account',
  } : {
    planning: 'Projets', summary: 'Synthèse', teams: 'Équipe', stakeholders: 'Parties prenantes',
    artifacts: 'Backlog', kanban: 'Kanban', reporting: 'Rapports', resources: 'Ressources',
    finance: 'Budget', risks: 'Risques', deliverables: 'Livrables', identity: 'Mon compte',
  }
  const icons: Record<string, string> = {
    planning: 'folder1', summary: 'home', artifacts: 'list', kanban: 'board', reporting: 'chart',
    deliverables: 'deliver', teams: 'users', stakeholders: 'stake', resources: 'book', finance: 'wallet', risks: 'risk', identity: 'stake1',
  }
  const groups = [
    [english ? 'Project' : 'Espace projet', 'planning', 'summary'],
    [english ? 'Sprint and delivery' : 'Sprint & livraison', 'artifacts', 'kanban', 'reporting', 'deliverables'],
    [english ? 'Management' : 'Pilotage', 'teams', 'stakeholders', 'resources', 'finance', 'risks'],
    ['', 'identity'],
  ]
  const activeIcon = ({summary: 'home', artifacts: 'list1', kanban: 'board2', reporting: 'chart3'} as Record<string, string>)[section]
  return <>
    <nav aria-label="Domaines">
      <strong className="brand"><img src="/scrumflow/logo.svg" alt="" />ScrumFlow</strong>
      {project && <Link className="project-switch" to="/planning" state={{ section }} aria-label="Changer de projet">
        <img src="/scrumflow/folder.svg" alt="" />
        <span>{project.name}<small>{teamName && 'Équipe ' + teamName}</small></span>
        <img src="/scrumflow/down.svg" alt="" />
      </Link>}
      {groups.map(([label, ...keys]) => <div className="nav-set" key={label}>
        {label && <small>{label}</small>}
        {keys.map(key => <NavLink key={key} to={{ pathname: '/' + key, search: project ? '?project=' + project.id : '' }}>
          <img src={'/scrumflow/' + (section === key && activeIcon ? activeIcon : icons[key]) + '.svg'} alt="" />
          {links[key as keyof typeof links]}
          {key === 'identity' && <img src="/scrumflow/chev.svg" alt="" />}
        </NavLink>)}
      </div>)}
    </nav>
    <header>
      <span>{links.planning}</span>
      {project && section !== 'planning' && <><img src="/scrumflow/chev1.svg" alt="" /><b>{project.name}</b></>}
      {account.profile.notifications && <Notifications account={account} id={project?.id} />}
      <details className="role-menu">
        <summary aria-label={auth.tokenParsed?.preferred_username + ' · ' + role()}>{role()}</summary>
        <div><span>{auth.tokenParsed?.preferred_username} · {role()}</span>
          <button onClick={logout}>{english ? 'Sign out' : 'Déconnexion'}</button></div>
      </details>
    </header>
  </>
}

function App() {
  const account = useAccount()
  if (account.isError) return <article><p role="alert">{account.error.message}</p>
    <button onClick={logout}>Déconnexion</button></article>
  if (!account.data) return <p>Chargement…</p>
  const { profile } = account.data
  document.documentElement.lang = profile.language
  document.documentElement.dataset.zone = profile.timezone
  document.documentElement.dataset.theme = profile.theme
  return (
    <BrowserRouter>
      <div className="layout">
        <Navigation account={account.data} />
        <main>
          <Routes>
            <Route path="/planning" element={<Projects />} />
            <Route path="/summary" element={<ProjectSection section="summary" />} />
            <Route path="/deliverables" element={<ProjectSection section="deliverables" />} />
            <Route path="/teams" element={<ProjectSection section="teams" />} />
            <Route path="/stakeholders" element={<ProjectSection section="stakeholders" />} />
            <Route path="/artifacts" element={<ProjectSection section="artifacts" />} />
            <Route path="/kanban" element={<ProjectSection section="kanban" />} />
            <Route path="/reporting" element={<ProjectSection section="reporting" />} />
            <Route path="/resources" element={<ProjectSection section="resources" />} />
            <Route path="/finance" element={<ProjectSection section="finance" />} />
            <Route path="/risks" element={<ProjectSection section="risks" />} />
            <Route path="/identity" element={<Account data={account.data} />} />
            <Route path="*" element={<Navigate to="/planning" replace />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
}

root.render(<p role="status">Connexion à ScrumFlow…</p>)
auth.init({ onLoad: 'login-required', pkceMethod: 'S256', checkLoginIframe: false })
  .then(() => root.render(<QueryClientProvider client={queryClient}><App /></QueryClientProvider>))
  .catch(() => root.render(<p role="alert">Connexion impossible. <button onClick={() => location.reload()}>Réessayer</button></p>))
