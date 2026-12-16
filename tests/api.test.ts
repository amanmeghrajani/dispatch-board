import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../server/app.ts'
import { pool, seed, orders } from '../server/store.ts'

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
after(async () => {
  dispose()
  server.close()
  await pool.end()
})
const post = (path: string, data: unknown) =>
  fetch(url + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
  assert.equal((await post(path, { ...payload, version: 1 })).status, 409)
  assert.equal((await post('/orders/4817/recovery', { ...payload, version: 3 })).status, 409)
  assert.equal((await post('/simulation', { action: 'erase' })).status, 400)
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
