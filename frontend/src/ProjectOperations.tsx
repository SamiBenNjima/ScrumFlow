import { type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { request } from './api'
import { Field } from './Field'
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
