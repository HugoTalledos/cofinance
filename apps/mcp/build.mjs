import { readFileSync } from 'node:fs'
import { build } from 'esbuild'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
// @cofinance/core se publica como TS sin compilar: se empaqueta. El resto queda externo
// y se instala en la imagen (dependencies de apps/mcp; firebase se resuelve vía core).
const external = [...Object.keys(pkg.dependencies), 'firebase', 'firebase/*']
  .filter(name => name !== '@cofinance/core')

await build({
  entryPoints: ['src/main.ts'],
  outfile: 'dist/main.js',
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
  sourcemap: true,
  external
})
