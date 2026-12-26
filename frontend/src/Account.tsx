import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { auth, logout } from './auth'
import { getProjects, request, project } from './api'
import { administration, instant, type AccountData } from './account'
import { Field } from './Field'
import { compress } from './Projects'
import { risk, critical } from './Risks'
import { deliveries } from './Deliverables'
import './account.css'

type Project = z.infer<typeof project>
type Write = { path: string; method: 'PATCH' | 'POST' | 'DELETE'; data?: object }

export function Notifications({ account }: { account: AccountData }) {
  const [params] = useSearchParams()
  const id = params.get('project') ?? localStorage.getItem('scrumflow.project.' + auth.subject)
  const risks = useQuery({
    queryKey: ['/projects/' + id + '/risks'], enabled: !!id,
    queryFn: ({ signal }) => request('/projects/' + id + '/risks', z.array(risk), signal),
  })
  const releases = useQuery({
    queryKey: ['/projects/' + id + '/deliverables'], enabled: !!id,
    queryFn: ({ signal }) => request('/projects/' + id + '/deliverables', deliveries, signal),
  })
  const count = account.invitations.length + (risks.data?.filter(r => !r.closed && r.score >= critical).length ?? 0)
    + (releases.data?.filter(d => d.status === 'EN_ATTENTE').length ?? 0)
  return <Link className="notice" to={account.invitations.length ? '/identity' : '/summary' + (id ? '?project=' + id : '')}>
    {account.profile.language === 'en' ? 'Alerts' : 'Alertes'} · {count}
  </Link>
}

export function Account({ data }: { data: AccountData }) {
  const cache = useQueryClient()
  const projects = useQuery({ queryKey: ['/projects'], queryFn: ({ signal }) => getProjects(signal) })
  const [avatar, setAvatar] = useState(data.profile.avatar)
  const [problem, setProblem] = useState('')
  const [upload, setUpload] = useState(false)
  const [params] = useSearchParams()
  const selected = params.get('project') ?? localStorage.getItem('scrumflow.project.' + auth.subject)
  const english = data.profile.language === 'en'
  const t = (fr: string, en: string) => english ? en : fr
  const save = useMutation({
    mutationFn: ({ path, method, data }: Write) => request('/account' + path, z.null(), undefined, { method, data }),
    onSuccess: async (_, change) => {
      if (change.path === '/sessions/' + auth.sessionId) return logout()
      await cache.invalidateQueries()
    },
  })
  const profile = data.profile
  const display = auth.tokenParsed?.name || auth.tokenParsed?.preferred_username
  const roles = ['PO', 'SM', 'DEV'].filter(role => auth.hasRealmRole(role))
  const available = projects.data ?? []
  const zones = [...new Set([profile.timezone, 'Africa/Tunis', 'Europe/Paris', 'UTC', ...Intl.supportedValuesOf('timeZone')])]
  return <section className="account">
    <h1>{t('Mon compte', 'My account')}</h1>
    <div className="account-grid">
      <article>
        <div className="account-head">
          {avatar ? <img src={avatar} alt="" /> : <strong>{display?.slice(0, 2).toUpperCase()}</strong>}
          <div><h2>{display}</h2><p>{auth.tokenParsed?.preferred_username} · {roles.join(' / ')}</p>
            <p>{auth.tokenParsed?.email}</p></div>
        </div>
        <form onSubmit={e => {
          e.preventDefault()
          const fields = new FormData(e.currentTarget)
          save.mutate({ path: '', method: 'PATCH', data: {
            avatar, phone: fields.get('phone'), language: fields.get('language'), timezone: fields.get('timezone'),
            theme: fields.get('theme'), notifications: fields.has('notifications'),
          } })
        }}>
          <Field label={t('Avatar', 'Avatar')} type="file" accept="image/jpeg,image/png,image/webp" onChange={async e => {
            const file = e.target.files?.[0]
            if (!file) return
            setUpload(true)
            setProblem('')
            try { setAvatar(await compress(file)) }
            catch { setProblem(t('Image JPG, PNG ou WebP de 8 Mo maximum.', 'Choose a JPG, PNG or WebP up to 8 MB.')) }
            finally { setUpload(false) }
          }} />
          {avatar && <button type="button" onClick={() => setAvatar(null)}>{t('Retirer l’avatar', 'Remove avatar')}</button>}
          <Field name="phone" label={t('Téléphone', 'Phone')} type="tel" maxLength={30} defaultValue={profile.phone} />
          <label>{t('Langue du compte et du menu', 'Account and menu language')}<select name="language" defaultValue={profile.language}>
            <option value="fr">Français</option><option value="en">English</option>
          </select></label>
          <label>{t('Fuseau horaire', 'Time zone')}<select name="timezone" defaultValue={profile.timezone}>
            {zones.map(zone => <option key={zone}>{zone}</option>)}
          </select></label>
          <label>{t('Thème', 'Theme')}<select name="theme" defaultValue={profile.theme}>
            <option value="light">{t('Clair', 'Light')}</option><option value="dark">{t('Sombre', 'Dark')}</option>
          </select></label>
          <label className="account-check"><input name="notifications" type="checkbox" defaultChecked={profile.notifications} />
            {t('Afficher les alertes dans la barre de navigation', 'Show alerts in the navigation bar')}</label>
          <button disabled={upload || save.isPending}>{t('Enregistrer mes préférences', 'Save preferences')}</button>
          {problem && <p role="alert">{problem}</p>}
          {save.isSuccess && save.variables.path === '' && <p role="status">{t('Préférences enregistrées.', 'Preferences saved.')}</p>}
        </form>
      </article>
      <div>
        <article>
          <h2>{t('Projets accessibles', 'Available projects')} · {available.length}</h2>
          {available.map(p => <Link className="account-row" key={p.id} to={'/summary?project=' + p.id}>{p.name}</Link>)}
          {data.invitations.map(i => <div className="account-row" key={i.id}>
            <p>{i.project} · {i.invitedBy} · {instant(i.expiresAt)}</p>
            <button onClick={() => save.mutate({ path: '/accept/' + i.id, method: 'POST' })}>{t('Accepter l’invitation', 'Accept invitation')}</button>
          </div>)}
        </article>
        <article>
          <h2>{t('Sessions actives', 'Active sessions')}</h2>
          {data.sessions.map(s => <div key={s.sessionId} className="account-row">
            <b>{s.sessionId === auth.sessionId ? t('Session actuelle', 'Current session') : t('Autre session', 'Other session')}</b>
            <p>{instant(s.lastSeen)} · {s.device}</p>
            <button disabled={save.isPending} onClick={() => save.mutate({ path: '/sessions/' + s.sessionId, method: 'DELETE' })}>
              {t('Fermer la session ScrumFlow', 'End ScrumFlow session')}
            </button>
          </div>)}
          <button onClick={() => auth.accountManagement()}>{t('Profil, mot de passe et sécurité Keycloak', 'Keycloak profile, password and security')}</button>
        </article>
      </div>
    </div>
    {save.isError && <p role="alert">{save.error.message}</p>}
    {data.administrator && auth.hasRealmRole('PO') && <Admin projects={available} selected={selected} />}
  </section>
}

