import { getProjectId } from './env.mjs'

const projectId = getProjectId()
const base = `http://localhost:8080/v1/projects/${projectId}/databases/(default)/documents`
const now = Date.now()

const s = (v) => ({ stringValue: v })
const n = (v) => ({ integerValue: String(v) })

const docs = [
  ['categories', 'seed-mercado', { userId: s('seed'), name: s('Mercado'), budget: n(800000), createdAt: n(now) }],
  ['categories', 'seed-transporte', { userId: s('seed'), name: s('Transporte'), budget: n(300000), createdAt: n(now) }],
  ['categories', 'seed-comida', { userId: s('seed'), name: s('Comida'), budget: n(400000), createdAt: n(now) }],
  ['credit_cards', 'seed-nu', { bank: s('Nu'), createdAt: n(now) }],
  ['credit_cards', 'seed-bancoomeva', { bank: s('Bancoomeva'), createdAt: n(now) }],
  ['recurring_expenses', 'seed-gopass', {
    userId: s('seed'), name: s('Gopass'), fixedAmount: { nullValue: null },
    categoryId: s('seed-transporte'), categoryName: s('Transporte'), createdAt: n(now)
  }]
]

const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }

for (const [col, id, fields] of docs) {
  // PATCH con id fijo: crea o reemplaza, por lo que es idempotente
  const res = await fetch(`${base}/${col}/${id}`, { method: 'PATCH', headers, body: JSON.stringify({ fields }) })
  if (!res.ok) {
    console.error(`Error en ${col}/${id}: ${res.status} ${await res.text()}`)
    process.exit(1)
  }
  console.log(`ok ${col}/${id}`)
}
