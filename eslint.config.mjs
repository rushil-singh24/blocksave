import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Domain code stays pure: no framework, database or network imports.
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: ['next/*', 'react', '@/server/*', '@/integrations/*', 'drizzle-orm*'] },
      ],
    },
  },
  globalIgnores(['.next/**', 'next-env.d.ts', 'drizzle/**', 'playwright-report/**', 'test-results/**']),
])
