import { describe, it, expect, vi } from 'vitest'
import type { AddressInfo } from 'node:net'
import express from 'express'
import request from 'supertest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createApp, type AuthWiring } from './app'
import type { Config } from './config'
import type { ToolDeps } from './tools/register'

const config: Config = {
  port: 0,
  publicBaseUrl: new URL('http://localhost'),
  firebase: { apiKey: 'k', authDomain: 'd', projectId: 'p', appId: 'a' },
  devNoAuth: true,
  allowedEmails: []
}

const tools: ToolDeps = {
  today: () => '2026-12-14',
  currentPeriodKey: () => '2026-11',
  recentPeriodKeys: () => [],
  periodInfo: key => ({ key, label: key, startDate: `${key}-24`, endDate: `${key}-28` }),
  loadPeriodTransactions: async () => [],
  loadTransactionsRange: async () => [],
  loadCategories: async () => [],
  loadRecurring: async () => [],
  loadPocketBalances: async () => ({}),
  loadCardStatuses: async () => []
}

describe('createApp', () => {
  it('sin auth fuera de modo dev se niega a crear la app', () => {
    expect(() => createApp({ ...config, devNoAuth: false }, { tools })).toThrow()
  })

  it('GET /healthz responde 200', async () => {
    await request(createApp(config, { tools })).get('/healthz').expect(200)
  })

  it('GET y DELETE /mcp responden 405', async () => {
    const app = createApp(config, { tools })
    await request(app).get('/mcp').expect(405)
    await request(app).delete('/mcp').expect(405)
  })

  it('con auth monta su router y protege POST /mcp con el bearer', async () => {
    const router = express.Router()
    router.get('/.well-known/test', (_req, res) => { res.send('ok') })
    const bearer = vi.fn((_req, res) => { res.status(401).end() }) as unknown as AuthWiring['bearer']
    const app = createApp({ ...config, devNoAuth: false }, { tools, auth: { router, bearer } })
    await request(app).get('/.well-known/test').expect(200, 'ok')
    await request(app).post('/mcp').send({}).expect(401)
    expect(bearer).toHaveBeenCalled()
  })

  it('sirve las tools por Streamable HTTP sin estado', async () => {
    const server = createApp(config, { tools }).listen(0)
    try {
      const { port } = server.address() as AddressInfo
      const url = new URL(`http://127.0.0.1:${port}/mcp`)
      // Dos clientes seguidos: cada request usa un servidor y transporte nuevos
      for (let i = 0; i < 2; i++) {
        const client = new Client({ name: 't', version: '0.0.0' })
        await client.connect(new StreamableHTTPClientTransport(url))
        const { tools: list } = await client.listTools()
        expect(list).toHaveLength(7)
        const res = await client.callTool({ name: 'get_liquidity_snapshot', arguments: {} })
        expect(res.isError).toBeFalsy()
        expect((res.structuredContent as { net: number }).net).toBe(0)
        await client.close()
      }
    } finally {
      server.close()
    }
  })
})
