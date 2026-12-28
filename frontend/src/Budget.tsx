import { useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { request, NotFound } from './api'
import { auth } from './auth'
import { instant } from './accountApi'
import { Field } from './Field'
import { budget, expense, CreateBudget, type BudgetData } from './ProjectOperations'
import { amount, BudgetRing, csvCell, downloadCsv, months, Trend } from './Analytics'
import { attachment as receipt, encodeFile, fileBlob } from './attachments'
import './budget.css'

type Expense = z.infer<typeof expense>
type Change = { url: string; data: object; method?: 'PATCH' | 'POST' }
const today = () => new Date().toISOString().slice(0, 10)
const date = (iso: string) => iso.split('-').reverse().join('/')
const sum = (rows: Expense[]) => rows.reduce((total, row) => total + Math.round(row.amount * 1000), 0) / 1000
const invoiceStatus = (row: Expense) => row.cancelled ? 'Annulée' : row.paid ? 'Payée' : row.invoice ? 'Facturée' : 'Sans facture'
const money = (value: number) => value.toFixed(3).replace('.', ',')
const revision = expense.pick({ category: true, date: true, amount: true, invoice: true, paid: true, filename: true, author: true, version: true })
  .extend({ reason: z.string(), changedAt: z.string() })

export function Budget({ projectId, projectName, archived }: { projectId: string; projectName: string; archived: boolean }) {
  const path = routes.finance.replace('{id}', projectId)
  const expenses = routes.expenses.replace('{id}', projectId)
  const cache = useQueryClient()
  const query = useQuery({ queryKey: [path], queryFn: ({ signal }) => request(path, budget, signal) })
  const [category, setCategory] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [billing, setBilling] = useState('')
  const [page, setPage] = useState(0)
  const [invoice, setInvoice] = useState<Expense | null>(null)
  const [editing, setEditing] = useState<Expense | 'new' | null>(null)
  const manage = auth.hasRealmRole('PO') && !archived
  const save = useMutation({
    mutationFn: ({ url, data, method = 'PATCH' }: Change) => request(url, z.union([expense, z.null()]), undefined, { method, data }),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: [path] })
      setEditing(null)
    },
    onError: () => cache.invalidateQueries({ queryKey: [path] }),
  })
  if (query.isPending) return <p>Chargement…</p>
  if (query.error instanceof NotFound && manage) return <CreateBudget path={path} />
  if (query.isError) return <p role="alert">Budget indisponible pour ce projet.</p>
  const data = query.data
  const canEdit = manage && !data.closed
  const categories = [...new Set([...data.lines, ...data.expenses].map(row => row.category))].sort((a, b) => a.localeCompare(b, 'fr'))
  const selection = data.expenses.filter(row => (!category || row.category === category) &&
    (!from || row.date >= from) && (!to || row.date <= to) && (!billing || invoiceStatus(row) === billing))
  const active = selection.filter(row => !row.cancelled)
  const spent = sum(active)
  const end = to || today()
  const start = from || active.at(-1)?.date || end
  const days = Math.max(1, (Date.parse(end) - Date.parse(start)) / 86400000 + 1)
  const forecast = (total: number) => Math.round(total / days * 30000) / 1000
  const allocated = data.lines.reduce((total, line) => total + Math.round(line.planned * 1000), 0) / 1000
  const rows = categories.filter(name => !category || category === name).map(name => {
    const planned = data.lines.find(line => line.category === name)?.planned ?? 0
    const actual = sum(active.filter(row => row.category === name))
    return { name, planned, actual, projection: forecast(actual) }
  })
  const peak = Math.max(1, ...rows.flatMap(r => [r.planned, r.actual]))
  const count = Math.ceil(selection.length / 10)
  const current = Math.min(page, Math.max(0, count - 1))
  function exportCsv() {
    const lines = ['Projet;Du;Au;Poste;Prévu (DT);Réel (DT);Prévision 30 jours (DT)',
      ...rows.map(r => [csvCell(projectName), start, end, csvCell(r.name), money(r.planned), money(r.actual), money(r.projection)].join(';')),
      '', 'Date;Catégorie;Montant (DT);Auteur;Référence de facture;État;Justificatif',
      ...selection.map(row => [row.date, csvCell(row.category), money(row.amount), csvCell(row.author),
        csvCell(row.invoice ?? ''), invoiceStatus(row), csvCell(row.filename ?? '')].join(';'))]
    downloadCsv('budget-' + projectId, lines)
  }
  return <section className="finance-report">
    <article className="finance-totals">
      <div>
        <h2>Solde · {amount(data.remaining)}</h2>
        <p>Budget initial · {amount(data.initialAmount)}</p>
        <p>Dépenses · {amount(data.spent)}</p>
        <p>{data.closed ? 'Budget clôturé' : 'Budget ouvert'} · {amount(data.initialAmount - allocated)} à répartir</p>
        {data.remaining < 0 && <p role="alert">Dépassement de {amount(-data.remaining)}</p>}
        {canEdit && <button onClick={() => { save.reset(); setEditing('new') }}>Enregistrer une dépense</button>}
      </div>
      <BudgetRing data={data} legend={false} />
    </article>
    <article>
      <div className="chart-head"><h2>Analyse des dépenses</h2>
        <button onClick={exportCsv}>Exporter le rapport CSV</button>
      </div>
      <div className="finance-filters" onChange={() => setPage(0)}>
        <label>Poste<select aria-label="Filtrer par catégorie" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">Tous les postes</option>
          {categories.map(name => <option key={name}>{name}</option>)}
        </select></label>
        <Field label="Du" type="date" value={from} max={to || today()} onChange={e => setFrom(e.target.value)} />
        <Field label="Au" type="date" value={to} min={from} max={today()} onChange={e => setTo(e.target.value)} />
        <label>Facturation<select value={billing} onChange={e => setBilling(e.target.value)}>
          <option value="">Tous les états</option>
          {['Sans facture','Facturée','Payée','Annulée'].map(status => <option key={status}>{status}</option>)}
        </select></label>
        <button onClick={() => { setFrom(''); setTo(''); setCategory(''); setBilling(''); setPage(0) }}>Réinitialiser</button>
      </div>
      <div className="finance-metrics">
        <div><strong>{amount(spent)}</strong> Dépenses filtrées</div>
        <div><strong>{amount(forecast(spent))}</strong> Prévision sur 30 jours</div>
        <div><strong>{amount(sum(active.filter(row => row.invoice && !row.paid)))}</strong> Factures à régler</div>
      </div>
      <p>Prévision basée sur la moyenne quotidienne de la sélection sur {days} jours. Les montants prévus correspondent au budget complet de chaque poste.</p>
      {forecast(spent) > data.remaining && !data.closed && <p role="alert">Le rythme des dépenses sélectionnées dépasse le solde disponible sur 30 jours.</p>}
    </article>
    <div className="analytics-grid">
      <article>
        <h2>Dépenses mensuelles</h2>
        {active.length ? <Trend key={[from, to, category, billing].join('|')} data={months(active, from, end)} /> : <p>Aucune dépense sur cette sélection.</p>}
      </article>
      <article>
        <h2>Prévu et réel par poste</h2>
        {rows.map(row => <div key={row.name} className="budget-line">
          <b>{row.name}</b>
          <div>Prévu · {amount(row.planned)}<div className="bar-track"><div style={{width: row.planned / peak * 100 + '%'}} /></div></div>
          <div>Réel · {amount(row.actual)}<div className="bar-track actual"><div style={{width: row.actual / peak * 100 + '%'}} /></div></div>
          <small>+30 jours · {amount(row.projection)}</small>
          {row.actual > row.planned && <p role="alert">{row.planned ? 'Dépassement de ' + amount(row.actual - row.planned) : 'Poste sans allocation'}</p>}
          {row.planned > 0 && row.actual <= row.planned && row.actual + row.projection > row.planned &&
            <p className="forecast-alert">Dépassement prévu à 30 jours</p>}
        </div>)}
        {canEdit && <details><summary>Répartir le budget</summary>
          <form onSubmit={e => {
            e.preventDefault()
            save.mutate({ url: path + '/lines', data: Object.fromEntries(new FormData(e.currentTarget)) })
          }}>
            <Field label="Poste budgétaire" name="category" required maxLength={120} list="categories" />
            <Field label="Montant prévu (DT)" name="planned" type="number" min={0} step="0.001" required />
            <button disabled={save.isPending}>Enregistrer le poste</button>
          </form>
        </details>}
      </article>
    </div>
    <datalist id="categories">{categories.map(name => <option key={name} value={name} />)}</datalist>
    {!editing && save.isError && <p role="alert">{save.error.message}</p>}
    <article className="expense-history">
      <h2>Historique des dépenses · {selection.length}</h2>
      {!selection.length && <p>Aucune dépense.</p>}
      {selection.slice(current * 10, current * 10 + 10).map(row => <div className="expense-row" key={row.id}>
        <div><b>{row.category} · {amount(row.amount)}</b>
          <p>{date(row.date)} · {row.author} · {invoiceStatus(row)} {row.invoice && '· ' + row.invoice}</p>
        </div>
        {row.invoice && <button onClick={() => setInvoice(row)}>Voir la facture</button>}
        {row.filename && <ReceiptDownload url={expenses + '/' + row.id} filename={row.filename} />}
        {canEdit && !row.cancelled && <button onClick={() => { save.reset(); setEditing(row) }}>Corriger</button>}
        {row.version > 0 && <details><summary>Historique des corrections ({row.version})</summary>
          <Changes url={expenses + '/' + row.id} version={row.version} />
        </details>}
      </div>)}
      {count > 1 && <div className="pages">
        <button disabled={!current} onClick={() => setPage(current - 1)}>Précédent</button>
        <span>{current + 1} / {count}</span>
        <button disabled={current + 1 >= count} onClick={() => setPage(current + 1)}>Suivant</button>
      </div>}
    </article>
    <article>
      <h2>Clôture du budget</h2>
      {data.events.map((event, index) => <p key={index}>{instant(event.occurredAt)} · {event.author} · {event.closed ? 'Clôture' : 'Réouverture'} · {event.reason}</p>)}
      {manage && <details><summary>{data.closed ? 'Réouvrir le budget' : 'Clôturer le budget'}</summary>
        <form onSubmit={e => {
          e.preventDefault()
          const form = e.currentTarget
          save.mutate({ url: path + '/state', data: { closed: !data.closed, reason: new FormData(form).get('reason') } },
            { onSuccess: () => form.reset() })
        }}>
          <Field label="Motif" name="reason" required maxLength={500} />
          <button disabled={save.isPending}>{data.closed ? 'Confirmer la réouverture' : 'Confirmer la clôture'}</button>
        </form>
      </details>}
    </article>
    {invoice && <dialog className="project-dialog invoice" aria-label="Facture" ref={node => { if (node && !node.open) node.showModal() }}
      onCancel={() => setInvoice(null)}>
      <Invoice item={invoice} projectName={projectName} />
      {createPortal(<div className="invoice-print"><Invoice item={invoice} projectName={projectName} /></div>, document.body)}
      <div className="invoice-actions">
        <button onClick={() => setInvoice(null)}>Fermer</button>
        <button onClick={() => window.print()}>Imprimer la facture</button>
      </div>
    </dialog>}
    {editing && <ExpenseEditor item={editing === 'new' ? undefined : editing} path={expenses}
      busy={save.isPending} error={save.error?.message} close={() => setEditing(null)} submit={save.mutate} />}
  </section>
}

