import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { createApp } from '../server/app.ts'
import { pool, seed, seedOrders, orders } from '../server/store.ts'

const { app, dispose } = createApp(false)
const server = app.listen(0, '127.0.0.1')
let url: string
before(async () => {
  if (!server.listening) await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address === 'object')
  url = 'http://127.0.0.1:' + address.port + '/api'
  await seed()
})
afterEach(async () => {
  // The test runner owns a disposable, socket-only PostgreSQL cluster.
  await pool.query('TRUNCATE history, orders')
  await seedOrders()
})
after(async () => {
  dispose()
  server.close()
  await pool.end()
})
const post = (path: string, data: unknown, key?: string) =>
  fetch(url + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: JSON.stringify(data),
  })
const path = '/orders/4818/recovery'
const payload = { action: 'Meet at entrance', version: 4, note: 'Call on arrival' }
test('ordered event history reflects the current stage', async () => {
  const data = await (await fetch(url + '/orders')).json()
  assert.equal(data.length, 12)
  for (const row of data) {
    assert.equal(row.events[0].stage, row.stage)
    assert.equal(row.version, row.events.length)
  }
})
test('rejects malformed and stale recovery commands', async () => {
  assert.equal((await post(path, { ...payload, note: '  ' })).status, 400)
  assert.equal((await post(path, { ...payload, note: 'Gate\0B' })).status, 400)
  assert.equal((await post(path, { ...payload, version: 1 })).status, 409)
  assert.equal((await post('/orders/4817/recovery', { ...payload, version: 3 })).status, 409)
  assert.equal((await post('/simulation', { action: 'erase' })).status, 400)
  assert.equal((await post(path, payload, 'not-a-uuid')).status, 400)
  assert.equal((await post(path, { ...payload, version: 2 ** 31 })).status, 400)
})
test('two dispatchers racing on one failure create exactly one event', async () => {
  const responses = await Promise.all([post(path, payload), post(path, payload)])
  assert.deepEqual(responses.map((r) => r.status).sort(), [204, 409])
  const first = (await orders())[0]
  assert.equal(first.version, 5)
  assert.equal(first.events.length, 5)
  assert.equal(first.events[0].title, 'Retry dispatched')
})
test(
  'live subscription gets an initial snapshot then a delivered retry',
  { timeout: 4000 },
  async () => {
    assert.equal((await post(path, payload)).status, 204)
    const abort = new AbortController()
    try {
      const response = await fetch(url + '/live', { signal: abort.signal })
      const stream = response.body!.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = ''
      async function read() {
        while (!buffer.includes('\n\n')) buffer += (await stream.read()).value
        const end = buffer.indexOf('\n\n')
        const packet = JSON.parse(buffer.substring(6, end))
        buffer = buffer.substring(end + 2)
        return packet
      }
      const before = await read()
      assert.equal(before.orders[0].stage, 'transit')
      await post('/simulation', { action: 'step' })
      const after = await read()
      assert(after.revision > before.revision)
      assert.equal(after.orders[0].stage, 'delivered')
    } finally {
      abort.abort()
    }
  },
)
test('returning a failure to the queue retains the failed attempt', async () => {
  assert.equal(
    (await post('/orders/4813/recovery', { ...payload, action: 'Return to depot' })).status,
    204,
  )
  const order = (await orders()).find((o) => o.id === 4813)!
  assert.equal(order.stage, 'queued')
  assert.equal(order.events[1].stage, 'failed')
})

test('identical concurrent recovery requests share one durable receipt, even after delivery', async () => {
  const key = randomUUID()
  const results = await Promise.all(Array.from({ length: 6 }, () => post(path, payload, key)))
  assert.deepEqual(
    results.map((r) => r.status),
    Array(6).fill(204),
  )
  assert.equal(results.filter((r) => r.headers.get('Idempotency-Replayed') === 'true').length, 5)
  assert.equal((await post('/simulation', { action: 'step' })).status, 204)
  const delayed = await post(path, payload, key)
  assert.equal(delayed.status, 204)
  assert.equal(delayed.headers.get('Idempotency-Replayed'), 'true')
  const [order] = await orders()
  assert.equal(order.stage, 'delivered')
  assert.equal(order.version, 6)
  assert.equal(order.events.filter((e) => e.title === 'Retry dispatched').length, 1)
  assert(!JSON.stringify(order).includes(key))
})

test('receipts require the same order, version, action and trimmed note', async () => {
  const key = randomUUID()
  assert.equal((await post(path, payload, key)).status, 204)
  assert.equal((await post(path, { ...payload, note: '  Call on arrival ' }, key)).status, 204)
  for (const change of [{ version: 5 }, { action: 'Return to depot' }, { note: 'Try again' }])
    assert.equal((await post(path, { ...payload, ...change }, key)).status, 409)
  assert.equal((await post(path, payload, randomUUID())).status, 409)
  assert.equal((await post(path, payload)).status, 409)
  assert.equal((await post('/orders/4817/recovery', payload, key)).status, 409)
  assert.equal((await orders())[0].events.length, 5)
})
