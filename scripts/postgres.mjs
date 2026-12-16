// A fresh, socket-only cluster for every run. Never connect to a developer's database.
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'

const bin = execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim()
const root = mkdtempSync('/tmp/wayline-')
const run = (command, ...args) => execFileSync(join(bin, command), args, { stdio: 'inherit' })
const data = join(root, 'db')
let started = false
try {
  run(
    'initdb',
    '-D',
    data,
    '-A',
    'trust',
    '-U',
    'demo',
    '-E',
    'UTF8',
    '--locale=C',
    '--no-sync',
    '--no-instructions',
  )
  run(
    'pg_ctl',
    '-D',
    data,
    '-l',
    join(root, 'postgres.log'),
    '-o',
    `-c listen_addresses='' -k ${root}`,
    '-w',
    'start',
  )
  started = true
  const mode = process.argv[2]
  const args = mode === 'test' ? ['--test', 'tests/api.test.ts'] : ['server/index.ts']
  const child = spawn(process.execPath, ['--import', 'tsx', ...args], {
    stdio: 'inherit',
    env: { ...process.env, WAYLINE_SOCKET: root },
  })
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
  const [code, signal] = await once(child, 'exit')
  process.exitCode = code ?? (signal === 'SIGINT' ? 0 : 1)
} finally {
  if (started) run('pg_ctl', '-D', data, '-m', 'fast', '-w', 'stop')
  rmSync(root, { recursive: true, force: true })
}
