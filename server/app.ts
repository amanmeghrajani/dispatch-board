import express, { type Response } from 'express'
import { z } from 'zod'
import { recovery, type Board } from '../src/model.ts'
import { orders, step, recover } from './store.ts'

const request = z
  .object({
    version: z.number().int().positive().max(2147483647),
    action: z.enum(recovery),
    note: z
      .string()
      .trim()
      .min(3)
      .max(140)
      .refine((value) => !value.includes('\0')),
  })
  .strict()
export function createApp(auto = true) {
  const app = express()
  app.use(express.json({ limit: '4kb' }))
  app.use((req, res, next) => {
    if (req.method === 'POST' && !req.is('application/json')) return res.sendStatus(415)
    next()
  })
  let running = auto,
    revision = 0
  const clients = new Set<Response>()
  // Serialize reads to prevent slower snapshots overtaking a newer publication.
  let chain = Promise.resolve()
  function publish() {
    const send = chain.then(async () => {
      const state: Board = { orders: await orders(), running, revision: ++revision }
      for (const res of clients) res.write(`data: ${JSON.stringify(state)}\n\n`)
    })
    chain = send.catch(() => {
      for (const res of clients) res.end()
      clients.clear()
    })
    return send
  }
  app.get('/api/orders', async (_req, res) => {
    res.json(await orders())
  })
  app.get('/api/live', async (_req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders()
    clients.add(res)
    res.on('close', () => clients.delete(res))
    await publish()
  })
  app.post('/api/orders/:id/recovery', async (req, res) => {
    const input = request.safeParse(req.body)
    const key = z.uuid().optional().safeParse(req.get('Idempotency-Key'))
    if (!key.success) return res.status(400).json({ error: 'Recovery key must be a UUID.' })
    const id = z.coerce.number().int().min(1).max(2147483647).safeParse(req.params.id)
    if (!id.success || !input.success)
      return res.status(400).json({ error: 'Choose a recovery and add a note (3–140 characters).' })
    const { version, action, note } = input.data
    const back = action === recovery[2]
    const result = await recover(
      id.data,
      version,
      {
        stage: back ? 'queued' : 'transit',
        title: back ? 'Returned to queue' : 'Retry dispatched',
        note: action + ' · ' + note,
      },
      key.data,
    )
    if (result === 'conflict')
      return res.status(409).json({ error: 'This order has changed. Review the latest timeline.' })
    if (result === 'replayed') res.set('Idempotency-Replayed', 'true')
    await publish()
    res.sendStatus(204)
  })
  app.post('/api/simulation', async (req, res) => {
    const action = z.enum(['play', 'pause', 'step']).safeParse(req.body?.action)
    if (!action.success) return res.sendStatus(400)
    if (action.data === 'step') await step()
    else running = action.data === 'play'
    await publish()
    res.sendStatus(204)
  })
  app.use(express.static('dist'))
  const timer = setInterval(async () => {
    for (const res of clients) res.write(': heartbeat\n\n')
    if (running && clients.size) {
      try {
        if (!(await step())) running = false
        await publish()
      } catch (error) {
        console.error(error)
      }
    }
  }, 18000)
  return {
    app,
    dispose: () => {
      clearInterval(timer)
      for (const res of clients) res.end()
    },
  }
}
