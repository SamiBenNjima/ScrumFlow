import { useState } from 'react'
import type { BudgetData } from './ProjectOperations'
import './analytics.css'

export const amount = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 3 }) + ' DT'
const percentage = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' %'

export function BudgetRing({ data, legend = true }: { data: BudgetData; legend?: boolean }) {
  const ratio = data.initialAmount ? data.spent * 100 / data.initialAmount : null
  const fill = Math.min(100, ratio ?? (data.spent ? 100 : 0))
  return <div className="budget-ring-row">
    <div className="budget-ring" style={{ background: 'conic-gradient(' +
      (data.remaining < 0 ? '#df665b' : '#306dec') + ' ' + fill + '%, #dfeafb 0)' }}>
      <strong>{ratio === null ? '—' : percentage(ratio)}</strong>
      <small>consommé</small>
    </div>
    {legend && <div className="ring-legend">
      <span>Budget initial <b>{amount(data.initialAmount)}</b></span>
      <span>Dépenses <b>{amount(data.spent)}</b></span>
      <span>Solde <b>{amount(data.remaining)}</b></span>
    </div>}
  </div>
}

export function Distribution({ title, entries, unit = '' }: {
  title: string; entries: { label: string; value: number }[]; unit?: string
}) {
  const total = entries.reduce((sum, row) => sum + row.value, 0)
  return <article className="distribution">
    <h2>{title}</h2>
    <div className="segments" aria-hidden="true">
      {entries.map(row => <span key={row.label} style={{ flexGrow: row.value }} />)}
    </div>
    <div className="segment-labels">
      {entries.map(row => <span key={row.label}>
        {row.label} <b>{row.value}{unit}</b>
      </span>)}
    </div>
    {!total && <p>Aucune donnée pour le moment.</p>}
  </article>
}

export function RiskMatrix({ risks }: { risks: { probability: number; impact: number; closed: boolean }[] }) {
  const open = risks.filter(row => !row.closed)
  const cells = new Map<number, number>()
  for (const risk of open) {
    const key = risk.probability * 10 + risk.impact
    cells.set(key, (cells.get(key) ?? 0) + 1)
  }
  return <article className="risk-matrix">
    <h2>Cartographie des risques ouverts</h2>
    <p>{open.length} ouverts · {risks.length - open.length} clôturés</p>
    <table aria-label="Probabilité et impact des risques ouverts">
      <thead><tr><th>Probabilité / Impact</th>{[1,2,3,4,5].map(n => <th key={n}>{n}</th>)}</tr></thead>
      <tbody>{[5,4,3,2,1].map(p => <tr key={p}><th scope="row">{p}</th>
        {[1,2,3,4,5].map(i => {
          const count = cells.get(p * 10 + i) ?? 0
          return <td key={i} title={count + ' risque(s) · Criticité ' + p * i}
            style={{ background: 'hsl(' + (145 - 5.6 * p * i) + ' 75% ' + (94 - p * i * .75) + '%)' }}>
            {count || '–'}
          </td>
        })}
      </tr>)}</tbody>
    </table>
  </article>
}

export function Bars({ entries, format = String, scale }: {
  entries: { label: string; value: number }[]; format?: (n: number) => string
  scale?: number
}) {
  const max = scale ?? entries.reduce((result, row) => Math.max(result, row.value), 0)
  return <div className="chart-bars">
    {entries.map(item => <div key={item.label}>
      <span>{item.label}</span><b>{format(item.value)}</b>
      <div className="bar-track"><div style={{ width: (max ? item.value * 100 / max : 0) + '%' }} /></div>
    </div>)}
  </div>
}

function months(expenses: BudgetData['expenses'], size: number) {
  const now = new Date()
  const totals = new Map<string, number>()
  for (const expense of expenses) {
    const key = expense.date.slice(0, 7)
    totals.set(key, (totals.get(key) ?? 0) + Math.round(expense.amount * 1000))
  }
  return Array.from({ length: size }, (_, i) => {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - size + i + 1, 1))
    const key = month.toISOString().slice(0, 7)
    const label = month.toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' })
    return { key, label, value: (totals.get(key) ?? 0) / 1000 }
  })
}

