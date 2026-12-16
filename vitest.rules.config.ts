import { defineConfig } from 'vitest/config'

// Security rules tests. They need the database emulator: run them with `npm run test:rules`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['rules/**/*.test.ts'],
    // Every test file shares one emulator database.
    fileParallelism: false,
  },
})
