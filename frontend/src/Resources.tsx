import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import routes from '../../contracts/routes.json'
import { auth } from './auth'
import { request } from './api'
import { Field } from './Field'
import { compress } from './Projects'
import './resources.css'

const room = z.object({
  id: z.uuid(), name: z.string(), location: z.string(), capacity: z.number().nullable(),
  equipment: z.string(), photo: z.string().nullable(), available: z.boolean(), kind: z.enum(['ROOM', 'LAPTOP']),
})
const slot = z.object({ roomId: z.uuid(), startsAt: z.string(), endsAt: z.string() })
const reservation = slot.extend({ id: z.uuid() })
const schedule = z.object({ rooms: z.array(room), reservations: z.array(reservation), occupied: z.array(slot) })
type Room = z.infer<typeof room>
type Slot = z.infer<typeof slot>
type Reservation = z.infer<typeof reservation>
type Change = { url: string; method: 'POST' | 'PATCH' | 'DELETE'; data?: object }
const today = () => new Date().toLocaleDateString('sv-SE')
const shift = (date: string, days: number) => {
  const value = new Date(date)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}
const dateTime = (value: string) => new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
const time = (value: string) => value.slice(11, 16)
const hour = (day: string, h: number) => h === 24 ? shift(day, 1) + 'T00:00' : day + 'T' + String(h).padStart(2, '0') + ':00'
const overlaps = (s: Slot, start: string, end: string) => s.startsAt < end + ':00' && s.endsAt > start + ':00'
const show = (dialog: HTMLDialogElement | null) => { if (dialog && !dialog.open) dialog.showModal() }

