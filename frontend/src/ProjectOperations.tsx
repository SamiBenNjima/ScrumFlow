import { type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { auth } from './auth'
import { request } from './api'
import { Field } from './Field'

type Props = { projectId: string }
const room = z.object({ id: z.uuid(), name: z.string() })
const reservation = z.object({ id: z.uuid(), roomId: z.uuid(), startsAt: z.string(), endsAt: z.string() })
const schedule = z.object({ rooms: z.array(room), reservations: z.array(reservation) })
const expense = z.object({ id: z.uuid(), category: z.string(), amount: z.number() })
export const budget = z.object({
  currency: z.literal('TND'), initialAmount: z.number(), spent: z.number(),
  remaining: z.number(), expenses: z.array(expense),
})
export const risk = z.object({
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
export const amount = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 3 }) + ' DT'

export function Resources({ projectId }: Props) {
  const operation = useOperation(routes.resources.replace('{id}', projectId), schedule, reservation)
  const { query } = operation
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger les réservations.</p>
  const { rooms, reservations } = query.data
  return <>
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
    {!reservations.length && <p>Aucune réservation.</p>}
    {reservations.map(item => <article key={item.id}>
      <h2>{rooms.find(room => room.id === item.roomId)?.name}</h2>
      <p>Du {dateTime(item.startsAt)} au {dateTime(item.endsAt)}</p>
    </article>)}
  </>
}

export function Budget({ projectId }: Props) {
  const operation = useOperation(routes.finance.replace('{id}', projectId), budget, expense,
    routes.expenses.replace('{id}', projectId))
  const { query } = operation
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Budget indisponible pour ce projet.</p>
  const { initialAmount, spent, remaining, expenses } = query.data
  return <>
    <article>
      <h2>Solde · {amount(remaining)}</h2>
      <p>Budget initial · {amount(initialAmount)}</p>
      <p>Dépenses · {amount(spent)}</p>
      {remaining < 0 && <p role="alert">Dépassement de {amount(-remaining)}</p>}
    </article>
    {auth.hasRealmRole('PO') && <article>
      <h2>Enregistrer une dépense</h2>
      <Form operation={operation} button="Enregistrer">
        <Field label="Catégorie" name="category" maxLength={120} required />
        <Field label="Montant (DT)" name="amount" type="number" min="0.001" step="0.001" required />
      </Form>
    </article>}
    <h2>Historique des dépenses</h2>
    {!expenses.length && <p>Aucune dépense.</p>}
    {expenses.map(item => <article key={item.id}>{item.category} · {amount(item.amount)}</article>)}
  </>
}

export function Risks({ projectId }: Props) {
  const operation = useOperation(routes.risks.replace('{id}', projectId), z.array(risk), risk)
  const { query } = operation
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger les risques.</p>
  return <>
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
    </article>)}
  </>
}
