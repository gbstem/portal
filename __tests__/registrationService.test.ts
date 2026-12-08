import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest'
import { maxChildrenPerAccount } from '#lib/data/collections.js'
import { registrationService } from '#lib/services/registrationService.js'
import * as firestore from 'firebase/firestore'
import type {} from '../src/data.d.ts'

/** A Firestore-shaped error, which is what `retryTransient` keys off of. */
function firestoreError(code: string) {
  return Object.assign(new Error(code), { code })
}

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(),
}))

describe('registrationService (Data Access Layer)', () => {
  beforeEach(() => {
    global.fetch = vi.fn() as Mock
  })

  describe('fetchRegistration', () => {
    it('returns registration data if document exists', async () => {
      const mockData = { personal: { studentFirstName: 'Timmy' } }
      ;(firestore.getDoc as Mock).mockResolvedValueOnce({
        exists: () => true,
        data: () => mockData,
      })

      const res = await registrationService.fetchRegistration('reg-1')
      expect(res).toEqual(mockData)
    })

    it('returns null if registration document does not exist', async () => {
      ;(firestore.getDoc as Mock).mockResolvedValueOnce({
        exists: () => false,
      })

      const res = await registrationService.fetchRegistration('reg-1')
      expect(res).toBeNull()
    })
  })

  describe('fetchChildRegistrationSlots', () => {
    it('fetches all child slots in parallel, reporting existence and data per slot', async () => {
      const getDocMock = firestore.getDoc as Mock
      for (let i = 0; i < maxChildrenPerAccount; i++) {
        if (i === 0) {
          getDocMock.mockResolvedValueOnce({
            exists: () => true,
            data: () => ({ personal: { studentFirstName: 'Timmy' } }),
          })
        } else {
          getDocMock.mockResolvedValueOnce({ exists: () => false })
        }
      }

      const slots =
        await registrationService.fetchChildRegistrationSlots('parent-1')

      expect(slots).toHaveLength(maxChildrenPerAccount)
      expect(slots[0]).toEqual({
        uid: 'parent-1-1',
        exists: true,
        data: { personal: { studentFirstName: 'Timmy' } },
      })
      expect(slots[1]).toEqual({
        uid: 'parent-1-2',
        exists: false,
        data: null,
      })
      expect(firestore.getDoc).toHaveBeenCalledTimes(maxChildrenPerAccount)
    })

    it('propagates errors from getDoc', async () => {
      ;(firestore.getDoc as Mock).mockRejectedValueOnce(
        new Error('permission-denied'),
      )
      ;(firestore.getDoc as Mock).mockResolvedValue({
        exists: () => false,
      })

      await expect(
        registrationService.fetchChildRegistrationSlots('parent-1'),
      ).rejects.toThrow('permission-denied')
    })

    it('recovers from a transient transport failure on one slot', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      // A dropped WebChannel stream surfaces as `unavailable`. It used to
      // reject the whole call and leave /apply stuck on a blank page.
      ;(firestore.getDoc as Mock)
        .mockRejectedValueOnce(firestoreError('unavailable'))
        .mockResolvedValue({ exists: () => false })

      const slots =
        await registrationService.fetchChildRegistrationSlots('parent-1')

      expect(slots).toHaveLength(maxChildrenPerAccount)
      expect(slots.every((slot) => slot.exists === false)).toBe(true)
      // One extra read: the failed slot retried, the others succeeded first try.
      expect(firestore.getDoc).toHaveBeenCalledTimes(maxChildrenPerAccount + 1)
      warnSpy.mockRestore()
    })
  })
})
