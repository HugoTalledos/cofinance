import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getProjectId } from './env.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(`${root}.emulator-data`, { recursive: true })

const child = spawn(
  'npx',
  ['-y', 'firebase-tools@14', 'emulators:start', '--only', 'firestore',
    '--project', getProjectId(), '--import', './.emulator-data', '--export-on-exit'],
  { cwd: root, stdio: 'inherit' }
)
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig))
child.on('exit', (code) => process.exit(code ?? 0))
