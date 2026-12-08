import { describe, it, expect } from 'vitest'
import {
  cspDirectives,
  PERMISSIONS_POLICY,
  setSecurityHeaders,
} from '../src/lib/shared/securityHeaders'

describe('cspDirectives', () => {
  const prod = cspDirectives(false)

  it('denies everything not listed', () => {
    expect(prod['default-src']).toEqual(['none'])
    expect(prod['base-uri']).toEqual(['none'])
    expect(prod['frame-ancestors']).toEqual(['none'])
    expect(prod).not.toHaveProperty('frame-src')
  })

  it('leaves scripts to the per-request nonce SvelteKit adds', () => {
    expect(prod['script-src']).toEqual(['self', 'strict-dynamic'])
  })

  it('posts forms only to ourselves', () => {
    expect(prod['form-action']).toEqual(['self'])
  })

  it('allows inline styles', () => {
    expect(prod['style-src']).toEqual(['self', 'unsafe-inline'])
  })

  it('connects only to ourselves and Firebase', () => {
    expect(prod['connect-src']).toEqual([
      'self',
      'https://identitytoolkit.googleapis.com',
      'https://securetoken.googleapis.com',
      'https://firestore.googleapis.com',
    ])
  })

  it('allows the Firebase emulators in development only', () => {
    expect(cspDirectives(true)['connect-src']).toEqual(
      expect.arrayContaining([
        'http://127.0.0.1:8080',
        'http://127.0.0.1:9099',
      ]),
    )
    expect(prod['connect-src'].join()).not.toContain('127.0.0.1')
  })
})

describe('setSecurityHeaders', () => {
  it('sets the headers that are the same for every response', () => {
    const headers = new Headers()
    setSecurityHeaders(headers)
    expect(headers.get('Permissions-Policy')).toBe(PERMISSIONS_POLICY)
    expect(headers.get('Referrer-Policy')).toBe(
      'strict-origin-when-cross-origin',
    )
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
  })

  it('denies features, except copying to the clipboard from our own pages', () => {
    const entries = PERMISSIONS_POLICY.split(', ')
    expect(entries).toContain('camera=()')
    expect(entries).toContain('clipboard-write=(self)')
    expect(entries.filter((e) => !e.endsWith('=()'))).toEqual([
      'clipboard-write=(self)',
    ])
  })

  it('leaves unload alone, because Cypress hangs without it', () => {
    expect(PERMISSIONS_POLICY).not.toContain('unload=')
  })
})
