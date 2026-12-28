import type { NextConfig } from 'next'

const config: NextConfig = {
  serverExternalPackages: ['better-sqlite3', 'klaviyo-api'],
  poweredByHeader: false,
  agentRules: false,
  // Lets a phone on the same Wi-Fi run the page while `pnpm dev` is running. Without it, flyer scans are not counted.
  allowedDevOrigins: process.env.APP_URL ? [new URL(process.env.APP_URL).hostname] : [],
}

export default config