export function Resources({ projectId, archived }: { projectId: string; archived: boolean }) {
  const cache = useQueryClient()
  const path = routes.resources.replace('{id}', projectId)
  const [day, setDay] = useState(today)
  const [week, setWeek] = useState(false)
  const [roomId, setRoomId] = useState('')
  const [next, setNext] = useState(false)
  const [draft, setDraft] = useState<Slot | null>(null)
  const [moving, setMoving] = useState<Reservation | null>(null)
  const [inventory, setInventory] = useState<Room | 'new' | null>(null)
  const start = week ? shift(day, -((new Date(day).getUTCDay() + 6) % 7)) : day
  const end = shift(start, week ? 7 : 1)
  const url = path + '?from=' + start + '&to=' + end
  const query = useQuery({ queryKey: [path, start, end], queryFn: ({ signal }) => request(url, schedule, signal) })
  const save = useMutation({
    mutationFn: ({ url, method, data }: Change) => request(url, z.union([z.null(), room, reservation]),
      undefined, { method, data }),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: [path] })
      setMoving(null)
      setInventory(null)
      setDraft(null)
    },
    onError: () => query.refetch(),
  })
  if (query.isPending) return <p>Chargement…</p>
  if (query.isError) return <p role="alert">Impossible de charger les réservations.</p>
  const { rooms, reservations, occupied } = query.data
  const preferred = reservations.find(r => overlaps(r, hour(day, 0), hour(day, 24))) ?? reservations[0]
  const current = rooms.find(r => r.id === roomId) ?? rooms.find(r => r.id === preferred?.roomId)
    ?? rooms.find(r => r.available) ?? rooms[0]
  const manage = auth.hasRealmRole('SM') && !archived
  const slots = [...reservations, ...occupied].filter(s => s.roomId === current?.id)
  const upcoming = reservations.filter(r => new Date(r.startsAt).getTime() > Date.now())
  const visible = next ? upcoming : reservations
  const select = (id: string) => { setRoomId(id); setDraft(null); save.reset() }
  const visibleRooms = rooms.filter(r => r.kind === current?.kind)
  return <section className="resources">
    <div className="resource-toolbar">
      <h2>Inventaire · {rooms.length} ressources</h2>
      {(['ROOM', 'LAPTOP'] as const).map(kind => {
        const group = rooms.filter(r => r.kind === kind)
        return <button key={kind} aria-pressed={current?.kind === kind} disabled={!group.length}
          onClick={() => select((group.find(r => r.available) ?? group[0]).id)}>
          {kind === 'ROOM' ? 'Salles' : 'Portables'} ({group.length})
        </button>
      })}
      {manage && <button onClick={() => { save.reset(); setInventory('new') }}>Ajouter une ressource</button>}
    </div>
    <div className="room-grid">
      {visibleRooms.map(r => {
        const busy = [...reservations, ...occupied].some(s => s.roomId === r.id && overlaps(s, hour(day, 0), hour(day, 24)))
        return <article key={r.id} className={r.id === current?.id ? 'chosen' : ''}>
          {r.photo && <img src={r.photo} alt={r.name} />}
          <div className="room-info">
            <h2><button className="resource-name" aria-pressed={current?.id === r.id} onClick={() => select(r.id)}>{r.name}</button></h2>
            <p>{r.location || 'Localisation à préciser'} · {r.kind === 'LAPTOP' ? 'Ordinateur portable' : r.capacity ? r.capacity + ' places' : 'Capacité à préciser'}</p>
            <p>{r.equipment || 'Équipement à préciser'}</p>
            <span className={r.available && !busy ? 'free' : 'occupied'}>
              {!r.available ? 'Hors service' : busy ? 'Créneaux occupés' : 'Libre le ' + day.split('-').reverse().join('/')}
            </span>
            <div className="resource-toolbar">
              <button aria-pressed={current?.id === r.id} onClick={() => select(r.id)}>Calendrier</button>
              {manage && <button onClick={() => { save.reset(); setInventory(r) }}>Modifier la ressource</button>}
            </div>
          </div>
        </article>
      })}
    </div>
    {current && <article>
      <div className="resource-toolbar">
        <h2>{current.name}</h2>
        <button aria-pressed={!week} onClick={() => setWeek(false)}>Jour</button>
        <button aria-pressed={week} onClick={() => setWeek(true)}>Semaine</button>
      </div>
      <div className="resource-toolbar dates">
        <button aria-label="Période précédente" onClick={() => setDay(shift(day, week ? -7 : -1))}>←</button>
        <input type="date" aria-label="Date du calendrier" value={day} onChange={e => { if (e.target.value) setDay(e.target.value) }} />
        <button aria-label="Période suivante" onClick={() => setDay(shift(day, week ? 7 : 1))}>→</button>
        <button onClick={() => setDay(today())}>Aujourd’hui</button>
      </div>
      <div className="slot-key"><span>Libre</span><span>Ce projet</span><span>Occupé</span></div>
      {current.available ? <div className="calendar">
        {Array.from({ length: week ? 7 : 1 }, (_, i) => {
          const date = shift(start, i)
          return <div key={date} className="calendar-day">
            <b>{new Date(date).toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' })}</b>
            <div className="hours">
              {Array.from({ length: 24 }, (_, h) => {
                const startsAt = hour(date, h)
                const endsAt = hour(date, h + 1)
                const busy = slots.filter(s => overlaps(s, startsAt, endsAt))
                const own = busy.some(s => 'id' in s)
                const state = busy.length ? own ? 'Ce projet' : 'Occupé' : 'Libre'
                const label = date + ' · ' + time(startsAt) + ' – ' + time(endsAt) + ' · ' + state
                return <button key={h} className={busy.length ? own ? 'own' : 'occupied' : 'free'}
                  title={label} aria-label={label} disabled={!!busy.length || archived}
                  onClick={() => {
                    save.reset()
                    setDraft({ roomId: current.id, startsAt, endsAt })
                    document.getElementById('reserve')?.scrollIntoView({ block: 'center' })
                  }}>{time(startsAt).slice(0, 2)}</button>
              })}
            </div>
            {slots.filter(s => overlaps(s, hour(date, 0), hour(date, 24))).map((s, index) => <small key={index}>
              {s.startsAt.slice(0, 10) < date ? '00:00' : time(s.startsAt)} – {s.endsAt.slice(0, 10) > date ? '24:00' : time(s.endsAt)}
              {' · ' + ('id' in s ? 'Ce projet' : 'Occupé')}
            </small>)}
          </div>
        })}
      </div> : <p>Ressource temporairement indisponible.</p>}
    </article>}
    {!archived && <article id="reserve">
      <h2>Réserver une ressource</h2>
      {rooms.some(r => r.available) ? <Booking key={draft?.startsAt ?? 'manual'} rooms={rooms} select={select}
        initial={draft} roomId={current?.available ? current.id : undefined} busy={save.isPending}
        submit={data => save.mutate({ url: path, method: 'POST', data })} /> : <p>Aucune ressource disponible.</p>}
      {!moving && !inventory && save.isError && <p role="alert">{save.error.message}</p>}
      {!moving && !inventory && save.isSuccess && <p role="status">Enregistrement confirmé.</p>}
    </article>}
    <div className="resource-toolbar">
      <h2>Réservations du projet</h2>
      <button aria-pressed={next} onClick={() => setNext(!next)}>Prochaines ({upcoming.length})</button>
    </div>
    {!visible.length && <p>{next ? 'Aucune réservation à venir.' : 'Aucune réservation.'}</p>}
    {visible.map(r => <article key={r.id} className="reservation">
      <h2>{rooms.find(item => item.id === r.roomId)?.name}</h2>
      <p>Du {dateTime(r.startsAt)} au {dateTime(r.endsAt)}</p>
      {manage && <div className="resource-toolbar">
        <button onClick={() => { save.reset(); setMoving(r) }}>Déplacer</button>
        <button disabled={save.isPending} onClick={() => {
          if (window.confirm('Annuler cette réservation ?')) save.mutate({ url: path + '/' + r.id, method: 'DELETE' })
        }}>Annuler la réservation</button>
      </div>}
    </article>)}
    {moving && <dialog ref={show} className="project-dialog" onCancel={() => setMoving(null)} aria-label="Déplacer la réservation">
      <h2>Déplacer la réservation</h2>
      <Booking rooms={rooms} initial={moving} busy={save.isPending} submit={data =>
        save.mutate({ url: path + '/' + moving.id, method: 'PATCH', data })} />
      {save.isError && <p role="alert">{save.error.message}</p>}
      <button disabled={save.isPending} onClick={() => setMoving(null)}>Fermer</button>
    </dialog>}
    {inventory && <RoomEditor item={inventory === 'new' ? undefined : inventory} busy={save.isPending}
      error={save.error?.message} close={() => setInventory(null)} submit={save.mutate} />}
  </section>
}

