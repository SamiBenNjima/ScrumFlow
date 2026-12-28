import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { auth } from './auth'
import { instant } from './accountApi'
import { request } from './api'
import { Field } from './Field'
import { roster } from './Workspace'
import './risks.css'

export const critical = 15
export const risk = z.object({
  id: z.uuid(), description: z.string(), probability: z.number(), impact: z.number(), score: z.number(),
  mitigation: z.string(), closed: z.boolean(), inTreatment: z.boolean(), revision: z.number(),
  ownerId: z.uuid().nullable(), dueDate: z.iso.date().nullable(),
})
const step = z.object({ id: z.uuid(), title: z.string(), done: z.boolean() })
const assessment = z.object({
  previousProbability: z.number().nullable(), previousImpact: z.number().nullable(),
  probability: z.number(), impact: z.number(), author: z.string(), reason: z.string(), assessedAt: z.string(),
})
type Risk = z.infer<typeof risk>
type Members = z.infer<typeof roster>['members']
type Cell = { probability: number; impact: number }
const levels = [1, 2, 3, 4, 5]
const state = (r: Risk) => r.closed ? 'Clôturé' : r.inTreatment ? 'En traitement' : 'Ouvert'
const severity = (score: number) => score >= critical ? 'Critique' : score >= 8 ? 'Modérée' : 'Faible'
const today = () => new Date().toLocaleDateString('sv-SE')
const date = (iso: string) => iso.split('-').reverse().join('/')

function Matrix({ items, selected, select }: { items: Risk[]; selected: Cell | null; select: (cell: Cell | null) => void }) {
  return <article className="risk-matrix">
    <h2>Matrice probabilité–impact</h2>
    <div className="risk-legend"><span>Faible · 1–7</span><span>Modérée · 8–14</span>
      <span className="critical-threshold">Seuil critique : {critical} / 25</span>
    </div>
    <table aria-label="Probabilité et impact des risques filtrés">
      <thead><tr><th>Probabilité ↓<br />Impact →</th>{levels.map(i => <th key={i} scope="col">{i}</th>)}</tr></thead>
      <tbody>{[...levels].reverse().map(p => <tr key={p}>
        <th scope="row">{p}</th>
        {levels.map(i => {
          const count = items.filter(r => r.probability === p && r.impact === i).length
          const chosen = selected?.probability === p && selected.impact === i
          return <td key={i}><button className={severity(p * i)} disabled={!count}
            aria-label={'Probabilité ' + p + ', impact ' + i + ' · ' + count + ' risque(s)'}
            aria-pressed={chosen} onClick={() => select(chosen ? null : { probability: p, impact: i })}>
            <strong>{count || '–'}</strong><small>{p * i}/25</small>
          </button></td>
        })}
      </tr>)}</tbody>
    </table>
  </article>
}

function Owners({ members, value }: { members: Members; value?: string | null }) {
  return <label>Responsable<select name="ownerId" defaultValue={value ?? ''}>
    <option value="">Sans responsable</option>
    {members.map(m => <option key={m.userId} value={m.userId}>{m.name}</option>)}
  </select></label>
}

function Rating({ item }: { item?: Risk }) {
  return <>
    <Field label="Probabilité (1 à 5)" name="probability" type="number" min="1" max="5" required defaultValue={item?.probability} />
    <Field label="Impact (1 à 5)" name="impact" type="number" min="1" max="5" required defaultValue={item?.impact} />
  </>
}