function Trend({ data }: { data: ReturnType<typeof months> }) {
  const [index, select] = useState<number | null>(null)
  const peak = Math.max(1, ...data.map(row => row.value))
  const x = (i: number) => 100 * i / (data.length - 1)
  const y = (value: number) => 100 - 90 * value / peak
  const points = data.map((row, i) => x(i) + ',' + y(row.value)).join(' ')
  const current = data[index ?? data.length - 1] ?? data[data.length - 1]
  return <>
    <p className="trend-value" aria-live="polite">{current.label} {current.key.slice(0, 4)} · <b>{amount(current.value)}</b></p>
    <div className="plot">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={'0,100 ' + points + ' 100,100'} fill="#e4efff" />
        <polyline points={points} fill="none" stroke="#306dec" strokeWidth="3" vectorEffect="non-scaling-stroke" />
      </svg>
      {data.map((row, i) => <button key={row.key} className="point"
        aria-label={row.label + ' ' + row.key.slice(0, 4) + ' · ' + amount(row.value)}
        title={amount(row.value)} onFocus={() => select(i)} onMouseEnter={() => select(i)}
        onClick={() => select(i)} style={{ left: x(i) + '%', top: y(row.value) + '%' }} />)}
    </div>
    <div className="months">{data.map((row, i) => <span key={row.key}
      style={{ left: x(i) + '%' }}>{data.length === 6 || i % 2 === 1 ? row.label : ''}</span>)}</div>
  </>
}

export function csvCell(value: string) {
  return '"' + (/^[\s]*[=+@-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"'
}

function exportReport(data: BudgetData, projectId: string) {
  const money = (value: number) => value.toFixed(3).replace('.', ',')
  const lines = ['Budget initial (DT);Dépenses (DT);Solde (DT)',
    [data.initialAmount, data.spent, data.remaining].map(money).join(';'), '',
    'Date UTC;Catégorie;Montant (DT)',
    ...data.expenses.map(row => [row.date, csvCell(row.category), money(row.amount)].join(';'))]
  downloadCsv('budget-' + projectId, lines)
}

export function downloadCsv(filename: string, lines: string[]) {
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function FinanceReport({ data, projectId }: { data: BudgetData; projectId: string }) {
  const [period, setPeriod] = useState(6)
  const categories = new Map<string, number>()
  for (const expense of data.expenses) {
    categories.set(expense.category, (categories.get(expense.category) ?? 0) + Math.round(expense.amount * 1000))
  }
  const entries = Array.from(categories, ([label, value]) => ({ label, value: value / 1000 }))
    .sort((a, b) => b.value - a.value)
  return <section className="finance-report">
    <article className="finance-totals">
      <div>
        <h2>Solde · {amount(data.remaining)}</h2>
        <p>Budget initial · {amount(data.initialAmount)}</p>
        <p>Dépenses · {amount(data.spent)}</p>
        {data.remaining < 0 && <p role="alert">Dépassement de {amount(-data.remaining)}</p>}
        <button onClick={() => exportReport(data, projectId)}>Exporter le rapport CSV</button>
      </div>
      <BudgetRing data={data} legend={false} />
    </article>
    {entries.length > 0 && <div className="analytics-grid">
      <article>
        <div className="chart-head"><h2>Dépenses mensuelles</h2>
          <select aria-label="Période" value={period} onChange={e => setPeriod(Number(e.target.value))}>
            <option value={6}>6 mois</option><option value={12}>12 mois</option>
          </select>
        </div>
        <Trend key={period} data={months(data.expenses, period)} />
      </article>
      <article><h2>Par catégorie</h2><p>Toutes les dépenses</p>
        <Bars entries={entries} format={amount} />
      </article>
    </div>}
  </section>
}
