import { existsSync } from 'node:fs'
import { klaviyoClient, readError } from '../src/integrations/klaviyo/client'
import { setUpKlaviyo } from '../src/integrations/klaviyo/setup'
import { parseEnv } from '../src/server/env-schema'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { klaviyoApiKey } = parseEnv(process.env)
if (!klaviyoApiKey) {
  console.error(
    'Add KLAVIYO_API_KEY to .env.local first. Without a key the app runs in demo mode and needs no setup.',
  )
  process.exit(1)
}
try {
  await setUpKlaviyo(klaviyoClient(klaviyoApiKey, 6), (line) => console.log(line))
  console.log(
    '\nDone. New flows are drafts and send nothing until you turn them on. See docs/klaviyo-setup.md.',
  )
} catch (error) {
  console.error(readError(error).message)
  process.exit(1)
}
