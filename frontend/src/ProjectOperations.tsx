import { useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { auth } from './auth'
import { request, NotFound } from './api'
import { Field } from './Field'
import { FinanceReport, amount, Bars, RiskMatrix } from './Analytics'

type Props = { projectId: string }
const room = z.object({ id: z.uuid(), name: z.string() })
const reservation = z.object({ id: z.uuid(), roomId: z.uuid(), startsAt: z.string(), endsAt: z.string() })
const schedule = z.object({ rooms: z.array(room), reservations: z.array(reservation) })
const expense = z.object({ id: z.uuid(), category: z.string(), amount: z.number(), date: z.iso.date() })
export const budget = z.object({
  currency: z.literal('TND'), initialAmount: z.number(), spent: z.number(),
  remaining: z.number(), expenses: z.array(expense),
})
export type BudgetData = z.infer<typeof budget>
export const risk = z.object({
  mitigation: z.string(), closed: z.boolean(),
  id: z.uuid(), description: z.string(), probability: z.number(), impact: z.number(), score: z.number(),
})

export function useOperation<T, U>(path: string, read: z.ZodType<T>, response: z.ZodType<U>, write = path) {
  const cache = useQueryClient()
  const query = useQuery({
    queryKey: [path], queryFn: ({ signal }) => request(path, read, signal),
  })
  const save = useMutation({
    mutationFn: (data: object) => request(write, response, undefined, { method: 'POST', data }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = Object.fromEntries(new FormData(form))
    save.mutate(data, { onSuccess: () => form.reset() })
  }
  return { query, save, submit }
}

export function Form({ operation, button, children }: {
  operation: Pick<ReturnType<typeof useOperation>, 'save' | 'submit'>
  button: string
  children: ReactNode
}) {
  const { save, submit } = operation
  return <form onSubmit={submit} onChange={() => save.reset()}>
    <fieldset disabled={save.isPending} className="operation-fields">
      {children}
      <button>{button}</button>
    </fieldset>
    {save.isSuccess && <span role="status">Enregistrement confirmé.</span>}
    {save.isError && <span role="alert">{save.error.message}</span>}
  </form>
}

const dateTime = (value: string) => new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })

export function Resources({ projectId }: Props) {
  const path = routes.resources.replace('{id}', projectId)
  const operation = useOperation(path, schedule, reservation)
  const cache = useQueryClient()
  const cancel = useMutation({
    mutationFn: (id: string) => request(path + '/' + id, z.null(), undefined, { method: 'DELETE' }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  const { query } = operation
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger les réservations.</p>
  const { rooms, reservations } = query.data
  return <>
    {reservations.length > 0 && <article>
      <h2>Heures réservées par salle</h2>
      <Bars format={value => value.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' h'}
        entries={rooms.map(room => ({
          label: room.name,
          value: reservations.filter(r => r.roomId === room.id)
            .reduce((sum, r) => sum + (Date.parse(r.endsAt) - Date.parse(r.startsAt)) / 3600000, 0),
        }))} />
    </article>}
    <article>
      <h2>Réserver une salle</h2>
      {rooms.length ? <Form operation={operation} button="Réserver">
        <label>Salle <select name="roomId" required>
          {rooms.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <Field type="datetime-local" name="startsAt" label="Début" required />
        <Field type="datetime-local" name="endsAt" label="Fin" required />
      </Form> : <p>Aucune salle enregistrée.</p>}
    </article>
    <h2>Réservations du projet</h2>
    {cancel.isError && <p role="alert">{cancel.error.message}</p>}
    {!reservations.length && <p>Aucune réservation.</p>}
    {reservations.map(item => <article key={item.id}>
      <h2>{rooms.find(room => room.id === item.roomId)?.name}</h2>
      <p>Du {dateTime(item.startsAt)} au {dateTime(item.endsAt)}</p>
      {auth.hasRealmRole('SM') && <button disabled={cancel.isPending} onClick={() => {
        if (window.confirm('Annuler cette réservation ?')) cancel.mutate(item.id)
      }}>Annuler la réservation</button>}
    </article>)}
  </>
}

export function Budget({ projectId }: Props) {
  const operation = useOperation(routes.finance.replace('{id}', projectId), budget, expense,
    routes.expenses.replace('{id}', projectId))
  const { query } = operation
  if (query.isPending) return <p>Chargement…</p>
  if (query.error instanceof NotFound && auth.hasRealmRole('PO')) {
    return <CreateBudget path={routes.finance.replace('{id}', projectId)} />
  }
  if (query.isError) return <p role="alert">Budget indisponible pour ce projet.</p>
  const { expenses } = query.data
  return <>
    <FinanceReport data={query.data} projectId={projectId} />
    {auth.hasRealmRole('PO') && <article>
      <h2>Enregistrer une dépense</h2>
      <Form operation={operation} button="Enregistrer">
        <Field label="Catégorie" name="category" maxLength={120} required />
        <Field label="Montant (DT)" name="amount" type="number" min="0.001" step="0.001" required />
      </Form>
    </article>}
    <ExpenseHistory expenses={expenses} />
  </>
}

function ExpenseHistory({ expenses }: { expenses: BudgetData['expenses'] }) {
  const [page, setPage] = useState(0)
  const [filter, setFilter] = useState('')
  const rows = expenses.filter(row => row.category.toLowerCase().includes(filter.trim().toLowerCase()))
  const count = Math.ceil(rows.length / 10)
  const current = Math.min(page, Math.max(0, count - 1))
  return <article className="expense-history">
    <div className="chart-head"><h2>Historique des dépenses</h2>
      <input type="search" placeholder="Filtrer par catégorie" aria-label="Filtrer par catégorie"
        value={filter} onChange={e => { setFilter(e.target.value); setPage(0) }} />
    </div>
    {!rows.length ? <p>Aucune dépense.</p> : <table>
      <thead><tr><th>Date</th><th>Catégorie</th><th>Montant</th></tr></thead>
      <tbody>{rows.slice(current * 10, current * 10 + 10).map(item => <tr key={item.id}>
        <td>{item.date.split('-').reverse().join('/')}</td><td>{item.category}</td><td>{amount(item.amount)}</td>
      </tr>)}</tbody>
    </table>}
    {count > 1 && <div className="pages">
      <button disabled={!current} onClick={() => setPage(current - 1)}>Précédent</button>
      <span>{current + 1} / {count}</span>
      <button disabled={current + 1 >= count} onClick={() => setPage(current + 1)}>Suivant</button>
    </div>}
  </article>
}

function CreateBudget({ path }: { path: string }) {
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: (data: object) => request(path, budget, undefined, { method: 'POST', data }),
    onSuccess: value => cache.setQueryData([path], value),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    save.mutate(Object.fromEntries(new FormData(event.currentTarget)))
  }
  return <article><h2>Définir le budget initial</h2>
    <Form operation={{ save, submit }} button="Créer le budget">
      <Field name="initialAmount" label="Budget initial (DT)" type="number" min="0" step="0.001" required />
    </Form>
  </article>
}

export function Risks({ projectId }: Props) {
  const operation = useOperation(routes.risks.replace('{id}', projectId), z.array(risk), risk)
  const { query } = operation
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger les risques.</p>
  return <>
    {query.data.length > 0 && <RiskMatrix risks={query.data} />}
    <article>
      <h2>Déclarer un risque</h2>
      <Form operation={operation} button="Déclarer">
        <Field label="Description" name="description" required maxLength={500} />
        <Field label="Probabilité (1 à 5)" name="probability" type="number" min="1" max="5" required />
        <Field label="Impact (1 à 5)" name="impact" type="number" min="1" max="5" required />
      </Form>
    </article>
    <h2>Risques du projet</h2>
    {!query.data.length && <p>Aucun risque déclaré.</p>}
    {query.data.map(item => <article key={item.id}>
      <span className="status">Criticité · {item.score} / 25</span>
      <h2>{item.description}</h2>
      <p>Probabilité {item.probability} × Impact {item.impact}</p>
      <p>{item.closed ? 'Clôturé' : 'Ouvert'} {item.mitigation && '· ' + item.mitigation}</p>
      {auth.hasRealmRole('SM') && <Mitigation item={item} path={routes.risks.replace('{id}', projectId)} />}
    </article>)}
  </>
}

function Mitigation({ item, path }: { item: z.infer<typeof risk>; path: string }) {
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: (data: object) => request(path + '/' + item.id, risk, undefined, { method: 'PATCH', data }),
    onSuccess: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  return <details><summary>Plan de mitigation</summary>
    <form onSubmit={event => {
      event.preventDefault()
      const values = new FormData(event.currentTarget)
      save.mutate({ mitigation: values.get('plan'), closed: values.has('closed') })
    }}>
      <Field label="Action prévue" name="plan" required defaultValue={item.mitigation} maxLength={1000} />
      <label><input type="checkbox" name="closed" defaultChecked={item.closed} /> Risque clôturé</label>
      <button disabled={save.isPending}>Enregistrer le plan</button>
      {save.isError && <p role="alert">{save.error.message}</p>}
    </form>
  </details>
}
