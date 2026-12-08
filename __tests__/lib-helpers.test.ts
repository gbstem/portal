import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  afterAll,
  vi,
  type Mock,
} from 'vitest'

// Mock Svelte Stores. vi.hoisted because the svelte/store mock below, which
// Vitest moves above every import, pushes into this list.
const readableResets = vi.hoisted(() => [] as Array<() => void>)

vi.mock('svelte/store', () => {
  const get = (store: any) => {
    let value: any
    store.subscribe((v: any) => {
      value = v
    })()
    return value
  }
  const writable = (initialValue: any) => {
    let currentValue = initialValue
    const subscribers = new Set<any>()
    const subscribe = (fn: any) => {
      subscribers.add(fn)
      fn(currentValue)
      return () => {
        subscribers.delete(fn)
      }
    }
    const set = (newValue: any) => {
      currentValue = newValue
      subscribers.forEach((fn) => fn(currentValue))
    }
    const update = (fn: any) => {
      set(fn(currentValue))
    }
    return { subscribe, set, update }
  }
  const readable = (initialValue: any, start: any) => {
    let currentValue = initialValue
    const subscribers = new Set<any>()
    let stop: any = null
    const subscribe = (fn: any) => {
      subscribers.add(fn)
      fn(currentValue)
      if (subscribers.size === 1 && start) {
        stop = start((newValue: any) => {
          currentValue = newValue
          subscribers.forEach((f) => f(currentValue))
        })
      }
      return () => {
        subscribers.delete(fn)
        if (subscribers.size === 0 && stop) {
          stop()
        }
      }
    }
    readableResets.push(() => {
      currentValue = initialValue
    })
    return { subscribe }
  }
  return { get, writable, readable }
})

// Mock firebase/app
vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(),
  getApps: vi.fn(() => []),
}))

// Mock firebase/auth
let authStateChangedCallback: any = null
const mockAuth = vi.hoisted(() => ({
  currentUser: null,
}))
vi.mock('firebase/auth', () => ({
  initializeAuth: vi.fn(() => mockAuth),
  onAuthStateChanged: vi.fn((_authObj: any, callback: any) => {
    authStateChangedCallback = callback
    return vi.fn() // unsubscribe
  }),
}))

// Mock firebase/firestore
const mockUserDoc = {
  exists: () => true,
  data: () => ({ firstName: 'Ada', lastName: 'Lovelace' }),
}
vi.mock('firebase/firestore', () => {
  class MockTimestamp {
    constructor(
      public seconds: number,
      public nanoseconds: number,
    ) {}
    static now() {
      return new MockTimestamp(Date.now() / 1000, 0)
    }
    toDate() {
      return new Date(this.seconds * 1000)
    }
  }
  return {
    getFirestore: vi.fn(),
    doc: vi.fn(),
    getDoc: vi.fn(async () => mockUserDoc),
    getDocs: vi.fn(),
    collection: vi.fn(),
    setDoc: vi.fn(),
    updateDoc: vi.fn(),
    arrayUnion: vi.fn((...val: any[]) => val),
    Timestamp: MockTimestamp,
  }
})

// Mock firebase-admin. vi.hoisted because the factories below use these
// while the module under test is first imported.
const { mockAdminAuth, mockAdminDb } = vi.hoisted(() => ({
  mockAdminAuth: {
    verifyIdToken: vi.fn(),
    createSessionCookie: vi.fn(),
    verifySessionCookie: vi.fn(),
    getUser: vi.fn(),
    setCustomUserClaims: vi.fn(),
  },
  mockAdminDb: {
    collection: vi.fn(),
  },
}))
vi.mock('firebase-admin', () => ({
  initializeApp: vi.fn(),
  credential: {
    cert: vi.fn(),
  },
}))

vi.mock('firebase-admin/auth', () => ({
  getAuth: vi.fn(() => mockAdminAuth),
}))

vi.mock('firebase-admin/firestore', () => ({
  DocumentReference: class {},
  Query: class {},
  CollectionReference: class {},
  getFirestore: vi.fn(() => mockAdminDb),
}))

// Mock lodash-es
vi.mock('lodash-es', () => ({
  capitalize: (str: string) => str.charAt(0).toUpperCase() + str.slice(1),
  lowerCase: (str: string) => str.replace(/[-_]/g, ' ').toLowerCase(),
}))

// Mock #lib/stores
vi.mock('#lib/stores.js', () => ({
  alert: {
    trigger: vi.fn(),
  },
}))

// Import dependencies to test
import { alert } from '#lib/stores.js'
import { getDoc } from 'firebase/firestore'
import { user } from '../src/lib/client/firebase'
import { currentSemester } from '../src/lib/data/collections'
import courses from '../src/lib/data/courses.json'
import { curriculumLink } from '../src/lib/helpers/curriculumLink'
import generateMeetingTimeChangeEmail from '../src/lib/components/helpers/generateMeetingTimeChangeEmail'
import sendClassReminder from '../src/lib/components/helpers/sendClassReminder'

