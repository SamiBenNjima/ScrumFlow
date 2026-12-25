import './style.css'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useSearchParams } from 'react-router-dom'
import { Workspace } from './Workspace'
import { Distribution } from './Analytics'
import routes from '../../contracts/routes.json'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { auth, logout } from './auth'
import { getProjects, PendingResult } from './api'
import { ProjectSection } from './ProjectSection'

const root = createRoot(document.getElementById('root')!)
const queryClient = new QueryClient({ defaultOptions: { queries: {
  retry: (count, error) => error instanceof PendingResult && count < 10,
  retryDelay: 1000,
} } })
const role = () => ['PO', 'SM', 'DEV'].find(name => auth.hasRealmRole(name))

function Projects() {
  const query = useQuery({
    queryKey: [routes.planning],
    queryFn: ({ signal }) => getProjects(signal),
  })
  return (
    <>
      <h1>Projets</h1>
      {query.data && query.data.length > 0 && <Distribution title="Portefeuille de projets" entries={[
        { label: 'Actifs', value: query.data.filter(p => p.status === 'ACTIF').length },
        { label: 'Initialisés', value: query.data.filter(p => p.status === 'INITIALISE').length },
        { label: 'Terminés', value: query.data.filter(p => p.status === 'TERMINE').length },
      ]} />}
      <Workspace />
      {query.isPending && <p role="status">Chargement…</p>}
      {query.isError && <div role="alert">Lecture impossible. <button onClick={() => query.refetch()}>Réessayer</button></div>}
      {query.data?.length === 0 && <p>Aucun projet.</p>}
      {query.data?.map(project => (
        <article key={project.id}>
          <span className="status">{{ ACTIF: 'Actif', INITIALISE: 'Initialisé', TERMINE: 'Terminé' }[project.status]}</span>
          <h2>{project.name}</h2>
          <p>{project.description}</p>
          <Link className="summary-link" to={'/summary?project=' + project.id}>Voir la synthèse</Link>
        </article>
      ))}
    </>
  )
}

function Navigation() {
  const [params] = useSearchParams()
  const selected = params.get('project')
  const links = {
    planning: 'Projets', summary: 'Synthèse', teams: 'Équipe', stakeholders: 'Parties prenantes',
    artifacts: 'Backlog', kanban: 'Kanban', reporting: 'Rapports', resources: 'Ressources',
    finance: 'Budget', risks: 'Risques', deliverables: 'Livrables', identity: 'Mon compte',
  }
  return <nav aria-label="Domaines">
    {Object.entries(links).map(([key, label]) =>
      <NavLink key={key} to={{ pathname: '/' + key, search: selected ? '?project=' + selected : '' }}>{label}</NavLink>)}
  </nav>
}

function App() {
  return (
    <BrowserRouter>
      <header>
        <strong>ScrumFlow</strong>
        <span>{auth.tokenParsed?.preferred_username} · {role()}</span>
        <button onClick={logout}>Déconnexion</button>
      </header>
      <div className="layout">
        <Navigation />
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
            <Route path="/identity" element={<><h1>Mon compte</h1>
              <article>
                <h2>{auth.tokenParsed?.name}</h2>
                <p>{auth.tokenParsed?.preferred_username} · {role()}</p>
                <p>{auth.tokenParsed?.email}</p>
                <button onClick={() => auth.accountManagement()}>Gérer mon profil et mon mot de passe</button>
              </article></>} />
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
