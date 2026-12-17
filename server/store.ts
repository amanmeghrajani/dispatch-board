import { readFileSync } from 'node:fs'
import { Pool } from 'pg'
import type { Order, Stage, Entry } from '../src/model.ts'

if (!process.env.WAYLINE_SOCKET) throw Error('Start through npm start to isolate PostgreSQL')
export const pool = new Pool({
  host: process.env.WAYLINE_SOCKET,
  port: 5432,
  user: 'demo',
  database: 'postgres',
  ssl: false,
})
const stops = [
  ['Harbor Books', '17 Quay Street', 'Old Port', 'Ivy Chen', 'failed'],
  ['Fern & Finch', '204 Alder Way', 'North Loop', 'Luis Park', 'transit'],
  ['Beacon Studio', '52 Lantern Row', 'Beacon', 'Aya Bell', 'queued'],
  ['West Pier Market', '6 West Pier', 'Old Port', 'Noah Reed', 'transit'],
  ['Kiln Coffee', '130 Ash Street', 'Midtown', 'Zoe Stone', 'delivered'],
  ['The Print Room', '23 Letter Lane', 'Midtown', 'Kai Fox', 'failed'],
  ['June Bakery', '84 Glass Road', 'Beacon', 'Aya Bell', 'transit'],
  ['Moss Supply', '156 Kite Way', 'North Loop', 'Luis Park', 'queued'],
  ['Tide Workshop', '32 Cove Drive', 'Old Port', 'Ivy Chen', 'delivered'],
  ['Atlas Cycles', '81 Lake Street', 'North Loop', 'Kai Fox', 'queued'],
  ['Ferry House', '5 Orchard Way', 'Midtown', 'Noah Reed', 'delivered'],
  ['Paper Crane', '127 Wall Street', 'Beacon', 'Zoe Stone', 'transit'],
] as const

export async function seed() {
  await pool.query(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
  await seedOrders()
}

export async function seedOrders() {
  for (const [i, [stop, address, area, driver, state]] of stops.entries()) {
    const events: [Stage, string, string][] = [
      ['queued', 'Order received', 'North depot · Bayport'],
      ['queued', 'Courier assigned', driver],
    ]
    if (state !== 'queued')
      events.push(['transit', 'Out for delivery', 'Parcel collected at dock 3'])
    if (state === 'failed')
      events.push([
        'failed',
        'Delivery failed',
        i ? 'Recipient unavailable' : 'Side entrance locked',
      ])
    if (state === 'delivered') events.push(['delivered', 'Delivered', 'Handed to recipient'])
    const id = 4818 - i
    await pool.query('INSERT INTO orders VALUES($1,$2,$3,$4,$5,$6,$7)', [
      id,
      stop,
      address,
      area,
      driver,
      state,
      events.length,
    ])
    for (const [j, [stage, title, note]] of events.entries()) {
      const at = new Date(Date.now() - (51 + i * 2 - [0, 5, 17, 46][j]) * 60000)
      await pool.query(
        'INSERT INTO history(order_id,version,at,stage,title,note) VALUES($1,$2,$3,$4,$5,$6)',
        [id, j + 1, at, stage, title, note],
      )
    }
  }
}

export async function orders(): Promise<Order[]> {
  return (
    await pool.query(`SELECT o.*, json_agg(json_build_object('at',h.at,'title',h.title,'note',h.note,'stage',h.stage)
 ORDER BY h.version DESC) events FROM orders o JOIN history h ON h.order_id=o.id
 GROUP BY o.id ORDER BY o.id DESC`)
  ).rows
}

// The update and matching history entry share one statement. PostgreSQL rechecks
// the predicates after a competing transaction releases its row lock.
export async function transition(
  id: number,
  version: number,
  from: Stage,
  entry: Omit<Entry, 'at'>,
  recoveryKey?: string,
) {
  const result = await pool.query(
    `WITH moved AS (
 UPDATE orders SET stage=$4,version=version+1 WHERE id=$1 AND version=$2 AND stage=$3
 AND ($7::uuid IS NULL OR NOT EXISTS (
   SELECT 1 FROM history WHERE order_id=$1 AND recovery_key=$7))
 RETURNING id,version,stage)
 INSERT INTO history(order_id,version,stage,title,note,recovery_key)
 SELECT id,version,stage,$5,$6,$7 FROM moved`,
    [id, version, from, entry.stage, entry.title, entry.note, recoveryKey],
  )
  return result.rowCount === 1
}

export async function recover(id: number, version: number, entry: Omit<Entry, 'at'>, key?: string) {
  if (await transition(id, version, 'failed', entry, key)) return 'applied'
  if (!key) return 'conflict'

  // A competing UPDATE may have committed while we waited for its lock. A new
  // READ COMMITTED statement sees that receipt, even if the stop has moved on.
  const receipt = await pool.query(
    `SELECT version,note FROM history WHERE order_id=$1 AND recovery_key=$2`,
    [id, key],
  )
  const match = receipt.rows[0]
  return match && match.version === version + 1 && match.note === entry.note
    ? 'replayed'
    : 'conflict'
}

export async function step() {
  const next = (await orders()).filter((o) => o.stage === 'queued' || o.stage === 'transit')
  // Give a recovery priority so its outcome can be demonstrated in one step.
  const order = next.find((o) => o.events[0].title === 'Retry dispatched') ?? next[0]
  if (!order) return false
  const event: Omit<Entry, 'at'> =
    order.stage === 'queued'
      ? { stage: 'transit', title: 'Out for delivery', note: 'Parcel collected at dock 3' }
      : order.id % 4 === 1 && order.events.length === 3
        ? { stage: 'failed', title: 'Delivery failed', note: 'Recipient unavailable' }
        : { stage: 'delivered', title: 'Delivered', note: 'Handed to recipient' }
  return transition(order.id, order.version, order.stage, event)
}
