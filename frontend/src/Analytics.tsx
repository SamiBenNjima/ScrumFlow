import { useState, type ReactNode } from 'react'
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

const palette = ['#185da5', '#75b6f2', '#dc904e', '#41956c']

export function Ring({ entries, unit = '', compact = false }: {
  entries: { label: string; value: number; color?: string }[]; unit?: string; compact?: boolean
}) {
  const total = entries.reduce((sum, item) => sum + item.value, 0)
  let offset = 0
  const stops = entries.map((item, index) => {
    const start = offset
    offset += total ? item.value / total * 100 : 0
    return (item.color ?? palette[index]) + ' ' + start + '% ' + offset + '%'
  })
  return <span className={'ring-chart' + (compact ? ' compact' : '')}>
    <span className="ring-dial" style={{ background: total ? 'conic-gradient(' + stops.join(',') + ')' : '#e4ebf6' }}>
      <b>{total}{unit}</b>
    </span>
    <span className="ring-entries">
      {entries.map((item, index) => <span key={item.label}>
        <i style={{ background: item.color ?? palette[index] }} />{item.label} <b>{item.value}{unit}</b>
      </span>)}
    </span>
  </span>
}

export function Distribution({ title, entries, unit = '', points = false, children }: {
  children?: ReactNode
  points?: boolean
  title: string; entries: { label: string; value: number }[]; unit?: string
}) {
  return <article className="distribution">
    <h2>{title}</h2>
    {points ? <>
      <div className="point-track" aria-hidden="true">{entries.map((entry, index) =>
        entry.value > 0 && <span key={entry.label} style={{ flex: entry.value, background: palette[index] }} />
      )}</div>
      <div className="point-legend">{entries.map((entry, index) => <span key={entry.label}>
        <i style={{ background: palette[index] }} />{entry.label} <b>{entry.value}{unit}</b>
      </span>)}</div>
    </> : <Ring entries={entries} unit={unit} />}
    {children}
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

export function months(expenses: BudgetData['expenses'], from: string, to: string) {
  const totals = new Map<string, number>()
  for (const row of expenses) {
    const key = row.date.slice(0, 7)
    totals.set(key, (totals.get(key) ?? 0) + Math.round(row.amount * 1000))
  }
  const first = (from || expenses.at(-1)?.date || to).slice(0, 7)
  const last = to.slice(0, 7)
  const keys = [...new Set([first, ...totals.keys(), last])].sort()
  return keys.map(key => ({
    key, label: new Date(key + '-01').toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' }),
    value: (totals.get(key) ?? 0) / 1000,
  }))
}

export function Trend({ data }: { data: ReturnType<typeof months> }) {
  const [index, select] = useState<number | null>(null)
  const peak = Math.max(1, ...data.map(row => row.value))
  const x = (i: number) => data.length === 1 ? 50 : 100 * i / (data.length - 1)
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
      style={{ left: x(i) + '%' }}>{i % Math.ceil(data.length / 6) === 0 ? row.label : ''}</span>)}</div>
  </>
}

export function csvCell(value: string) {
  return '"' + (/^[\s]*[=+@-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"'
}

export function downloadCsv(filename: string, lines: string[]) {
  const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