function Invoice({ item, projectName }: { item: Expense; projectName: string }) {
  return <section className="invoice-sheet">
    <small>ScrumFlow · {projectName}</small>
    <h2>Facture · {item.invoice}</h2>
    <dl>
      <dt>Date de la dépense</dt><dd>{date(item.date)}</dd>
      <dt>Enregistrée par</dt><dd>{item.author}</dd>
      <dt>État</dt><dd>{invoiceStatus(item)}</dd>
      {item.filename && <><dt>Justificatif</dt><dd>{item.filename}</dd></>}
    </dl>
    <div className="invoice-total"><b>{item.category}</b><strong>{amount(item.amount)}</strong></div>
  </section>
}

function ExpenseEditor({ item, path, busy, error, close, submit }: {
  item?: Expense; path: string; busy: boolean; error?: string; close: () => void; submit: (change: Change) => void
}) {
  const [uploading, setUploading] = useState(false)
  const [problem, setProblem] = useState('')
  const [invoice, setInvoice] = useState(item?.invoice ?? '')
  const [cancelled, setCancelled] = useState(false)
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const file = fields.get('receipt')
    fields.delete('receipt')
    const values = Object.fromEntries(fields)
    let proof: z.infer<typeof receipt> | undefined
    if (file instanceof File && file.size && !cancelled) {
      if (file.size > 2 * 1024 * 1024) { setProblem('Justificatif limité à 2 Mo.'); return }
      setUploading(true)
      try {
        proof = await encodeFile(file)
      } catch {
        setProblem('Lecture du justificatif impossible.')
        return
      } finally { setUploading(false) }
    }
    setProblem('')
    submit({ url: item ? path + '/' + item.id : path, method: item ? 'PATCH' : 'POST',
      data: { ...values, paid: fields.has('paid'), removeReceipt: fields.has('removeReceipt'), receipt: proof,
        version: item?.version, cancelled } })
  }
  return <dialog ref={node => { if (node && !node.open) node.showModal() }} className="project-dialog expense-editor"
    aria-label={item ? 'Corriger la dépense' : 'Enregistrer une dépense'} onCancel={close}>
    <h2>{item ? 'Corriger la dépense' : 'Enregistrer une dépense'}</h2>
    <form onSubmit={send}>
      <Field label="Catégorie" name="category" list="categories" maxLength={120} required defaultValue={item?.category} />
      <Field label="Montant (DT)" name="amount" type="number" min="0.001" step="0.001" required defaultValue={item?.amount} />
      <Field label="Date réelle" name="date" type="date" required max={today()} defaultValue={item?.date ?? today()} />
      <Field label="Référence de facture" name="invoice" maxLength={120} value={invoice} onChange={e => setInvoice(e.target.value)} />
      {invoice.trim() && <label className="check"><input type="checkbox" name="paid" defaultChecked={item?.paid} />Facture réglée</label>}
      <Field label="Justificatif (PDF, JPG ou PNG, 2 Mo maximum)" name="receipt" type="file" accept="application/pdf,image/jpeg,image/png" />
      {item?.filename && <label className="check"><input type="checkbox" name="removeReceipt" />Retirer {item.filename}</label>}
      {item && <>
        <Field label="Motif de correction" name="reason" required maxLength={500} />
        <label className="check"><input type="checkbox" checked={cancelled} onChange={e => setCancelled(e.target.checked)} />Annuler cette dépense</label>
      </>}
      <button disabled={busy || uploading}>{item ? 'Confirmer la correction' : 'Enregistrer'}</button>
    </form>
    {(error || problem) && <p role="alert">{problem || error}</p>}
    <button className="dismiss" disabled={busy || uploading} onClick={close}>Fermer</button>
  </dialog>
}

function ReceiptDownload({ url, filename }: { url: string; filename: string }) {
  const download = useMutation({
    mutationFn: () => request(url + '/receipt', receipt),
    onSuccess: proof => {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(fileBlob(proof))
      link.download = proof.filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    },
  })
  return <button disabled={download.isPending} onClick={() => download.mutate()}>{download.error?.message ?? filename}</button>
}

function Changes({ url, version }: { url: string; version: number }) {
  const changes = useQuery({
    queryKey: [url, 'changes', version], queryFn: ({ signal }) => request(url + '/changes', z.array(revision), signal),
  })
  if (changes.isError) return <p role="alert">Historique indisponible.</p>
  return <>{changes.data?.map(r => <div key={r.version}>
    <p>{instant(r.changedAt)} · {r.author} · {r.reason}</p>
    <small>Avant · {date(r.date)} · {r.category} · {amount(r.amount)} · {r.invoice || 'Sans facture'} {r.paid && '· Payée'} {r.filename && '· ' + r.filename}</small>
  </div>)}</>
}
