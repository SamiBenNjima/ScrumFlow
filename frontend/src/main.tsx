import './style.css'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useSearchParams } from 'react-router-dom'
import { Projects } from './Projects'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { auth, logout } from './auth'
import { PendingResult } from './api'
import { ProjectSection } from './ProjectSection'

const root = createRoot(document.getElementById('root')!)
const queryClient = new QueryClient({ defaultOptions: { queries: {
  retry: (count, error) => error instanceof PendingResult && count < 10,
  retryDelay: 1000,
} } })
const role = () => ['PO', 'SM', 'DEV'].find(name => auth.hasRealmRole(name))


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
