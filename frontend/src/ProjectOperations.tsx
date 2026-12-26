import { type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { auth } from './auth'
import { request } from './api'
import { Field } from './Field'
import { RiskMatrix } from './Analytics'

type Props = { projectId: string }
export const expense = z.object({
  id: z.uuid(), category: z.string(), amount: z.number(), date: z.iso.date(),
  author: z.string(), invoice: z.string().nullable(), paid: z.boolean(),
  filename: z.string().nullable(), cancelled: z.boolean(), version: z.number(),
})
export const budget = z.object({
  currency: z.literal('TND'), initialAmount: z.number(), spent: z.number(),
  remaining: z.number(), expenses: z.array(expense), closed: z.boolean(),
  lines: z.array(z.object({ category: z.string(), planned: z.number() })),
  events: z.array(z.object({ closed: z.boolean(), reason: z.string(), author: z.string(), occurredAt: z.string() })),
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

export function CreateBudget({ path }: { path: string }) {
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
