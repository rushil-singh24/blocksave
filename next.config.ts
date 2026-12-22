import type { NextConfig } from 'next'

const config: NextConfig = {
  serverExternalPackages: ['better-sqlite3', 'klaviyo-api'],
  poweredByHeader: false,
  agentRules: false,
}

export default config
