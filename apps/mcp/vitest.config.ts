import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    env: { TZ: 'America/Bogota' },
    include: ['src/**/*.test.ts']
  }
})