// Import email templates
import { actionEmailTemplate } from '../src/lib/data/emailTemplates/actionEmailTemplate'
import { applicationSubmittedEmailTemplate } from '../src/lib/data/emailTemplates/applicationSubmittedEmailTemplate'
import { classReminderEmailTemplate } from '../src/lib/data/emailTemplates/classReminderEmailTemplate'
import { communityServiceEmailTemplate } from '../src/lib/data/emailTemplates/communityServiceEmailTemplate'
import { inPersonClassEnrolledEmailTemplate } from '../src/lib/data/emailTemplates/inPersonClassEnrolledEmailTemplate'
import { interviewRequestedEmailTemplate } from '../src/lib/data/emailTemplates/interviewRequestedEmailTemplate'
import { interviewScheduledEmailTemplate } from '../src/lib/data/emailTemplates/interviewScheduledEmailTemplate'
import { onlineClassEnrolledEmailTemplate } from '../src/lib/data/emailTemplates/onlineClassEnrolledEmailTemplate'
import { registrationSubmittedEmailTemplate } from '../src/lib/data/emailTemplates/registrationSubmittedEmailTemplate'
import { substituteClassEmailTemplate } from '../src/lib/data/emailTemplates/substituteClassEmailTemplate'
import '../src/lib/data/collections'
import '../src/lib/data/index'
import '../src/lib/server/firebase'

describe('curriculumLink', () => {
  const half = currentSemester.startsWith('Fall') ? 'fall' : 'spring'
  const offered = courses.filter((course) => course.semester === half)
  const nameOf = (id: string) => courses.find((c) => c.id === id)!.name

  it('builds the link from the catalog, not from the course name', () => {
    // The helper this replaced munged the name into a URL and produced
    // `https://curriculum.gbstem.org/cs/webdev A` - with a space, which the
    // old test pinned as expected. Every offered course now resolves to a
    // real `/{track}/{id}` page.
    offered.forEach((course) => {
      expect(curriculumLink(course.name)).toBe(
        `https://curriculum.gbstem.org/${course.track}/${course.id}`,
      )
    })
  })

  it('leaves no space in any link', () => {
    offered.forEach((course) => {
      expect(curriculumLink(course.name)).not.toContain(' ')
    })
  })

  it('picks the half of the year the class is actually in', () => {
    // The trailing A/B on a curriculum id is the semester half, so the same
    // stored name resolves to a different page in fall than in spring. A
    // string transform of the name could never tell them apart - this is the
    // case the old helper structurally could not handle.
    const expectedId = half === 'fall' ? 'scratch1A' : 'scratch1B'
    expect(curriculumLink(nameOf(expectedId))).toBe(
      `https://curriculum.gbstem.org/cs/${expectedId}`,
    )
  })

  it('preserves the case of the course id', () => {
    // curriculum's route lowercases the track segment but not the course, so
    // `/cs/webdeva` throws where `/cs/webdevA` resolves.
    const link = curriculumLink(nameOf(half === 'fall' ? 'webdevA' : 'webdevB'))
    expect(link).toMatch(/\/cs\/webdev[AB]$/)
  })

  it('returns null for a course that is not on offer', () => {
    // A class carried over from an earlier semester, or holding a retired
    // name. Callers hide the button rather than opening a dead URL.
    expect(curriculumLink('Python II')).toBeNull()
    expect(curriculumLink('')).toBeNull()
  })
})

describe('generateMeetingTimeChangeEmail', () => {
  it('returns empty string if no changes', () => {
    expect(generateMeetingTimeChangeEmail([], [])).toBe('')
  })

  it('returns html email body if there are additions and deletions', () => {
    const orig = ['2026-05-28T15:30:00']
    const edited = ['2026-05-29T10:00:00']
    const email = generateMeetingTimeChangeEmail(orig, edited)
    expect(email).toContain('Dear gbSTEM Parents')
    expect(email).toContain('Classes Added')
    expect(email).toContain('Classes Removed')
  })
})

