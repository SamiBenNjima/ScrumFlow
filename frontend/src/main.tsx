import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { auth, logout } from './auth'
import { getProjects } from './api'
import { previews } from './demo'
import { ProjectSection } from './ProjectSection'
import './style.css'

const root = createRoot(document.getElementById('root')!)
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const role = () => ['PO', 'SM', 'DEV'].find(name => auth.hasRealmRole(name))

function Projects() {
  const query = useQuery({
    queryKey: ['projects'],
    queryFn: ({ signal }) => getProjects(signal),
  })
  return (
    <>
      <h1>Projets</h1>
      {query.isPending && <p role="status">Chargement…</p>}
      {query.isError && <div role="alert">Lecture impossible. <button onClick={() => query.refetch()}>Réessayer</button></div>}
      {query.data?.length === 0 && <p>Aucun projet.</p>}
      {query.data?.map(project => (
        <article key={project.id}>
          <span className="status">{{ ACTIF: 'Actif', INITIALISE: 'Initialisé', TERMINE: 'Terminé' }[project.status]}</span>
          <h2>{project.name}</h2>
          <p>{project.description}</p>
        </article>
      ))}
    </>
  )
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
        <nav aria-label="Domaines">
          <NavLink to="/planning">Projets</NavLink>
          <NavLink to="/teams">Équipe</NavLink>
          <NavLink to="/stakeholders">Parties prenantes</NavLink>
          <NavLink to="/artifacts">Backlog</NavLink>
          <NavLink to="/kanban">Kanban</NavLink>
          <NavLink to="/reporting">Rapports</NavLink>
          <NavLink to="/resources">Ressources</NavLink>
          <NavLink to="/finance">Budget</NavLink>
          <NavLink to="/risks">Risques</NavLink>
          {Object.entries(previews).map(([key, item]) =>
            <NavLink key={key} to={'/' + key}>{item.title}</NavLink>)}
          <NavLink to="/identity">Mon compte</NavLink>
        </nav>
        <main>
          <Routes>
            <Route path="/planning" element={<Projects />} />
            <Route path="/teams" element={<ProjectSection section="teams" />} />
            <Route path="/stakeholders" element={<ProjectSection section="stakeholders" />} />
            <Route path="/artifacts" element={<ProjectSection section="artifacts" />} />
            <Route path="/kanban" element={<ProjectSection section="kanban" />} />
            <Route path="/reporting" element={<ProjectSection section="reporting" />} />
            <Route path="/resources" element={<ProjectSection section="resources" />} />
            <Route path="/finance" element={<ProjectSection section="finance" />} />
            <Route path="/risks" element={<ProjectSection section="risks" />} />
            <Route path="/identity" element={<><h1>Mon compte</h1>
              <article>{auth.tokenParsed?.preferred_username} · {role()}</article></>} />
            {Object.entries(previews).map(([key, item]) =>
              <Route key={key} path={'/' + key} element={<>
                <h1>{item.title}</h1>
                <article><small>Données simulées</small><h2>{item.label}</h2><p>{item.value}</p></article>
              </>} />)}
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