export function Risks({ projectId, teamId, archived }: { projectId: string; teamId: string; archived: boolean }) {
  const path = routes.risks.replace('{id}', projectId)
  const teamPath = routes.teams + '/' + teamId
  const cache = useQueryClient()
  const query = useQuery({ queryKey: [path], queryFn: ({ signal }) => request(path, z.array(risk), signal) })
  const team = useQuery({ queryKey: [teamPath], queryFn: ({ signal }) => request(teamPath, roster, signal) })
  const [level, setLevel] = useState('')
  const [owner, setOwner] = useState('')
  const [status, setStatus] = useState('')
  const [cell, setCell] = useState<Cell | null>(null)
  const reset = () => { setLevel(''); setOwner(''); setStatus(''); setCell(null) }
  const add = useMutation({
    mutationFn: (data: object) => request(path, risk, undefined, { method: 'POST', data }),
    onSuccess: () => { reset(); return cache.invalidateQueries({ queryKey: [path] }) },
  })
  if (query.isError || team.isError) return <p role="alert">Impossible de charger les risques ou l’équipe.</p>
  if (!query.data || !team.data) return <p>Chargement…</p>
  const { members } = team.data
  const items = query.data.filter(r => (!level || severity(r.score) === level) &&
    (!owner || (owner === 'none' ? !r.ownerId : r.ownerId === owner)) && (!status || state(r) === status))
  const visible = items.filter(r => !cell || (cell.impact === r.impact && cell.probability === r.probability))
  return <section className="risks">
    <div className="risk-filters" onChange={() => setCell(null)}>
      <select aria-label="Filtrer par criticité" value={level} onChange={e => setLevel(e.target.value)}>
        <option value="">Toutes les criticités</option>
        {['Faible', 'Modérée', 'Critique'].map(value => <option key={value}>{value}</option>)}
      </select>
      <select aria-label="Filtrer par responsable" value={owner} onChange={e => setOwner(e.target.value)}>
        <option value="">Tous les responsables</option><option value="none">Sans responsable</option>
        {members.map(m => <option key={m.userId} value={m.userId}>{m.name}</option>)}
      </select>
      <select aria-label="Filtrer par état" value={status} onChange={e => setStatus(e.target.value)}>
        <option value="">Tous les états</option><option>Ouvert</option><option>En traitement</option><option>Clôturé</option>
      </select>
      <button onClick={reset}>Réinitialiser</button>
    </div>
    <div className="risk-layout">
    <Matrix items={items} selected={cell} select={setCell} />
    <div>
    <div className="risk-toolbar">
      <h2>Risques du projet · {visible.length} sur {query.data.length}</h2>
      {cell && <button onClick={() => setCell(null)}>Retirer la sélection {cell.probability} × {cell.impact}</button>}
    </div>
    {!visible.length && <p>{query.data.length ? 'Aucun risque dans cette sélection.' : 'Aucun risque déclaré.'}</p>}
    {visible.map(item => <RiskCard key={item.id} item={item} members={members} path={path} manage={!archived && auth.hasRealmRole('SM')} />)}
    </div>
    </div>
    {!archived && <article>
      <h2>Déclarer un risque</h2>
      <form onSubmit={e => {
        e.preventDefault()
        const form = e.currentTarget
        const values = Object.fromEntries(new FormData(form))
        add.mutate({ ...values, ownerId: values.ownerId || null, dueDate: values.dueDate || null }, { onSuccess: () => form.reset() })
      }}>
        <Field label="Description" name="description" maxLength={500} required />
        <Rating />
        <Owners members={members} />
        <Field label="Échéance" name="dueDate" type="date" />
        <button disabled={add.isPending}>Déclarer</button>
        {add.isError && <p role="alert">{add.error.message}</p>}
      </form>
    </article>}
  </section>
}