describe('sendClassReminder', () => {
  let originalConfirm: any
  let originalFetch: any

  beforeAll(() => {
    originalConfirm = global.confirm
    originalFetch = global.fetch
  })

  afterAll(() => {
    global.confirm = originalConfirm
    global.fetch = originalFetch
  })

  beforeEach(() => {
    global.confirm = vi.fn()
    global.fetch = vi.fn()
  })

  it('handles "No Upcoming Classes" without sending', () => {
    ;(global.confirm as Mock).mockReturnValue(true)

    sendClassReminder({
      classId: 'c-1',
      nextMeetingTime: 'No Upcoming Classes',
    })

    expect(global.confirm).toHaveBeenCalled()
    expect(global.fetch).not.toHaveBeenCalled()
    expect(alert.trigger).toHaveBeenCalledWith(
      'error',
      'No upcoming classes found!',
    )
  })

  it('handles server error gracefully', async () => {
    ;(global.confirm as Mock).mockReturnValue(true)
    ;(global.fetch as Mock).mockResolvedValue({
      ok: false,
      json: async () => ({ message: 'Server error occurred' }),
    })

    sendClassReminder({
      classId: 'c-1',
      nextMeetingTime: 'Monday at 2:00 PM',
    })

    await new Promise(process.nextTick)
    expect(alert.trigger).toHaveBeenCalledWith('error', 'Server error occurred')
  })

  it('sends class-based reminder to all students via classId', async () => {
    ;(global.confirm as Mock).mockReturnValue(true)
    ;(global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ message: 'Reminder emails were sent!', count: 2 }),
    })

    sendClassReminder({
      classId: 'c-1',
      nextMeetingTime: 'Monday at 2:00 PM',
    })

    expect(global.confirm).toHaveBeenCalledWith(
      'Send class reminder to all students?',
    )
    expect(global.fetch).toHaveBeenCalledWith('/api/remindStudents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        classId: 'c-1',
        classTime: 'Monday at 2:00 PM',
      }),
    })

    await new Promise(process.nextTick)
    expect(alert.trigger).toHaveBeenCalledWith(
      'success',
      'Reminder emails were sent!',
    )
  })

  it('sends class-based reminder to a single student via studentUid', async () => {
    ;(global.confirm as Mock).mockReturnValue(true)
    ;(global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        message: 'Reminder email was sent to Ada!',
        count: 1,
      }),
    })

    sendClassReminder({
      classId: 'c-1',
      studentUid: 'student-1',
      studentName: 'Ada',
      nextMeetingTime: 'Monday at 2:00 PM',
    })

    expect(global.confirm).toHaveBeenCalledWith(
      'Send class reminder to student Ada?',
    )
    expect(global.fetch).toHaveBeenCalledWith('/api/remindStudents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        classId: 'c-1',
        classTime: 'Monday at 2:00 PM',
        studentUid: 'student-1',
      }),
    })

    await new Promise(process.nextTick)
    expect(alert.trigger).toHaveBeenCalledWith(
      'success',
      'Reminder email was sent to Ada!',
    )
  })
})

describe('client firebase user store', () => {
  let storeSet: any
  let originalLocalStorage: any

  beforeAll(() => {
    originalLocalStorage = global.localStorage
    const storageMock: any = {}
    Object.defineProperty(global, 'localStorage', {
      value: {
        getItem: (key: string) => storageMock[key] || null,
        setItem: (key: string, val: string) => {
          storageMock[key] = val
        },
        clear: () => {
          for (const key in storageMock) {
            delete storageMock[key]
          }
        },
      },
      writable: true,
    })
  })

  afterAll(() => {
    Object.defineProperty(global, 'localStorage', {
      value: originalLocalStorage,
      writable: true,
    })
  })

  beforeEach(() => {
    localStorage.clear()
    readableResets.forEach((reset) => reset())
  })

  afterEach(async () => {
    await new Promise(process.nextTick)
  })

  it('subscribes and updates on login', async () => {
    const unsub = user.subscribe((val) => {
      storeSet = val
    })

    const mockUserObj = {
      uid: 'user123',
      email: 'user@test.com',
      emailVerified: true,
    }

    authStateChangedCallback(mockUserObj)

    await new Promise(process.nextTick)

    // The `users` document stores no identifier of its own; the store patches
    // the auth uid in so consumers can read `profile.uid`.
    expect(storeSet).toEqual({
      object: mockUserObj,
      profile: { firstName: 'Ada', lastName: 'Lovelace', uid: 'user123' },
    })

    unsub()
  })

  it('still exposes profile.uid when the users document is missing', async () => {
    ;(getDoc as Mock).mockResolvedValueOnce({
      exists: () => false,
      data: () => undefined,
    })

    const unsub = user.subscribe((val) => {
      storeSet = val
    })

    authStateChangedCallback({
      uid: 'user456',
      email: 'nodoc@test.com',
      emailVerified: true,
    })

    await new Promise(process.nextTick)

    expect(storeSet.profile).toEqual({ uid: 'user456' })

    unsub()
  })

  it('handles logout', () => {
    const unsub = user.subscribe((val) => {
      storeSet = val
    })

    authStateChangedCallback(null)

    expect(storeSet).toBeNull()
    unsub()
  })
})

describe('email templates', () => {
  it('templates load as strings', () => {
    expect(actionEmailTemplate).toContain('<!doctype html>')
    expect(applicationSubmittedEmailTemplate).toContain('<!doctype html>')
    expect(classReminderEmailTemplate).toContain('<!doctype html>')
    expect(communityServiceEmailTemplate).toContain('<!doctype html>')
    expect(inPersonClassEnrolledEmailTemplate).toContain('<!doctype html>')
    expect(interviewRequestedEmailTemplate).toContain('<!doctype html>')
    expect(interviewScheduledEmailTemplate).toContain('<!doctype html>')
    expect(onlineClassEnrolledEmailTemplate).toContain('<!doctype html>')
    expect(registrationSubmittedEmailTemplate).toContain('<!doctype html>')
    expect(substituteClassEmailTemplate).toContain('<!doctype html>')
  })
})
