import './style.css'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useSearchParams } from 'react-router-dom'
import { Projects } from './Projects'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { auth, logout } from './auth'
import { PendingResult } from './api'
import { ProjectSection } from './ProjectSection'
import { useAccount } from './account'
import { Account, Notifications } from './Account'

const root = createRoot(document.getElementById('root')!)
const queryClient = new QueryClient({ defaultOptions: { queries: {
  retry: (count, error) => error instanceof PendingResult && count < 10,
  retryDelay: 1000,
} } })
const role = () => ['PO', 'SM', 'DEV'].find(name => auth.hasRealmRole(name))


function Navigation() {
  const [params] = useSearchParams()
  const selected = params.get('project')
  const english = useAccount().data?.profile.language === 'en'
  const links = english ? {
    planning: 'Projects', summary: 'Overview', teams: 'Team', stakeholders: 'Stakeholders',
    artifacts: 'Backlog', kanban: 'Kanban', reporting: 'Reports', resources: 'Resources',
    finance: 'Budget', risks: 'Risks', deliverables: 'Deliverables', identity: 'My account',
  } : {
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
      <header>
        <strong>ScrumFlow</strong>
        <span>{auth.tokenParsed?.preferred_username} · {role()}</span>
        {profile.notifications && <Notifications account={account.data} />}
        <button onClick={logout}>{profile.language === 'en' ? 'Sign out' : 'Déconnexion'}</button>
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