function RiskCard({ item, members, path, manage }: { item: Risk; members: Members; path: string; manage: boolean }) {
  const cache = useQueryClient()
  const url = path + '/' + item.id
  const [showHistory, setShowHistory] = useState(false)
  const history = useQuery({
    queryKey: [url, 'assessments'], enabled: showHistory,
    queryFn: ({ signal }) => request(url + '/assessments', z.array(assessment), signal),
  })
  const steps = useQuery({
    queryKey: [url, 'steps'], queryFn: ({ signal }) => request(url + '/steps', z.array(step), signal),
  })
  const save = useMutation({
    mutationFn: ({ suffix, data, method }: { suffix: string; data?: object; method: 'PATCH' | 'POST' | 'DELETE' }) =>
      request(url + suffix, z.union([risk, z.null()]), undefined, { method, data }),
    onSettled: async (_, __, change) => {
      if (change.suffix.startsWith('/steps')) return cache.invalidateQueries({ queryKey: [url, 'steps'] })
      if (change.method === 'DELETE') {
        await cache.invalidateQueries({ queryKey: [path] })
        cache.removeQueries({ queryKey: [url], type: 'inactive' })
        return
      }
      await Promise.all([cache.invalidateQueries({ queryKey: [path] }), cache.invalidateQueries({ queryKey: [url, 'assessments'] })])
    },
  })
  const done = steps.data?.filter(s => s.done).length ?? 0
  const count = steps.data?.length ?? 0
  const overdue = !item.closed && item.dueDate && item.dueDate < today()
  const assigned = members.find(m => m.userId === item.ownerId)
  return <article className={item.score >= critical && !item.closed ? 'risk-card critical-risk' : 'risk-card'}>
    <div className="risk-toolbar">
      <h2>{item.description}</h2>
      <span className={severity(item.score)}>{severity(item.score)} · {item.score} / 25</span>
      {manage && <button className="delete-action" disabled={save.isPending} onClick={() => {
        if (window.confirm('Supprimer définitivement le risque « ' + item.description + ' » ?\n'
          + 'Le plan de mitigation, la checklist et l’historique seront également supprimés.')) {
          save.mutate({ suffix: '?revision=' + item.revision, method: 'DELETE' })
        }
      }}>Supprimer le risque</button>}
    </div>
    <p>{state(item)} · Probabilité {item.probability} × Impact {item.impact}</p>
    <p>{assigned?.name ?? (item.ownerId ? 'Ancien membre' : 'Sans responsable')} · {item.dueDate ? 'Échéance ' + date(item.dueDate) : 'Sans échéance'}
      {overdue && <b className="overdue"> · En retard</b>}</p>
    {item.mitigation && <p>{item.mitigation}</p>}
    {save.isError && <p role="alert">{save.error.message}</p>}
    <details>
      <summary>Plan de mitigation</summary>
      {manage && <form onSubmit={e => {
        e.preventDefault()
        const fields = Object.fromEntries(new FormData(e.currentTarget))
        save.mutate({ suffix: '', method: 'PATCH', data: {
          mitigation: fields.plan, ownerId: fields.ownerId || null, dueDate: fields.dueDate || null,
          closed: fields.status === 'Clôturé', inTreatment: fields.status === 'En traitement', revision: item.revision,
        } })
      }}>
        <Field label="Action prévue" name="plan" required defaultValue={item.mitigation} maxLength={1000} />
        <Owners members={members} value={item.ownerId} />
        <Field label="Échéance du plan" name="dueDate" type="date" defaultValue={item.dueDate ?? ''} />
        <label>État<select name="status" defaultValue={state(item)}>
          <option>Ouvert</option><option>En traitement</option><option disabled={done < count}>Clôturé</option>
        </select></label>
        <button disabled={save.isPending}>Enregistrer le plan</button>
      </form>}
      {!manage && !item.mitigation && <p>Aucun plan défini.</p>}
      <h3>Checklist · {done} / {count}</h3>
      {steps.isError && <p role="alert">Checklist indisponible.</p>}
      {count > 0 && <progress aria-label="Avancement des actions" max={count} value={done} />}
      {steps.data?.map(s => <div className="risk-step" key={s.id}>
        <label><input type="checkbox" checked={s.done} disabled={!manage || item.closed || save.isPending}
          onChange={e => save.mutate({ suffix: '/steps/' + s.id, method: 'PATCH', data: { done: e.target.checked } })} />{s.title}</label>
        {manage && !item.closed && <button disabled={save.isPending} aria-label={'Supprimer ' + s.title}
          onClick={() => save.mutate({ suffix: '/steps/' + s.id, method: 'DELETE' })}>Supprimer</button>}
      </div>)}
      {manage && !item.closed && <form onSubmit={e => {
        e.preventDefault()
        const form = e.currentTarget
        save.mutate({ suffix: '/steps', method: 'POST', data: Object.fromEntries(new FormData(form)) },
          { onSuccess: () => form.reset() })
      }}>
        <Field label="Nouvelle action" name="title" required maxLength={250} />
        <button disabled={save.isPending}>Ajouter l’action</button>
      </form>}
    </details>
    <details onToggle={e => setShowHistory(e.currentTarget.open)}>
      <summary>Historique des réévaluations</summary>
      {history.isError && <p role="alert">Historique indisponible.</p>}
      {history.data?.map((entry, index) => <div className="risk-event" key={index}>
        <b>{entry.previousProbability && entry.previousImpact ? entry.previousProbability + ' × ' + entry.previousImpact + ' → ' : ''}
          {entry.probability} × {entry.impact} · {entry.probability * entry.impact} / 25</b>
        <p>{entry.reason}</p>
        <small>{instant(entry.assessedAt)} · {entry.author}</small>
      </div>)}
      {manage && !item.closed && <form onSubmit={e => {
        e.preventDefault()
        const form = e.currentTarget
        save.mutate({ suffix: '/assessments', method: 'POST', data: { ...Object.fromEntries(new FormData(form)), revision: item.revision } },
          { onSuccess: () => form.reset() })
      }}>
        <Rating item={item} />
        <Field label="Motif de réévaluation" name="reason" maxLength={500} required />
        <button disabled={save.isPending}>Réévaluer</button>
      </form>}
    </details>
  </article>
}
