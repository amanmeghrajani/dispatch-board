import { createApp } from './app.ts'
import { seed, pool } from './store.ts'
await seed()
const { app, dispose } = createApp(process.env.PAUSED !== '1')
const port = Number(process.env.PORT ?? 4311)
const server = app.listen(port, '127.0.0.1', () =>
  console.log('Wayline · http://127.0.0.1:' + port),
)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    dispose()
    server.close(() => pool.end())
  })
