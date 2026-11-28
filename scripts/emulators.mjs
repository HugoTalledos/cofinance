import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getProjectId } from './env.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(`${root}.emulator-data`, { recursive: true })

const child = spawn(
  'npx',
  // Config dentro de emulator/: un `firebase deploy` desde la raíz no encuentra firebase.json.
  // Las rutas de firebase.json son relativas a emulator/; --import es relativo al cwd (raíz).
  ['-y', 'firebase-tools@14', 'emulators:start', '--only', 'firestore',
    '--config', 'emulator/firebase.json',
    '--project', getProjectId(), '--import', './.emulator-data', '--export-on-exit'],
  { cwd: root, stdio: 'inherit' }
)
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig))
child.on('exit', (code) => process.exit(code ?? 0))
