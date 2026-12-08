import { describe, it, expect, beforeEach, vi } from 'vitest'

const mockLoadApplication = vi.fn()
const mockLoadRegistration = vi.fn()
const mockListChildren = vi.fn()

// ESM-only, and unused before the redirect these tests cover.
vi.mock('sveltekit-superforms', () => ({
  message: vi.fn(),
  superValidate: vi.fn(),
}))
vi.mock('sveltekit-superforms/adapters', () => ({ zod: vi.fn() }))

vi.mock('#lib/server/instructorApplication.js', () => ({
  loadApplication: (...args: any[]) => mockLoadApplication(...args),
  saveApplicationDraft: vi.fn(),
  submitApplication: vi.fn(),
}))

vi.mock('#lib/server/studentRegistration.js', () => ({
  isOpenableChild: vi.fn(),
  listChildren: (...args: any[]) => mockListChildren(...args),
  loadRegistration: (...args: any[]) => mockLoadRegistration(...args),
  saveRegistrationDraft: vi.fn(),
  submitRegistration: vi.fn(),
}))

import { load } from '../src/routes/(signedIn)/(emailVerified)/apply/+page.server'

// The (emailVerified) layout's redirect doesn't stop this load, which SvelteKit
// runs alongside it, and opening the page creates draft documents.
describe('/apply load', () => {
  beforeEach(() => {
    mockLoadApplication.mockReset()
    mockLoadRegistration.mockReset()
    mockListChildren.mockReset()
  })

  it.each(['instructor', 'student'])(
    'sends an unverified %s account to /profile without touching their drafts',
    async (role) => {
      await expect(
        load({
          locals: {
            user: {
              uid: 'uid',
              email: 'person@test.com',
              role,
              emailVerified: false,
            },
          },
          url: new URL('https://portal.gbstem.org/apply'),
        } as any),
      ).rejects.toMatchObject({ status: 303, location: '/profile' })
      expect(mockLoadApplication).not.toHaveBeenCalled()
      expect(mockListChildren).not.toHaveBeenCalled()
      expect(mockLoadRegistration).not.toHaveBeenCalled()
    },
  )

  it('sends a signed-out visitor to /profile too', async () => {
    await expect(
      load({
        locals: { user: null },
        url: new URL('https://portal.gbstem.org/apply'),
      } as any),
    ).rejects.toMatchObject({ status: 303 })
  })
})
