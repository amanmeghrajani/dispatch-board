import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Package,
  Truck,
  CircleCheck,
  TriangleAlert,
  Clock3,
  Search,
  ArrowRight,
  ArrowUpRight,
  Pause,
  Play,
  SkipForward,
  MapPin,
  Keyboard,
  X,
  ChevronRight,
  RotateCcw,
  Radio,
} from 'lucide-react'
import { type Board, type Order, type Stage, labels, recovery } from './model'
import { RouteMap } from './RouteMap'
import '@fontsource-variable/inter'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'

const facets = ['all', 'transit', 'queued', 'failed', 'delivered'] as const
const names = { ...labels, all: 'All orders' }
const icons = {
  all: Package,
  queued: Clock3,
  transit: Truck,
  failed: TriangleAlert,
  delivered: CircleCheck,
}
const time = (at: string) =>
  new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
class StaleOrder extends Error {}
class Unconfirmed extends Error {
  constructor() {
    super(
      'No confirmation received. Retry with these instructions to check or complete the recovery.',
    )
  }
}
type RecoveryCommand = { key: string; body: { version: number; action: string; note: string } }
async function post(url: string, data: unknown, key?: string) {
  let response: Response
  try {
    response = await fetch('/api/' + url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    if (key) throw new Unconfirmed()
    throw Error('Simulation did not respond. Check the live feed.')
  }
  if (key && response.status >= 500) throw new Unconfirmed()
  if (response.status === 409)
    throw new StaleOrder('This order has changed. Review the latest timeline.')
  if (!response.ok)
    throw Error(
      (await response.json().catch(() => null))?.error ?? 'Action failed. Reconnect and try again.',
    )
}
function Status({ stage }: { stage: Stage }) {
  const Icon = icons[stage]
  return (
    <span className={'badge ' + stage}>
      <Icon size={13} />
      {labels[stage]}
    </span>
  )
}

function App() {
  const [board, setBoard] = useState<Board>({ orders: [], revision: 0, running: false })
  const [online, setOnline] = useState(false),
    [facet, setFacet] = useState<(typeof facets)[number]>('all')
  const [query, setQuery] = useState(''),
    [selected, select] = useState(4818)
  const [editing, edit] = useState<Order | null>(null),
    [error, report] = useState(''),
    [pending, setPending] = useState(false)
  const [stale, setStale] = useState(false)
  const [retry, setRetry] = useState<RecoveryCommand | null>(null)
  const locked = pending || stale || retry !== null
  const input = useRef<HTMLInputElement>(null),
    modal = useRef<HTMLDialogElement>(null),
    help = useRef<HTMLDialogElement>(null)
  const details = useRef<HTMLElement>(null)
  const queue = useRef<HTMLDivElement>(null)
  const beforeUpdate = useRef<HTMLButtonElement | null>(null)
  const [movedId, setMovedId] = useState<number | null>(null)
  const moved = board.orders.find((o) => o.id === movedId)
  useEffect(() => {
    const feed = new EventSource('/api/live')
    feed.onmessage = (event) => {
      // Capture the actual focus owner before React reconciles the new queue.
      const focused = document.activeElement
      beforeUpdate.current =
        focused instanceof HTMLButtonElement && focused.dataset.stop ? focused : null
      setBoard(JSON.parse(event.data))
      setOnline(true)
    }
    feed.onerror = () => setOnline(false)
    const shortcut = (event: KeyboardEvent) => {
      if (
        document.querySelector('dialog[open]') ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.target === input.current
      )
        return
      if (event.key === '/') {
        event.preventDefault()
        input.current?.focus()
      }
      if (event.key === '?') help.current?.showModal()
    }
    document.addEventListener('keydown', shortcut)
    return () => {
      feed.close()
      document.removeEventListener('keydown', shortcut)
    }
  }, [])
  const visible = board.orders.filter(
    (o) =>
      (facet === 'all' || facet === o.stage) &&
      [o.id, o.stop, o.driver, o.area, o.address]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase().replace(/^#/, '')),
  )
  const order = visible.find((o) => o.id === selected) ?? visible[0]
  function focusRow(index: number) {
    const rows = queue.current?.querySelectorAll<HTMLButtonElement>('.order')
    if (!rows?.length) {
      queue.current?.querySelector('button')?.focus()
      return
    }
    const row = rows[Math.max(0, Math.min(index, rows.length - 1))]
    select(Number(row.dataset.stop))
    row.focus()
  }
  useLayoutEffect(() => {
    const old = beforeUpdate.current
    beforeUpdate.current = null
    // Never steal focus from a search, open dialog or newer user interaction.
    if (!old || old.isConnected || document.activeElement !== document.body) return
    setMovedId(Number(old.dataset.stop))
    if (old.dataset.position !== undefined) focusRow(Number(old.dataset.position))
    else details.current?.focus()
  }, [board])
  const active = board.orders.some((o) => o.stage === 'queued' || o.stage === 'transit')
  const simulate = async (action: string) => {
    report('')
    try {
      await post('simulation', { action })
    } catch (e) {
      report((e as Error).message)
    }
  }
  const clear = () => {
    setQuery('')
    setFacet('all')
    setMovedId(null)
  }
  function showRecovery() {
    setMovedId(null)
    report('')
    setStale(false)
    setRetry(null)
    edit(order)
  }
  useEffect(() => {
    if (editing) modal.current?.showModal()
  }, [editing])
  return (
    <>
      <a className="skip" href="#queue">
        Skip to orders
      </a>
      <header>
        <div className="wrap top">
          <div className="brand">
            <svg viewBox="0 0 42 32" width="38" aria-hidden="true">
              <path fill="#c0fa70" d="M0 4h8l5 15L19 4h7L15 30h-6ZM21 30 32 4h9L29 30Z" />
            </svg>
            Wayline
          </div>
          <span className="divider" />
          <span className="location">
            <MapPin size={16} />
            Bayport <span>/</span> North depot
          </span>
          <span className={'connection ' + (online ? 'on' : '')} role="status">
            <Radio size={16} />
            {online ? 'Live feed' : 'Connecting…'}
          </span>
          <button
            className="keys"
            title="Keyboard shortcuts"
            aria-label="Keyboard shortcuts"
            onClick={() => help.current?.showModal()}
          >
            <Keyboard size={20} />
          </button>
        </div>
      </header>
      <main className="wrap">
        <div className="heading">
          <h1>Dispatch board</h1>
          <div className="simulation">
            <span>Simulation</span>
            <button
              disabled={!online || (!board.running && !active)}
              onClick={() => simulate(board.running ? 'pause' : 'play')}
            >
              {board.running ? <Pause /> : <Play />}
              {board.running ? 'Pause' : 'Play'}
            </button>
            <button disabled={!online || !active} onClick={() => simulate('step')}>
              <SkipForward />
              Next event
            </button>
          </div>
        </div>
        <div className="counts" role="group" aria-label="Filter by status">
          {facets.map((f) => {
            const Icon = icons[f]
            return (
              <button
                className={f}
                aria-pressed={facet === f}
                key={f}
                onClick={() => {
                  setMovedId(null)
                  setFacet(f)
                }}
              >
                <span>
                  <Icon />
                  {names[f]}
                </span>
                <strong>{board.orders.filter((o) => f === 'all' || o.stage === f).length}</strong>
              </button>
            )
          })}
        </div>
        {error && !editing && <p role="alert">{error}</p>}
        <div className="layout">
          <section id="queue" aria-label="Order queue" className="panel">
            <div className="bar">
              <h2>
                Orders <span>{visible.length}</span>
              </h2>
              <label className="search">
                <Search size={17} />
                <input
                  type="search"
                  value={query}
                  ref={input}
                  placeholder="Search orders, stops, couriers"
                  aria-label="Search orders, stops, couriers"
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setQuery('')
                      setMovedId(null)
                    }
                    if (e.key === 'ArrowDown') {
                      e.preventDefault()
                      focusRow(0)
                    }
                  }}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setMovedId(null)
                  }}
                />
                <kbd>/</kbd>
              </label>
            </div>
            <div role="status" className="queue-change">
              {moved && (
                <>
                  <span>
                    <Radio size={16} />
                    Order #{moved.id} is now {labels[moved.stage].toLowerCase()}.
                  </span>
                  <button
                    onClick={() => {
                      setFacet('all')
                      select(moved.id)
                      setMovedId(null)
                      details.current?.focus()
                    }}
                  >
                    View #{moved.id}
                    <ArrowRight size={15} />
                  </button>
                </>
              )}
            </div>
            <div className="row titles" aria-hidden="true">
              <span>Order</span>
              <span>Drop-off</span>
              <span>Courier</span>
              <span>Status</span>
              <span>Updated</span>
            </div>
            <div className="list" ref={queue}>
              {visible.map((o, i) => (
                <button
                  key={o.id}
                  data-stop={o.id}
                  data-position={i}
                  className="order row"
                  aria-pressed={order.id === o.id}
                  onKeyDown={(event) => {
                    const next = (
                      {
                        ArrowDown: i + 1,
                        ArrowUp: i - 1,
                        Home: 0,
                        End: visible.length - 1,
                      } as Record<string, number>
                    )[event.key]
                    if (next !== undefined) {
                      event.preventDefault()
                      focusRow(next)
                    }
                  }}
                  onClick={() => {
                    setMovedId(null)
                    select(o.id)
                    if (window.matchMedia('(max-width: 900px)').matches) details.current?.focus()
                  }}
                >
                  <b className="mono">#{o.id}</b>
                  <span className="stop">
                    {o.stop}
                    <small>{o.area}</small>
                  </span>
                  <span className="driver">{o.driver}</span>
                  <Status stage={o.stage} />
                  <time>{time(o.events[0].at)}</time>
                  <ChevronRight className="chev" size={16} />
                </button>
              ))}
              {!visible.length && (
                <div className="empty">
                  {board.revision ? (
                    <>
                      <p>No matching orders</p>
                      <button
                        onClick={() => {
                          clear()
                          input.current?.focus()
                        }}
                      >
                        Clear filters
                      </button>
                    </>
                  ) : (
                    <p>Connecting to the depot…</p>
                  )}
                </div>
              )}
            </div>
          </section>
          <section className="panel detail" tabIndex={-1} ref={details} aria-label="Selected order">
            {order ? (
              <>
                <div className="summary">
                  <div>
                    <h2>
                      Order <span className="mono">#{order.id}</span>
                    </h2>
                    <Status stage={order.stage} />
                  </div>
                  <p>
                    {order.stop} <span>·</span> {order.address}
                  </p>
                </div>
                <RouteMap order={order} />
                <div className="courier">
                  <span className="initials">{order.driver.split(' ').map((n) => n[0])}</span>
                  <div>
                    <small>Courier</small>
                    {order.driver}
                  </div>
                  <div className="district">
                    <small>Service area</small>
                    {order.area}
                  </div>
                </div>
                {order.stage === 'failed' && (
                  <div className="exception" key={order.id}>
                    <span>
                      <TriangleAlert size={18} />
                      {order.events[0].note}
                    </span>
                    <button
                      className="primary"
                      data-stop={order.id}
                      disabled={!online}
                      onClick={showRecovery}
                    >
                      Recover <ArrowRight size={16} />
                    </button>
                  </div>
                )}
                <div className="timeline">
                  <h3>Order timeline</h3>
                  <ol aria-live="polite" aria-relevant="additions text">
                    {order.events.map((e, i) => (
                      <li key={order.id + '-' + (order.version - i)} className={e.stage}>
                        <time>{time(e.at)}</time>
                        <i />
                        <div>
                          {e.title}
                          <small>{e.note}</small>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
                <a href="#queue" className="back">
                  Back to orders <ArrowUpRight size={16} />
                </a>
              </>
            ) : (
              <div className="empty">Choose an order to see its route and timeline.</div>
            )}
          </section>
        </div>
        <footer>
          Wayline Logistics · Fictional depot and routes<span>Times shown in your local zone</span>
        </footer>
      </main>
      <dialog
        ref={modal}
        aria-labelledby="recover"
        onCancel={(event) => {
          if (pending) event.preventDefault()
        }}
        onClose={() => {
          // The trigger may have disappeared while a dispatcher was reading the dialog.
          const latest = board.orders.find((item) => item.id === editing?.id)
          if (editing && (stale || latest?.version !== editing.version)) {
            clear()
            select(editing.id)
            details.current?.focus()
          }
          edit(null)
          setRetry(null)
          report('')
        }}
      >
        {editing && (
          <form
            onSubmit={async (event) => {
              event.preventDefault()
              if (stale) {
                modal.current?.close()
                return
              }
              if (pending || !online) return
              const data = new FormData(event.currentTarget)
              const command = retry ?? {
                key: crypto.randomUUID(),
                body: {
                  version: editing.version,
                  action: String(data.get('action')),
                  note: String(data.get('note')),
                },
              }
              setPending(true)
              report('')
              try {
                await post('orders/' + editing.id + '/recovery', command.body, command.key)
                clear()
                select(editing.id)
                modal.current?.close()
                details.current?.focus()
              } catch (e) {
                setRetry(e instanceof Unconfirmed ? command : null)
                setStale(e instanceof StaleOrder)
                report((e as Error).message)
              } finally {
                setPending(false)
              }
            }}
          >
            <button
              className="close"
              type="button"
              aria-label="Cancel"
              disabled={pending}
              onClick={() => modal.current?.close()}
            >
              <X />
            </button>
            <h2 id="recover">Recover #{editing.id}</h2>
            <p>
              {editing.stop} · {editing.events[0].note}
            </p>
            <label>
              Next action
              <select name="action" disabled={locked}>
                {recovery.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            <label>
              Courier instructions
              <textarea
                disabled={locked}
                name="note"
                required
                minLength={3}
                maxLength={140}
                placeholder="Where should the courier go?"
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={pending || (!stale && !online)}>
              <RotateCcw size={16} />
              {pending
                ? 'Confirming…'
                : stale
                  ? 'Review timeline'
                  : retry
                    ? 'Retry same recovery'
                    : 'Confirm recovery'}
            </button>
          </form>
        )}
      </dialog>
      <dialog ref={help} aria-label="Keyboard shortcuts">
        <button className="close" aria-label="Close" onClick={() => help.current?.close()}>
          <X />
        </button>
        <h2>Keyboard shortcuts</h2>
        <p>
          <kbd>/</kbd> Search by ID, stop, area or courier
        </p>
        <p>
          <kbd>↓</kbd> From search, select the first result
        </p>
        <p>
          <kbd>↑</kbd> <kbd>↓</kbd> Select an adjacent order
        </p>
        <p>
          <kbd>Home</kbd> <kbd>End</kbd> Jump to first or last order
        </p>
        <p>
          <kbd>Esc</kbd> Close a dialog or clear search
        </p>
      </dialog>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
