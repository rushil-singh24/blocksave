import { describe, expect, it } from 'vitest'
import { parseEnv } from './env-schema'

describe('parseEnv', () => {
  it('runs in demo mode with nothing set, or with blank lines from .env.example', () => {
    expect(parseEnv({}).mode).toBe('demo')
    expect(
      parseEnv({ KLAVIYO_API_KEY: '', EMAIL_ALLOWLIST: '', APP_URL: '', AUTH_SECRET: '' }),
    ).toMatchObject({
      mode: 'demo',
      emailAllowlist: [],
      appUrl: 'http://localhost:3000',
    })
  })
  it('goes live with a key and normalizes the allowlist', () => {
    const env = parseEnv({ KLAVIYO_API_KEY: 'pk_test', EMAIL_ALLOWLIST: ' Me+Dev@Example.org , ' })
    expect(env.mode).toBe('live')
    expect(env.emailAllowlist).toEqual(['me+dev@example.org'])
  })
  it('never prints a rejected key', () => {
    expect(() => parseEnv({ KLAVIYO_API_KEY: 'super-secret' })).toThrow(/KLAVIYO_API_KEY/)
    try {
      parseEnv({ KLAVIYO_API_KEY: 'super-secret' })
    } catch (e) {
      expect(String(e)).not.toContain('super-secret')
    }
  })
  it('requires a real auth secret on a public address but not on Wi-Fi', () => {
    expect(() => parseEnv({ APP_URL: 'https://blocksave.example' })).toThrow(/AUTH_SECRET/)
    expect(() => parseEnv({ APP_URL: 'http://10.evil.example' })).toThrow(/AUTH_SECRET/)
    expect(parseEnv({ APP_URL: 'http://192.168.1.20:3000/' }).appUrl).toBe('http://192.168.1.20:3000')
  })
})