function Admin({ projects, selected }: { projects: Project[]; selected: string | null }) {
  const cache = useQueryClient()
  const path = '/account/admin'
  const users = useQuery({
    queryKey: [path], queryFn: ({ signal }) => request(path + '/users', administration, signal),
  })
  const save = useMutation({
    mutationFn: ({ path: suffix, method, data }: Write) => request(path + suffix, z.null(), undefined, { method, data }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  const [projectId, setProject] = useState(selected ?? '')
  const current = projects.find(p => p.id === projectId) ?? projects[0]
  if (users.isError) return <p role="alert">{users.error.message}</p>
  if (!users.data) return <p>Chargement…</p>
  return <article>
    <h2>Invitations et accès par projet</h2>
    <label>Projet<select value={current?.id ?? ''} onChange={e => setProject(e.target.value)}>
      {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select></label>
    {current && <form onSubmit={e => {
      e.preventDefault()
      const form = e.currentTarget
      save.mutate({ path: '/invitations', method: 'POST', data: { projectId: current.id, email: new FormData(form).get('email') } },
        { onSuccess: () => form.reset() })
    }}>
      <Field label="E-mail Keycloak vérifié" name="email" type="email" required maxLength={254} />
      <button disabled={save.isPending}>Inviter au projet</button>
    </form>}
    <p>L’invitation apparaît dans Mon compte pendant 7 jours. Le rôle vient de Keycloak.</p>
    {users.data.invitations.filter(i => i.projectId === current?.id).map(i => <div key={i.id} className="account-row">
      {i.email} · {instant(i.expiresAt)}
      <button onClick={() => save.mutate({ path: '/invitations/' + i.id, method: 'DELETE' })}>Retirer l’invitation</button>
    </div>)}
    {users.data.users.filter(u => u.subject !== auth.subject).map(user => {
      const change = (data: object) => save.mutate({ path: '/users/' + user.subject, method: 'PATCH', data })
      const granted = !!current && user.projects.includes(current.id)
      return <div className="account-row" key={user.subject}>
        <h3>{user.username} · {user.email}</h3>
        <p>{user.enabled ? 'Actif' : 'Désactivé'} · {user.fullAccess ? 'Tous les projets' : 'Accès par projet'}</p>
        <div className="account-actions">
          {current && <button disabled={save.isPending} onClick={() => change({
            projectId: current.id, grant: user.fullAccess || !granted, fullAccess: false,
          })}>{user.fullAccess ? 'Limiter à ce projet' : granted ? 'Retirer l’accès' : 'Donner accès'}</button>}
          {!user.fullAccess && <button disabled={save.isPending} onClick={() => change({ fullAccess: true })}>Tous les projets</button>}
          <button disabled={save.isPending} onClick={() => {
            if (!user.enabled || confirm('Désactiver le compte ScrumFlow de ' + user.username + ' ?')) change({ enabled: !user.enabled })
          }}>{user.enabled ? 'Désactiver' : 'Réactiver'}</button>
        </div>
      </div>
    })}
    {save.isError && <p role="alert">{save.error.message}</p>}
  </article>
}