function Booking({ rooms, initial, roomId, submit, busy, select }: {
  rooms: Room[]; initial: Slot | null; roomId?: string; submit: (data: object) => void; busy: boolean
  select?: (id: string) => void
}) {
  return <form className="booking" onSubmit={e => {
    e.preventDefault()
    submit(Object.fromEntries(new FormData(e.currentTarget)))
  }}>
    <label>Ressource<select name="roomId" required value={select ? roomId ?? '' : undefined}
      onChange={select ? e => select(e.target.value) : undefined} defaultValue={select ? undefined : initial?.roomId}>
      {select && !roomId && <option value="" disabled>Choisir une ressource</option>}
      {rooms.filter(r => r.available).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
    </select></label>
    <Field type="datetime-local" name="startsAt" label="Début" required defaultValue={initial?.startsAt.slice(0, 16)} />
    <Field type="datetime-local" name="endsAt" label="Fin" required defaultValue={initial?.endsAt.slice(0, 16)} />
    <button disabled={busy}>{initial && 'id' in initial ? 'Enregistrer le déplacement' : 'Réserver'}</button>
  </form>
}

function RoomEditor({ item, busy, error, close, submit }: {
  item?: Room; busy: boolean; error?: string; close: () => void; submit: (change: Change) => void
}) {
  const [kind, setKind] = useState(item?.kind ?? 'ROOM')
  const [photo, setPhoto] = useState(item?.photo ?? null)
  const [upload, setUpload] = useState(false)
  const [problem, setProblem] = useState('')
  const url = '/rooms' + (item ? '/' + item.id : '')
  return <dialog ref={show} className="project-dialog" onCancel={close} aria-label={item ? 'Modifier la ressource' : 'Ajouter une ressource'}>
    <h2>{item ? 'Modifier la ressource' : 'Ajouter une ressource'}</h2>
    <form onSubmit={e => {
      e.preventDefault()
      const data = Object.fromEntries(new FormData(e.currentTarget))
      submit({ url, method: item ? 'PATCH' : 'POST', data: { ...data, photo, capacity: Number(data.capacity), available: data.available === 'yes' } })
    }}>
      <label>Type<select name="kind" value={kind} onChange={e => setKind(e.target.value as Room['kind'])}>
        <option value="ROOM">Salle</option><option value="LAPTOP">Ordinateur portable</option>
      </select></label>
      <Field name="name" label="Nom de la ressource" required maxLength={100} defaultValue={item?.name} />
      <Field name="location" label="Localisation" maxLength={150} defaultValue={item?.location} />
      {kind === 'ROOM' ? <Field type="number" name="capacity" label="Capacité" required min={1} max={10000} defaultValue={item?.capacity ?? ''} />
        : <input type="hidden" name="capacity" value="1" />}
      <Field name="equipment" label="Équipement" maxLength={500} defaultValue={item?.equipment} />
      <label>Disponibilité<select name="available" defaultValue={item?.available === false ? 'no' : 'yes'}>
        <option value="yes">Disponible</option><option value="no">Hors service</option>
      </select></label>
      <Field type="file" label="Photo" accept="image/jpeg,image/png,image/webp" onChange={async e => {
        const file = e.target.files?.[0]
        if (!file) return
        setUpload(true)
        setProblem('')
        try { setPhoto(await compress(file)) }
        catch { setProblem('Choisissez une image JPG, PNG ou WebP de 8 Mo maximum.') }
        finally { setUpload(false) }
      }} />
      {photo && <img className="preview" src={photo} alt="Aperçu de la ressource" />}
      <button disabled={busy || upload}>Enregistrer la ressource</button>
    </form>
    {(error || problem) && <p role="alert">{error || problem}</p>}
    <div className="resource-toolbar">
      <button disabled={busy} onClick={close}>Fermer</button>
      {item && <button disabled={busy} onClick={() => {
        if (confirm('Supprimer la ressource ' + item.name + ' de l’inventaire partagé ?')) submit({ url, method: 'DELETE' })
      }}>Supprimer la ressource</button>}
    </div>
  </dialog>
}
