/**
 * @vitest-environment node
 */
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type Mock,
} from 'vitest'
import * as privateEnv from '$app/env/private'
// The routes answer with Fetch API `Response`s, which jsdom does not provide.
// Mock Svelte Store reset
vi.mock('svelte/store', () => ({
  writable: (val: any) => ({
    subscribe: (fn: any) => {
      fn(val)
      return () => {}
    },
    set: () => {},
    update: () => {},
  }),
  readable: (val: any) => ({
    subscribe: (fn: any) => {
      fn(val)
      return () => {}
    },
  }),
  get: (store: any) => {
    let val: any
    store.subscribe((v: any) => {
      val = v
    })()
    return val
  },
}))

// Mock SvelteKit
vi.mock('@sveltejs/kit', () => ({
  error: (status: number, message: any) => ({
    status,
    message,
    __isSvelteKitError: true,
  }),
  redirect: (status: number, location: string) => ({
    status,
    location,
    __isSvelteKitRedirect: true,
  }),
  isHttpError: (err: any) =>
    err && (err.__isSvelteKitError || (err.status && err.body)),
}))

const parsedBodies = new WeakMap<Response, Promise<any>>()

/** A route response's JSON body. A body can only be read once, so it's cached. */
function bodyOf(res: Response): Promise<any> {
  let body = parsedBodies.get(res)
  if (!body) {
    body = res.json()
    parsedBodies.set(res, body)
  }
  return body
}

// Mock lodash-es
vi.mock('lodash-es', () => ({
  capitalize: (str: string) => str.charAt(0).toUpperCase() + str.slice(1),
  lowerCase: (str: string) => str.replace(/[-_]/g, ' ').toLowerCase(),
}))

// Mock firebase-admin
// vi.hoisted because the #lib/server/firebase.js mock below hands these to
// the routes as soon as they are imported.
const { mockAdminAuth, mockDoc, mockCollection, mockTransaction, mockAdminDb } =
  vi.hoisted(() => {
    // Loosely typed (`AnyFn`): tests swap in documents and results of other
    // shapes with mockImplementation/mockResolvedValueOnce.
    type AnyFn = (...args: any[]) => any
    const mockAdminAuth = {
      verifyIdToken: vi.fn(),
      createSessionCookie: vi.fn(),
      verifySessionCookie: vi.fn(),
      getUser: vi.fn(),
      getUsers: vi.fn<AnyFn>(async () => ({ users: [], notFound: [] })),
      getUserByEmail: vi.fn(),
      setCustomUserClaims: vi.fn(),
      generateEmailVerificationLink: vi.fn(async () => 'http://link'),
      generateVerifyAndChangeEmailLink: vi.fn(async () => 'http://link'),
      generatePasswordResetLink: vi.fn(async () => 'http://link'),
    }

    const mockDoc = (id = 'id123') => ({
      id,
      exists: true,
      data: () => ({ html: 'Hello {{action.link}}' }),
      get: vi.fn<AnyFn>(async () => ({
        exists: true,
        data: () => ({ html: 'Hello {{action.link}}' }),
      })),
    })

    const mockCollection = {
      get: vi.fn<AnyFn>(async () => ({
        docs: [
          {
            id: 'doc1',
            data: () => ({}),
          },
        ],
      })),
      doc: vi.fn<AnyFn>((id) => mockDoc(id)),
      where: vi.fn(function (this: unknown) {
        return this
      }),
      orderBy: vi.fn(function (this: unknown) {
        return this
      }),
      startAfter: vi.fn(function (this: unknown) {
        return this
      }),
    }

    // A transaction reads through each document's own get(), so whatever a test
    // points adminDb.doc() at serves transactional reads too.
    const mockTransaction = {
      get: vi.fn((ref: any) => ref.get()),
      set: vi.fn(),
      update: vi.fn(),
    }
    const mockAdminDb = {
      collection: vi.fn<AnyFn>(() => mockCollection),
      doc: vi.fn<AnyFn>((id) => mockDoc(id)),
      getAll: vi.fn(),
      runTransaction: vi.fn(async (fn: any) => fn(mockTransaction)),
    }
    return {
      mockAdminAuth,
      mockDoc,
      mockCollection,
      mockTransaction,
      mockAdminDb,
    }
  })

vi.mock('firebase-admin', () => ({
  initializeApp: vi.fn(),
  credential: { cert: vi.fn() },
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

// Mock verifyToken from #lib/server/firebase
vi.mock('#lib/server/firebase.js', () => ({
  adminAuth: mockAdminAuth,
  adminDb: mockAdminDb,
}))

// The transactional logic has its own suite (instructorClasses.test.ts); the
// route tests here cover authentication, validation and delegation.
const mockFetchInstructorClasses = vi.fn()
const mockSaveClassDetails = vi.fn()
vi.mock('#lib/server/instructorClasses.js', async () => ({
  ...(await vi.importActual('#lib/server/instructorClasses.js')),
  fetchInstructorClasses: (...args: any[]) =>
    mockFetchInstructorClasses(...args),
  saveClassDetails: (...args: any[]) => mockSaveClassDetails(...args),
}))

// Likewise the claim transaction (substituteRequests.test.ts); the route tests
// cover authentication, validation and the confirmation email.
const mockFetchOpenSubRequests = vi.fn()
const mockClaimSubRequest = vi.fn()
const mockFileSubRequest = vi.fn()
const mockEditSubRequest = vi.fn()
const mockCancelSubRequest = vi.fn()
vi.mock('#lib/server/substituteRequests.js', async () => ({
  ...(await vi.importActual('#lib/server/substituteRequests.js')),
  fetchOpenSubRequests: (...args: any[]) => mockFetchOpenSubRequests(...args),
  claimSubRequest: (...args: any[]) => mockClaimSubRequest(...args),
  fileSubRequest: (...args: any[]) => mockFileSubRequest(...args),
  editSubRequest: (...args: any[]) => mockEditSubRequest(...args),
  cancelSubRequest: (...args: any[]) => mockCancelSubRequest(...args),
}))

// And the schedule transactions (classSchedule.test.ts).
const mockRefreshClassStatuses = vi.fn()
const mockRescheduleClass = vi.fn()
const mockHoldClassSession = vi.fn()
vi.mock('#lib/server/classSchedule.js', async () => ({
  ...(await vi.importActual('#lib/server/classSchedule.js')),
  refreshClassStatuses: (...args: any[]) => mockRefreshClassStatuses(...args),
  rescheduleClass: (...args: any[]) => mockRescheduleClass(...args),
  holdClassSession: (...args: any[]) => mockHoldClassSession(...args),
}))

// And the enrollment transactions (classEnrollments.test.ts).
const mockEnrollStudent = vi.fn()
const mockUnenrollStudent = vi.fn()
vi.mock('#lib/server/classEnrollments.js', async () => ({
  ...(await vi.importActual('#lib/server/classEnrollments.js')),
  enrollStudent: (...args: any[]) => mockEnrollStudent(...args),
  unenrollStudent: (...args: any[]) => mockUnenrollStudent(...args),
}))

// And the feedback transactions (classFeedback.test.ts).
const mockFileInstructorFeedback = vi.fn()
const mockFileStudentFeedback = vi.fn()
vi.mock('#lib/server/classFeedback.js', async () => ({
  ...(await vi.importActual('#lib/server/classFeedback.js')),
  fileInstructorFeedback: (...args: any[]) =>
    mockFileInstructorFeedback(...args),
  fileStudentFeedback: (...args: any[]) => mockFileStudentFeedback(...args),
}))

// And the booking transaction (interviewSlots.test.ts).
const mockFetchInterviewData = vi.fn()
const mockBookInterviewTime = vi.fn()
const mockCancelInterview = vi.fn()
const mockSaveAvailability = vi.fn()
vi.mock('#lib/server/interviewSlots.js', async () => ({
  ...(await vi.importActual('#lib/server/interviewSlots.js')),
  fetchInterviewData: (...args: any[]) => mockFetchInterviewData(...args),
  bookInterviewTime: (...args: any[]) => mockBookInterviewTime(...args),
  cancelInterview: (...args: any[]) => mockCancelInterview(...args),
  saveAvailability: (...args: any[]) => mockSaveAvailability(...args),
}))

// Mocks for firebase/app, auth, firestore
vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(),
  getApps: vi.fn(() => []),
}))
vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(),
  onAuthStateChanged: vi.fn(),
}))
vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  collection: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  arrayUnion: vi.fn((...val) => val),
  Timestamp: class {
    constructor(
      public seconds: number,
      public nanoseconds: number,
    ) {}
    toDate() {
      return new Date(this.seconds * 1000)
    }
  },
}))

// Import routes
import { handle } from '../src/hooks.server'
import { load as emailVerifiedLayoutLoad } from '../src/routes/(signedIn)/(emailVerified)/+layout.server'
import { load as signedInLayoutLoad } from '../src/routes/(signedIn)/+layout.server'
import { load as signedOutLayoutLoad } from '../src/routes/(signedOut)/+layout.server'
import { load as pageLoad } from '../src/routes/+page'

import { POST as verifyEmailPOST } from '../src/routes/api/verifyEmail/+server'
import { POST as resetPasswordPOST } from '../src/routes/api/resetPassword/+server'
// And the hour tally (communityService.test.ts).
const mockCommunityServiceSummary = vi.fn()
vi.mock('#lib/server/communityService.js', async () => ({
  ...(await vi.importActual('#lib/server/communityService.js')),
  communityServiceSummary: (...args: any[]) =>
    mockCommunityServiceSummary(...args),
}))
const mockProfileNames = vi.fn()
vi.mock('#lib/server/userProfile.js', () => ({
  profileNames: (...args: any[]) => mockProfileNames(...args),
}))

// And the class reads (classListings.test.ts).
const mockFetchClassListings = vi.fn()
const mockFetchStudentClasses = vi.fn()
vi.mock('#lib/server/classListings.js', async () => ({
  ...(await vi.importActual('#lib/server/classListings.js')),
  fetchClassListings: (...args: any[]) => mockFetchClassListings(...args),
  fetchStudentClasses: (...args: any[]) => mockFetchStudentClasses(...args),
}))

import {
  DELETE as authDELETE,
  POST as authPOST,
} from '../src/routes/api/auth/+server'
import { POST as signupPOST } from '../src/routes/api/signup/+server'
import { POST as communityServicePOST } from '../src/routes/api/communityService/+server'
import {
  DELETE as enrollDELETE,
  POST as enrollPOST,
} from '../src/routes/api/enroll/+server'
import {
  DELETE as interviewDELETE,
  GET as interviewGET,
  POST as interviewPOST,
} from '../src/routes/api/interview/+server'
import { POST as lookupCoInstructorPOST } from '../src/routes/api/lookupCoInstructor/+server'
import { NOT_AN_ACCEPTED_INSTRUCTOR } from '#lib/server/instructorDirectory.js'
import {
  classesCollection,
  decisionsCollection,
  registrationsCollection,
  substituteRequestsCollection,
} from '#lib/data/collections.js'
import { GET as classRosterGET } from '../src/routes/api/classRoster/+server'
import { POST as remindStudentsPOST } from '../src/routes/api/remindStudents/+server'
import { POST as resolveCoInstructorsPOST } from '../src/routes/api/resolveCoInstructors/+server'
import { POST as resolveEmailsPOST } from '../src/routes/api/resolveEmails/+server'
import { EMAIL_LOOKUP_REFUSED } from '#lib/server/emailIntents.js'
import { PUT as availabilityPUT } from '../src/routes/api/availability/+server'
import { interviewSchedulingWindow } from '#lib/server/semesterWindows.js'
import {
  GET as substituteGET,
  POST as substitutePOST,
} from '../src/routes/api/substitute/+server'
import { POST as substituteFeedbackPOST } from '../src/routes/api/substituteFeedback/+server'
import { POST as instructorFeedbackPOST } from '../src/routes/api/instructorFeedback/+server'
import { POST as studentFeedbackPOST } from '../src/routes/api/studentFeedback/+server'
import {
  GET as substituteSessionGET,
  POST as substituteSessionPOST,
} from '../src/routes/api/substituteSession/+server'
import { GET as classesGET } from '../src/routes/api/classes/+server'
import { GET as studentClassesGET } from '../src/routes/api/studentClasses/+server'
import { POST as meetingLinkPOST } from '../src/routes/api/meetingLink/+server'
import {
  GET as classDetailsGET,
  POST as classDetailsPOST,
} from '../src/routes/api/classDetails/+server'
import { POST as classSchedulePOST } from '../src/routes/api/classSchedule/+server'
import {
  DELETE as subRequestDELETE,
  PATCH as subRequestPATCH,
  POST as subRequestPOST,
} from '../src/routes/api/subRequest/+server'
import MailService from '@sendgrid/mail'

// Shared helper for exercising the `catch (mailError)` branch that every
// authenticated POST /api/* route has around its `sendEmail(...)` call -
// none of the route tests below covered it before. `MailService.send` is
// swapped for a rejecting mock just for the duration of `fn`, then restored.
async function withRejectedSend(fn: () => Promise<void>) {
  ;(MailService.send as Mock).mockRejectedValueOnce(new Error('SendGrid down'))
  await fn()
}

/**
 * Points every adminDb.doc() read at `docs`. Anything unlisted reads as a missing document.
 */
function mockFirestoreDocs(docs: Record<string, any>) {
  mockAdminDb.doc.mockImplementation((path: string) => ({
    path,
    get: async () => ({ exists: path in docs, data: () => docs[path] }),
  }))
  mockAdminDb.getAll.mockImplementation(async (...refs: { path: string }[]) =>
    refs.map((ref) => ({
      exists: ref.path in docs,
      data: () => docs[ref.path],
    })),
  )
}

/**
 * Points adminAuth.getUsers at `accounts` (uid -> current email). Any uid not
 * listed names no Auth account. Reset by the describe blocks that use it.
 */
function mockAuthAccounts(accounts: Record<string, string>) {
  mockAdminAuth.getUsers.mockImplementation(async (ids: { uid: string }[]) => ({
    users: ids
      .filter(({ uid }) => uid in accounts)
      .map(({ uid }) => ({ uid, email: accounts[uid] })),
    notFound: ids.filter(({ uid }) => !(uid in accounts)),
  }))
}

const instructorLocals = {
  user: {
    uid: 'caller-uid',
    email: 'caller@gbstem.org',
    role: 'instructor',
    emailVerified: true,
  },
}

describe('resolveEmailsPOST', () => {
  let mockRequest: any

  const parentLocals = {
    user: {
      uid: 'parent-uid',
      email: 'parent@example.com',
      role: 'student',
      emailVerified: true,
    },
  }
  const classPath = `${classesCollection}/instructor-uid-1`
  const enrolledClass = {
    instructorUid: 'instructor-uid',
    students: ['parent-uid-1'],
  }
  const lookup = (overrides: Record<string, unknown> = {}) => ({
    intent: 'enrolledClassInstructor',
    uids: ['instructor-uid'],
    context: { classId: 'instructor-uid-1' },
    ...overrides,
  })
  const post = (locals: any = parentLocals) =>
    resolveEmailsPOST({ request: mockRequest, locals } as any)

  beforeEach(() => {
    mockRequest = { json: vi.fn() }
    mockFirestoreDocs({ [classPath]: enrolledClass })
  })

  afterEach(() => {
    mockAdminDb.doc.mockImplementation((id: string) => mockDoc(id))
  })

  it("returns the instructor's current address to a parent with a student on the roster", async () => {
    mockRequest.json.mockResolvedValue(lookup())
    mockAdminAuth.getUsers.mockResolvedValueOnce({
      users: [{ uid: 'instructor-uid', email: 'current@gbstem.org' }],
    })

    const res: any = await post()

    expect(await bodyOf(res)).toEqual({
      emails: { 'instructor-uid': 'current@gbstem.org' },
    })
  })

  it('returns null for an instructor uid that names no account', async () => {
    mockRequest.json.mockResolvedValue(lookup())

    const res: any = await post()

    expect(await bodyOf(res)).toEqual({ emails: { 'instructor-uid': null } })
  })

  // Every refusal gets the same message and resolves nothing, so none of them
  // tells the caller whether the class exists or who is enrolled in it.
  it.each([
    [
      'a parent with no student on the roster',
      { [classPath]: { ...enrolledClass, students: ['other-parent-1'] } },
      lookup(),
      parentLocals,
    ],
    [
      'a parent whose uid only prefixes a rostered registration',
      { [classPath]: enrolledClass },
      lookup(),
      { user: { ...parentLocals.user, uid: 'parent' } },
    ],
    ['a class that does not exist', {}, lookup(), parentLocals],
    [
      'a uid that is not the class instructor',
      { [classPath]: enrolledClass },
      lookup({ uids: ['instructor-uid', 'someone-else'] }),
      parentLocals,
    ],
    [
      'an instructor, even one whose uid prefixes a rostered registration',
      { [classPath]: { ...enrolledClass, students: ['caller-uid-1'] } },
      lookup(),
      instructorLocals,
    ],
  ])('refuses %s', async (_label, docs, body, locals) => {
    mockFirestoreDocs(docs)
    mockRequest.json.mockResolvedValue(body)

    await expect(post(locals)).rejects.toMatchObject({
      status: 403,
      message: EMAIL_LOOKUP_REFUSED,
    })
    expect(mockAdminAuth.getUsers).not.toHaveBeenCalled()
  })

  it('requires a signed-in caller', async () => {
    mockRequest.json.mockResolvedValue(lookup())

    await expect(post({ user: null })).rejects.toMatchObject({ status: 401 })
  })

  describe('coveredSubRequestInstructor', () => {
    const requestPath = `${substituteRequestsCollection}/owner-uid-1---2`
    const covered = {
      originalInstructorUid: 'owner-uid',
      subInstructorId: 'caller-uid',
    }
    const coveredLookup = (overrides: Record<string, unknown> = {}) => ({
      intent: 'coveredSubRequestInstructor',
      uids: ['owner-uid'],
      context: { subRequestIds: ['owner-uid-1---2'] },
      ...overrides,
    })

    it("returns the instructor of record's address to the assigned substitute", async () => {
      mockFirestoreDocs({ [requestPath]: covered })
      mockRequest.json.mockResolvedValue(coveredLookup())
      mockAdminAuth.getUsers.mockResolvedValueOnce({
        users: [{ uid: 'owner-uid', email: 'owner@gbstem.org' }],
      })

      const res: any = await post(instructorLocals)

      expect(await bodyOf(res)).toEqual({
        emails: { 'owner-uid': 'owner@gbstem.org' },
      })
    })

    // Signing up for a session is what grants the address, and only the
    // server writes subInstructorId - so an instructor who has not claimed it
    // gets nothing, whichever uid they name.
    it('refuses an instructor who is not covering that session', async () => {
      mockFirestoreDocs({
        [requestPath]: { ...covered, subInstructorId: 'somebody-else' },
      })
      mockRequest.json.mockResolvedValue(coveredLookup())

      await expect(post(instructorLocals)).rejects.toMatchObject({
        status: 403,
        message: EMAIL_LOOKUP_REFUSED,
      })
      expect(mockAdminAuth.getUsers).not.toHaveBeenCalled()
    })

    // One bad id refuses the batch: a caller can't smuggle somebody else's
    // session in beside their own.
    it('refuses the whole batch when one session is not theirs', async () => {
      mockFirestoreDocs({
        [requestPath]: covered,
        [`${substituteRequestsCollection}/other-1---1`]: {
          originalInstructorUid: 'stranger-uid',
          subInstructorId: 'somebody-else',
        },
      })
      mockRequest.json.mockResolvedValue(
        coveredLookup({
          uids: ['owner-uid', 'stranger-uid'],
          context: { subRequestIds: ['owner-uid-1---2', 'other-1---1'] },
        }),
      )

      await expect(post(instructorLocals)).rejects.toMatchObject({
        status: 403,
      })
      expect(mockAdminAuth.getUsers).not.toHaveBeenCalled()
    })

    it('refuses a parent account', async () => {
      mockFirestoreDocs({ [requestPath]: covered })
      mockRequest.json.mockResolvedValue(coveredLookup())

      await expect(post(parentLocals)).rejects.toMatchObject({ status: 403 })
    })
  })

  it.each([
    ['an unknown intent', lookup({ intent: 'everyAddress' })],
    ['no uids', lookup({ uids: [] })],
    ['no context', lookup({ context: undefined })],
  ])('rejects %s at validation', async (_label, body) => {
    mockRequest.json.mockResolvedValue(body)

    await expect(post()).rejects.toMatchObject({ status: 400 })
    expect(mockAdminAuth.getUsers).not.toHaveBeenCalled()
  })
})

describe('co-instructor directory routes', () => {
  let mockRequest: any

  const acceptedCaller = {
    [`${decisionsCollection}/caller-uid`]: { type: 'accepted' },
  }

  beforeEach(() => {
    mockRequest = { json: vi.fn() }
    mockFirestoreDocs({})
  })

  afterEach(() => {
    mockAdminDb.doc.mockImplementation((id: string) => mockDoc(id))
  })

  describe('lookupCoInstructorPOST', () => {
    it('returns the identity of an accepted instructor', async () => {
      mockFirestoreDocs({
        ...acceptedCaller,
        'users/uid-ada': { firstName: 'Ada', lastName: 'Lovelace' },
        [`${decisionsCollection}/uid-ada`]: { type: 'accepted' },
      })
      mockAdminAuth.getUserByEmail.mockResolvedValue({
        uid: 'uid-ada',
        email: 'ada@gbstem.org',
        customClaims: { role: 'instructor' },
      })
      mockRequest.json.mockResolvedValue({ email: 'ada@gbstem.org' })

      const res: any = await lookupCoInstructorPOST({
        request: mockRequest,
        locals: instructorLocals,
      } as any)

      expect((await bodyOf(res)).instructor).toMatchObject({
        uid: 'uid-ada',
        accepted: true,
      })
    })

    // The business rule: an instructor-role account is not enough, because
    // the role claim is set at signup, long before any interview.
    it('refuses an instructor who has not been accepted', async () => {
      mockFirestoreDocs({
        ...acceptedCaller,
        [`${decisionsCollection}/uid-ada`]: { type: 'rejected' },
      })
      mockAdminAuth.getUserByEmail.mockResolvedValue({
        uid: 'uid-ada',
        email: 'ada@gbstem.org',
        customClaims: { role: 'instructor' },
      })
      mockRequest.json.mockResolvedValue({ email: 'ada@gbstem.org' })

      await expect(
        lookupCoInstructorPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 404 }))
    })

    // Same message and status for "no account" as for "not accepted", so this
    // can't be used to find out whether an address has a gbSTEM account.
    it('gives the same 404 for an address with no account at all', async () => {
      mockFirestoreDocs(acceptedCaller)
      mockAdminAuth.getUserByEmail.mockRejectedValue(new Error('not found'))
      mockRequest.json.mockResolvedValue({ email: 'nobody@example.com' })

      await expect(
        lookupCoInstructorPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({
          status: 404,
          message: NOT_AN_ACCEPTED_INSTRUCTOR,
        }),
      )
    })

    it('rejects a signed-in student with a 403', async () => {
      mockRequest.json.mockResolvedValue({ email: 'ada@gbstem.org' })

      await expect(
        lookupCoInstructorPOST({
          request: mockRequest,
          locals: {
            user: { uid: 's-1', role: 'student', emailVerified: true },
          },
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
    })

    // Narrows the "is this address an accepted instructor" oracle to the only
    // people who can use the feature at all.
    it('rejects an instructor who is not themselves accepted', async () => {
      mockFirestoreDocs({})
      mockRequest.json.mockResolvedValue({ email: 'ada@gbstem.org' })

      await expect(
        lookupCoInstructorPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
    })

    it('propagates a 401 when nobody is signed in', async () => {
      mockRequest.json.mockResolvedValue({ email: 'ada@gbstem.org' })

      await expect(
        lookupCoInstructorPOST({ request: mockRequest, locals: {} } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 401 }))
    })
  })

  describe('resolveCoInstructorsPOST', () => {
    const classPath = `${classesCollection}/caller-uid-1`

    it('expands stored uids and omits ones whose account is gone', async () => {
      mockFirestoreDocs({
        [classPath]: {
          instructorUid: 'caller-uid',
          otherInstructorUids: ['uid-ada', 'uid-deleted'],
        },
        'users/uid-ada': { firstName: 'Ada', lastName: 'Lovelace' },
        [`${decisionsCollection}/uid-ada`]: { type: 'accepted' },
      })
      mockAdminAuth.getUsers.mockResolvedValue({
        users: [
          {
            uid: 'uid-ada',
            email: 'ada@gbstem.org',
            customClaims: { role: 'instructor' },
          },
        ],
        notFound: [{ uid: 'uid-deleted' }],
      })
      mockRequest.json.mockResolvedValue({
        classId: 'caller-uid-1',
        uids: ['uid-ada', 'uid-deleted'],
      })

      const res: any = await resolveCoInstructorsPOST({
        request: mockRequest,
        locals: instructorLocals,
      } as any)

      expect((await bodyOf(res)).instructors).toHaveLength(1)
      expect((await bodyOf(res)).instructors[0]).toMatchObject({
        uid: 'uid-ada',
      })
    })

    it('lets a co-instructor of the class resolve its other co-instructors', async () => {
      mockFirestoreDocs({
        [`${classesCollection}/owner-uid-1`]: {
          instructorUid: 'owner-uid',
          otherInstructorUids: ['caller-uid', 'uid-ada'],
        },
      })
      mockAuthAccounts({ 'uid-ada': 'ada@gbstem.org' })
      mockRequest.json.mockResolvedValue({
        classId: 'owner-uid-1',
        uids: ['uid-ada'],
      })

      const res: any = await resolveCoInstructorsPOST({
        request: mockRequest,
        locals: instructorLocals,
      } as any)

      expect((await bodyOf(res)).instructors).toEqual([
        expect.objectContaining({ uid: 'uid-ada', email: 'ada@gbstem.org' }),
      ])
    })

    // The disclosure this route used to allow: any instructor-role account
    // resolving any uid - a parent's, say - to a name and email address.
    it('refuses a uid the class does not list, without resolving anything', async () => {
      mockFirestoreDocs({
        [classPath]: {
          instructorUid: 'caller-uid',
          otherInstructorUids: ['uid-ada'],
        },
      })
      mockRequest.json.mockResolvedValue({
        classId: 'caller-uid-1',
        uids: ['uid-ada', 'parent-uid'],
      })

      await expect(
        resolveCoInstructorsPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(mockAdminAuth.getUsers).not.toHaveBeenCalled()
    })

    it("refuses the class's own instructor uid, which is not a co-instructor", async () => {
      mockFirestoreDocs({
        [`${classesCollection}/owner-uid-1`]: {
          instructorUid: 'owner-uid',
          otherInstructorUids: ['caller-uid'],
        },
      })
      mockRequest.json.mockResolvedValue({
        classId: 'owner-uid-1',
        uids: ['owner-uid'],
      })

      await expect(
        resolveCoInstructorsPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
    })

    it('refuses an instructor who does not teach the class', async () => {
      mockFirestoreDocs({
        [`${classesCollection}/other-uid-1`]: {
          instructorUid: 'other-uid',
          otherInstructorUids: ['uid-ada'],
        },
      })
      mockRequest.json.mockResolvedValue({
        classId: 'other-uid-1',
        uids: ['uid-ada'],
      })

      await expect(
        resolveCoInstructorsPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(mockAdminAuth.getUsers).not.toHaveBeenCalled()
    })

    it('404s for a class that does not exist', async () => {
      mockFirestoreDocs({})
      mockRequest.json.mockResolvedValue({
        classId: 'caller-uid-9',
        uids: ['uid-ada'],
      })

      await expect(
        resolveCoInstructorsPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 404 }))
    })

    it('rejects a request with no classId with a 400', async () => {
      mockRequest.json.mockResolvedValue({ uids: ['uid-ada'] })

      await expect(
        resolveCoInstructorsPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 400 }))
    })

    it('rejects a signed-in student with a 403', async () => {
      mockRequest.json.mockResolvedValue({
        classId: 'caller-uid-1',
        uids: ['uid-ada'],
      })

      await expect(
        resolveCoInstructorsPOST({
          request: mockRequest,
          locals: {
            user: { uid: 's-1', role: 'student', emailVerified: true },
          },
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
    })
  })
})

describe('hooks.server.ts handle', () => {
  let event: any
  let resolve: any
  const resolved = { headers: { set: vi.fn() } }

  beforeEach(() => {
    event = {
      cookies: {
        get: vi.fn(),
      },
      locals: {},
    }
    resolve = vi.fn(async () => resolved)
  })

  it('resolves handle successfully for student', async () => {
    event.cookies.get.mockReturnValue('sessionCookie123')
    mockAdminAuth.verifySessionCookie.mockResolvedValue({ uid: 'uid123' })
    mockAdminAuth.getUser.mockResolvedValue({
      uid: 'uid123',
      email: 'student@test.com',
      emailVerified: true,
      customClaims: { role: 'student' },
    })

    const res = await handle({ event, resolve } as any)
    expect(res).toBe(resolved)
  })

  it('redirects if user is admin (needs to go to admin portal)', async () => {
    event.cookies.get.mockReturnValue('sessionCookie123')
    mockAdminAuth.verifySessionCookie.mockResolvedValue({ uid: 'uid123' })
    mockAdminAuth.getUser.mockResolvedValue({
      uid: 'uid123',
      email: 'admin@test.com',
      emailVerified: true,
      customClaims: { role: 'admin' },
    })

    await expect(handle({ event, resolve } as any)).rejects.toEqual(
      expect.objectContaining({
        __isSvelteKitRedirect: true,
        location: 'https://admin.gbstem.org',
      }),
    )
  })
})

describe('layout and page load tests', () => {
  it('+page.ts load throws redirect', () => {
    expect(() => pageLoad()).toThrow(
      expect.objectContaining({ __isSvelteKitRedirect: true }),
    )
  })

  it('signedIn layout load redirects if no user', () => {
    expect(() => signedInLayoutLoad({ locals: { user: null } } as any)).toThrow(
      expect.objectContaining({ __isSvelteKitRedirect: true }),
    )
  })

  it('emailVerified layout load redirects if user email not verified', async () => {
    const parent = vi.fn(async () => ({}))
    await expect(
      emailVerifiedLayoutLoad({
        parent,
        locals: { user: { emailVerified: false } },
      } as any),
    ).rejects.toEqual(expect.objectContaining({ __isSvelteKitRedirect: true }))
  })

  it('signedOut layout load redirects if user logged in', () => {
    expect(() =>
      signedOutLayoutLoad({ locals: { user: { role: 'student' } } } as any),
    ).toThrow(expect.objectContaining({ __isSvelteKitRedirect: true }))
  })
})

describe('API routes POST endpoints', () => {
  let mockRequest: any
  let mockCookies: any

  beforeEach(() => {
    mockAdminAuth.getUsers.mockResolvedValue({ users: [], notFound: [] })
    mockRequest = {
      json: vi.fn(),
    }
    mockCookies = {
      set: vi.fn(),
      delete: vi.fn(),
    }
  })

  it('verifyEmailPOST emails the signed-in caller, even unverified', async () => {
    const res = await verifyEmailPOST({
      locals: { user: { email: 'test@test.com', emailVerified: false } },
    } as any)
    expect(res).toBeInstanceOf(Response)
    expect(mockAdminAuth.generateEmailVerificationLink).toHaveBeenCalledWith(
      'test@test.com',
    )
  })

  // The email change goes through the client SDK's verifyBeforeUpdateEmail,
  // which Firebase refuses without a recent sign-in. A server route that
  // issued the same link would accept any live session cookie, so none may.
  it('verifyEmailPOST ignores a body asking for an email change', async () => {
    mockRequest.json.mockResolvedValue({
      type: 'changeEmail',
      newEmail: 'new@test.com',
    })
    await verifyEmailPOST({
      request: mockRequest as any,
      locals: {
        user: { email: 'old@test.com', role: 'student', emailVerified: true },
      },
    } as any)
    expect(mockAdminAuth.generateEmailVerificationLink).toHaveBeenCalledWith(
      'old@test.com',
    )
    expect(
      mockAdminAuth.generateVerifyAndChangeEmailLink,
    ).not.toHaveBeenCalled()
  })

  it('resetPasswordPOST successfully', async () => {
    mockRequest.json.mockResolvedValue({
      email: 'test@test.com',
    })
    const res = await resetPasswordPOST({
      request: mockRequest as any,
      locals: {},
    } as any)
    expect(res).toBeInstanceOf(Response)
    expect(mockAdminAuth.generatePasswordResetLink).toHaveBeenCalledWith(
      'test@test.com',
    )
  })

  it('resetPasswordPOST ignores a signed-in caller-supplied email and uses their own', async () => {
    // A signed-in caller can only reset their own password - otherwise a
    // logged-in attacker could target any other account by supplying its
    // email here, the same hole verifyEmail doesn't have because it reads
    // the email off the session rather than the request body.
    mockRequest.json.mockResolvedValue({
      email: 'victim@test.com',
    })
    const res = await resetPasswordPOST({
      request: mockRequest as any,
      locals: { user: { email: 'attacker@test.com', emailVerified: true } },
    } as any)
    expect(res).toBeInstanceOf(Response)
    expect(mockAdminAuth.generatePasswordResetLink).toHaveBeenCalledWith(
      'attacker@test.com',
    )
  })

  // Firebase's "no user record" error used to reach the caller as a 400, so
  // a signed-out caller could tell which addresses have accounts.
  it.each(['auth/email-not-found', 'auth/user-not-found'])(
    'resetPasswordPOST answers an unknown address (%s) exactly like a known one, sending nothing',
    async (code) => {
      const notFound: any = new Error(
        'There is no user record corresponding to the provided email.',
      )
      notFound.code = code
      mockAdminAuth.generatePasswordResetLink.mockRejectedValueOnce(notFound)
      ;(MailService.send as Mock).mockClear()
      mockRequest.json.mockResolvedValue({
        email: 'nobody@test.com',
      })

      const res: any = await resetPasswordPOST({
        request: mockRequest as any,
        locals: {},
      } as any)

      expect(await bodyOf(res)).toEqual({ message: 'Email sent successfully.' })
      expect(res.status).toBe(200)
      expect(MailService.send).not.toHaveBeenCalled()
    },
  )

  it('resetPasswordPOST still reports other Firebase errors', async () => {
    const invalid: any = new Error('The email address is improperly formatted.')
    invalid.code = 'auth/invalid-email'
    mockAdminAuth.generatePasswordResetLink.mockRejectedValueOnce(invalid)
    mockRequest.json.mockResolvedValue({
      email: 'someone@test.com',
    })

    await expect(
      resetPasswordPOST({ request: mockRequest as any, locals: {} } as any),
    ).rejects.toEqual(
      expect.objectContaining({
        status: 400,
        message: 'The email address is improperly formatted.',
      }),
    )
  })

  it('resetPasswordPOST fails without an email', async () => {
    mockAdminAuth.generatePasswordResetLink.mockClear()
    mockRequest.json.mockResolvedValue({})
    await expect(
      resetPasswordPOST({ request: mockRequest as any, locals: {} } as any),
    ).rejects.toEqual(expect.objectContaining({ status: 400 }))
    expect(mockAdminAuth.generatePasswordResetLink).not.toHaveBeenCalled()
  })

  it('verifyEmailPOST returns a 500 json response when sending the email fails', async () => {
    ;(MailService.send as Mock).mockRejectedValueOnce(
      new Error('SendGrid down'),
    )

    const res = await verifyEmailPOST({
      locals: { user: { email: 'test@test.com', emailVerified: true } },
    } as any)

    expect(res.status).toBe(500)

    expect(await bodyOf(res)).toEqual({
      error: 'Failed to send email. Please try again later.',
    })
  })

  it('verifyEmailPOST propagates the auth error when the user is not signed in', async () => {
    await expect(verifyEmailPOST({ locals: {} } as any)).rejects.toEqual(
      expect.objectContaining({
        status: 401,
        __isSvelteKitError: true,
      }),
    )
  })

  it('authPOST POST and DELETE successfully', async () => {
    mockRequest.json.mockResolvedValue({ idToken: 'idToken123' })
    mockAdminAuth.verifyIdToken.mockResolvedValue({
      uid: 'uid123',
      auth_time: new Date().getTime() / 1000 - 10,
    })
    mockAdminAuth.getUser.mockResolvedValue({
      uid: 'uid123',
      customClaims: { role: 'student' },
    })
    mockAdminAuth.createSessionCookie.mockResolvedValue('sessionCookieVal')

    const res = await authPOST({
      request: mockRequest,
      cookies: mockCookies,
    } as any)
    expect(res).toBeInstanceOf(Response)
    expect(mockCookies.set).toHaveBeenCalledWith(
      '__session',
      'sessionCookieVal',
      // cookies.set()'s option is maxAge in *seconds*, not expiresIn in ms -
      // passing expiresIn silently did nothing, so the cookie was never
      // persisted for the intended 7 days.
      {
        maxAge: 60 * 60 * 24 * 7,
        httpOnly: true,
        secure: true,
        path: '/',
      },
    )

    const delRes = await authDELETE({ cookies: mockCookies } as any)
    expect(delRes).toBeInstanceOf(Response)
  })

  it('authPOST fails if user is admin', async () => {
    mockRequest.json.mockResolvedValue({ idToken: 'idToken123' })
    mockAdminAuth.verifyIdToken.mockResolvedValue({
      uid: 'uid123',
      auth_time: new Date().getTime() / 1000 - 10,
    })
    mockAdminAuth.getUser.mockResolvedValue({
      uid: 'uid123',
      customClaims: { role: 'admin' },
    })

    await expect(
      authPOST({
        request: mockRequest,
        cookies: mockCookies,
      } as any),
    ).rejects.toEqual(
      expect.objectContaining({
        status: 403,
        message: 'Admins must sign in on the admin site.',
      }),
    )
  })

  it('authPOST fails if user is reviewer', async () => {
    mockRequest.json.mockResolvedValue({ idToken: 'idToken123' })
    mockAdminAuth.verifyIdToken.mockResolvedValue({
      uid: 'uid123',
      auth_time: new Date().getTime() / 1000 - 10,
    })
    mockAdminAuth.getUser.mockResolvedValue({
      uid: 'uid123',
      customClaims: { role: 'reviewer' },
    })

    await expect(
      authPOST({
        request: mockRequest,
        cookies: mockCookies,
      } as any),
    ).rejects.toEqual(
      expect.objectContaining({
        status: 403,
        message: 'Reviewers must sign in on the admin site.',
      }),
    )
  })

  it('authPOST never reads a role out of the users document', async () => {
    // The escalation this closes: signup used to write a role into
    // users/{uid} from the browser and this route minted a custom claim from
    // it, so the claim the whole system authorizes against was a value the
    // client chose. Documents no longer carry a role, but one that somehow
    // said `instructor` must still count for nothing.
    mockRequest.json.mockResolvedValue({ idToken: 'idToken123' })
    mockAdminAuth.verifyIdToken.mockResolvedValue({
      uid: 'uid123',
      auth_time: new Date().getTime() / 1000 - 10,
    })
    mockAdminAuth.getUser.mockResolvedValue({ uid: 'uid123', customClaims: {} })
    const usersDoc = mockDoc('uid123')
    usersDoc.get = vi.fn(async () => ({
      exists: true,
      data: () => ({ role: 'instructor' }),
    }))
    mockAdminDb.collection.mockImplementation((name: string) =>
      name === 'users'
        ? ({ doc: () => usersDoc } as any)
        : (mockCollection as any),
    )

    await expect(
      authPOST({ request: mockRequest, cookies: mockCookies } as any),
    ).rejects.toEqual(
      expect.objectContaining({
        status: 403,
        message: 'Users must sign in on the admin site.',
      }),
    )
    expect(mockAdminAuth.setCustomUserClaims).not.toHaveBeenCalled()
    expect(usersDoc.get).not.toHaveBeenCalled()
    mockAdminDb.collection.mockReturnValue(mockCollection)
  })

  it('authPOST fails when the account carries no role claim', async () => {
    mockRequest.json.mockResolvedValue({ idToken: 'idToken123' })
    mockAdminAuth.verifyIdToken.mockResolvedValue({
      uid: 'uid123',
      auth_time: new Date().getTime() / 1000 - 10,
    })
    mockAdminAuth.getUser.mockResolvedValue({ uid: 'uid123', customClaims: {} })

    await expect(
      authPOST({ request: mockRequest, cookies: mockCookies } as any),
    ).rejects.toEqual(
      expect.objectContaining({
        status: 403,
        message: 'Users must sign in on the admin site.',
      }),
    )
  })

  describe('signupPOST', () => {
    const body = {
      idToken: 'idToken123',
      firstName: 'Timmy',
      lastName: 'Turner',
      accountType: 'instructor' as const,
    }

    /** Points adminDb.doc('users/uid') at a document that may or may not exist. */
    function mockProfile(exists: boolean) {
      const set = vi.fn(async () => undefined)
      mockAdminDb.doc.mockImplementation(() => ({
        get: async () => ({ exists }),
        set,
      }))
      return set
    }

    beforeEach(() => {
      mockRequest = { json: vi.fn() }
      mockAdminAuth.verifyIdToken.mockResolvedValue({ uid: 'uid123' })
      mockAdminAuth.getUser.mockResolvedValue({ uid: 'uid123' })
    })

    afterEach(() => {
      mockAdminDb.doc.mockImplementation((id: string) => mockDoc(id))
    })

    it('writes the name to the profile and the role to the claim', async () => {
      const set = mockProfile(false)
      mockRequest.json.mockResolvedValue(body)

      const res: any = await signupPOST({ request: mockRequest } as any)

      expect(await bodyOf(res)).toEqual({ role: 'instructor' })
      expect(set).toHaveBeenCalledWith({
        firstName: 'Timmy',
        lastName: 'Turner',
      })
      expect(mockAdminAuth.setCustomUserClaims).toHaveBeenCalledWith('uid123', {
        role: 'instructor',
      })
    })

    it('acts on the uid in the verified token, never one from the body', async () => {
      // The token is the whole authorization: a caller can only ever set up
      // the account they hold a token for.
      const set = mockProfile(false)
      mockRequest.json.mockResolvedValue({ ...body, uid: 'uid-victim' })

      await signupPOST({ request: mockRequest } as any)

      expect(mockAdminAuth.setCustomUserClaims).toHaveBeenCalledWith(
        'uid123',
        expect.anything(),
      )
      expect(set).toHaveBeenCalledTimes(1)
    })

    it('maps the student account type to the student role', async () => {
      mockProfile(false)
      mockRequest.json.mockResolvedValue({ ...body, accountType: 'student' })

      const res: any = await signupPOST({ request: mockRequest } as any)

      expect(await bodyOf(res)).toEqual({ role: 'student' })
    })

    it('refuses an account that already has a profile', async () => {
      // What stops this being a role-reassignment endpoint.
      mockProfile(true)
      mockRequest.json.mockResolvedValue(body)

      await expect(signupPOST({ request: mockRequest } as any)).rejects.toEqual(
        expect.objectContaining({ status: 409, __isSvelteKitError: true }),
      )
      expect(mockAdminAuth.setCustomUserClaims).not.toHaveBeenCalled()
    })

    it('refuses a role the client tries to name directly', async () => {
      mockProfile(false)
      mockRequest.json.mockResolvedValue({
        idToken: 'idToken123',
        firstName: 'Timmy',
        lastName: 'Turner',
        accountType: 'admin',
      })

      await expect(signupPOST({ request: mockRequest } as any)).rejects.toEqual(
        expect.objectContaining({ status: 400, __isSvelteKitError: true }),
      )
      expect(mockAdminAuth.setCustomUserClaims).not.toHaveBeenCalled()
    })

    it('refuses an unverifiable token', async () => {
      mockProfile(false)
      mockAdminAuth.verifyIdToken.mockRejectedValueOnce(
        new Error('Decoding Firebase ID token failed'),
      )
      mockRequest.json.mockResolvedValue(body)

      await expect(signupPOST({ request: mockRequest } as any)).rejects.toEqual(
        expect.objectContaining({ __isSvelteKitError: true }),
      )
      expect(mockAdminAuth.setCustomUserClaims).not.toHaveBeenCalled()
    })

    it('preserves claims the account already carries', async () => {
      mockProfile(false)
      mockAdminAuth.getUser.mockResolvedValue({
        uid: 'uid123',
        customClaims: { somethingElse: true },
      })
      mockRequest.json.mockResolvedValue(body)

      await signupPOST({ request: mockRequest } as any)

      expect(mockAdminAuth.setCustomUserClaims).toHaveBeenCalledWith('uid123', {
        somethingElse: true,
        role: 'instructor',
      })
    })
  })

  it('authPOST fails when the sign-in is not recent enough', async () => {
    mockRequest.json.mockResolvedValue({ idToken: 'idToken123' })
    mockAdminAuth.verifyIdToken.mockResolvedValue({
      uid: 'uid123',
      auth_time: new Date().getTime() / 1000 - 10 * 60,
    })
    mockAdminAuth.getUser.mockResolvedValue({
      uid: 'uid123',
      customClaims: { role: 'student' },
    })

    await expect(
      authPOST({ request: mockRequest, cookies: mockCookies } as any),
    ).rejects.toEqual(
      expect.objectContaining({
        status: 401,
        message: 'Recent sign in required.',
      }),
    )
  })

  // Class documents aren't readable from the browser (firestore.rules), so
  // these routes are how portal pages get them.
  describe('/api/classes', () => {
    it('returns the listing for the signed-in caller', async () => {
      mockFetchClassListings.mockReset().mockResolvedValue([{ id: 'c-1' }])
      const user = {
        uid: 'parent-uid',
        email: 'parent@test.com',
        role: 'student',
        emailVerified: true,
      }
      const res: any = await classesGET({ locals: { user } } as any)
      expect(await bodyOf(res)).toEqual({ classes: [{ id: 'c-1' }] })
      expect(mockFetchClassListings).toHaveBeenCalledWith(user)
    })

    it('refuses a caller who is not signed in', async () => {
      mockFetchClassListings.mockReset()
      await expect(classesGET({ locals: {} } as any)).rejects.toMatchObject({
        status: 401,
      })
      expect(mockFetchClassListings).not.toHaveBeenCalled()
    })
  })

  describe('/api/studentClasses', () => {
    const PARENT = {
      uid: 'parent-uid',
      email: 'parent@test.com',
      role: 'student',
      emailVerified: true,
    }
    const url = (studentUid?: string) =>
      new URL(
        `https://portal.gbstem.org/api/studentClasses${studentUid ? `?studentUid=${studentUid}` : ''}`,
      )

    beforeEach(() => {
      mockFetchStudentClasses.mockReset().mockResolvedValue([{ id: 'c-1' }])
    })

    it("returns the parent's student's classes", async () => {
      const res: any = await studentClassesGET({
        locals: { user: PARENT },
        url: url('parent-uid-1'),
      } as any)
      expect(await bodyOf(res)).toEqual({ classes: [{ id: 'c-1' }] })
      expect(mockFetchStudentClasses).toHaveBeenCalledWith(
        'parent-uid',
        'parent-uid-1',
      )
    })

    it('refuses an instructor', async () => {
      await expect(
        studentClassesGET({
          locals: { user: { ...PARENT, role: 'instructor' } },
          url: url('parent-uid-1'),
        } as any),
      ).rejects.toMatchObject({ status: 403 })
      expect(mockFetchStudentClasses).not.toHaveBeenCalled()
    })

    it('400s without a student', async () => {
      await expect(
        studentClassesGET({ locals: { user: PARENT }, url: url() } as any),
      ).rejects.toMatchObject({ status: 400 })
    })
  })

  describe('/api/communityService', () => {
    const INSTRUCTOR = {
      uid: 'teacher-uid',
      email: 'teacher@test.com',
      role: 'instructor',
      emailVerified: true,
    }

    beforeEach(() => {
      mockCommunityServiceSummary.mockReset().mockResolvedValue({
        classSessions: 8,
        subSessions: 2,
        classHours: 10,
        subHours: 3,
        totalHours: 13,
        course: 'Python 1',
        season: 'fall',
        year: 2026,
      })
      mockProfileNames
        .mockReset()
        .mockResolvedValue({ firstName: 'Alex', lastName: 'Teacher' })
      ;(MailService.send as Mock).mockClear()
    })

    it('emails the instructor the hours computed server-side, ignoring anything in the body', async () => {
      mockRequest.json.mockResolvedValue({
        firstName: 'Forged',
        hours: 777,
        season: 'spring',
        year: 1987,
        course: 'Not A Course',
        presidents: 'Somebody Else',
      })
      const res = await communityServicePOST({
        request: mockRequest as any,
        locals: { user: INSTRUCTOR },
      } as any)
      expect(res).toBeInstanceOf(Response)
      expect(mockCommunityServiceSummary).toHaveBeenCalledWith('teacher-uid')
      expect(mockProfileNames).toHaveBeenCalledWith('teacher-uid')

      const [message] = (MailService.send as Mock).mock.calls[0]
      expect(message.to).toEqual(['teacher@test.com'])
      expect(message.subject).toContain('for Alex')
      expect(message.html).toContain('13 hours')
      expect(message.html).toContain('Python 1')
      expect(message.html).toContain('fall')
      expect(message.html).toContain('2026')
      expect(message.html).toContain('Kendree Chen')
      for (const forged of [
        'Forged',
        '777',
        '1987',
        'Not A Course',
        'Somebody Else',
      ]) {
        expect(message.html).not.toContain(forged)
      }
    })

    it('returns a 500 json response when sending the email fails', async () => {
      await withRejectedSend(async () => {
        const res = await communityServicePOST({
          request: mockRequest as any,
          locals: { user: INSTRUCTOR },
        } as any)
        expect(res.status).toBe(500)
        expect(await bodyOf(res)).toEqual({
          error: 'Failed to send email. Please try again later.',
        })
      })
    })

    it('refuses a student account', async () => {
      await expect(
        communityServicePOST({
          request: mockRequest as any,
          locals: {
            user: { ...INSTRUCTOR, uid: 'parent-uid', role: 'student' },
          },
        } as any),
      ).rejects.toMatchObject({ status: 403 })
      expect(mockCommunityServiceSummary).not.toHaveBeenCalled()
      expect(MailService.send).not.toHaveBeenCalled()
    })

    it('refuses a caller who is not signed in', async () => {
      await expect(
        communityServicePOST({
          request: mockRequest as any,
          locals: {},
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({ status: 401, __isSvelteKitError: true }),
      )
    })
  })

  describe('/api/enroll', () => {
    const CLASS_ID = 'teacher-uid-1'
    const STUDENT_UID = 'parent-uid-1'
    const parentLocals = {
      user: {
        uid: 'parent-uid',
        email: 'parent@test.com',
        role: 'student',
        emailVerified: true,
      },
    }

    /** The documents as enrollStudent returns them; `classOverrides` edits the class. */
    const enrollment = (classOverrides: Record<string, unknown> = {}) => ({
      classData: {
        course: 'Python 1',
        classDay1: 'Monday',
        classTime1: '16:00',
        classDay2: 'Wednesday',
        classTime2: '16:30',
        instructorFirstName: 'Grace',
        instructorUid: 'teacher-uid',
        instructorEmail: 'stored-teacher@test.com',
        meetingLink: 'https://zoom.us/j/1',
        online: true,
        classCap: 10,
        students: [STUDENT_UID],
        ...classOverrides,
      },
      registration: {
        personal: { studentFirstName: 'Ada', studentLastName: 'Lovelace' },
        classes: [CLASS_ID],
        enrolled: true,
      },
    })

    const call = (
      handler: typeof enrollPOST | typeof enrollDELETE,
      body: unknown = { classId: CLASS_ID, studentUid: STUDENT_UID },
      locals: any = parentLocals,
    ) => {
      mockRequest.json.mockResolvedValue(body)
      return handler({ request: mockRequest as any, locals } as any)
    }

    beforeEach(() => {
      mockFirestoreDocs({ 'users/parent-uid': { firstName: 'Pat' } })
    })

    it("POST enrolls as the caller and emails them, copying the instructor's current address", async () => {
      mockEnrollStudent.mockResolvedValueOnce(enrollment())
      mockAdminAuth.getUser.mockResolvedValueOnce({
        uid: 'teacher-uid',
        email: 'current-teacher@test.com',
      })

      const res: any = await call(enrollPOST)

      expect(mockEnrollStudent).toHaveBeenCalledWith(
        { uid: 'parent-uid' },
        CLASS_ID,
        STUDENT_UID,
      )
      expect(mockAdminAuth.getUser).toHaveBeenCalledWith('teacher-uid')
      expect(MailService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: ['parent@test.com'],
          cc: ['current-teacher@test.com'],
          subject: 'Python 1 class details for Ada Lovelace',
        }),
      )
      const [message] = (MailService.send as Mock).mock.calls[0]
      // The details come from the stored documents, not from the caller.
      expect(message.html).toContain('Pat')
      expect(message.html).toContain('Monday at 4:00 PM')
      expect(message.html).toContain('Wednesday at 4:30 PM')
      expect(message.html).toContain('https://zoom.us/j/1')
      expect(message.html).toContain('current-teacher@test.com')
      expect(await bodyOf(res)).toEqual({ emailSent: true })
    })

    it('POST ignores a recipient the caller tries to name', async () => {
      mockEnrollStudent.mockResolvedValueOnce(enrollment())
      mockAdminAuth.getUser.mockResolvedValueOnce({
        uid: 'teacher-uid',
        email: 'current-teacher@test.com',
      })

      await call(enrollPOST, {
        classId: CLASS_ID,
        studentUid: STUDENT_UID,
        instructorUid: 'victim-uid',
        instructorEmail: 'victim@test.com',
      })

      expect(mockAdminAuth.getUser).not.toHaveBeenCalledWith('victim-uid')
      expect(MailService.send).toHaveBeenCalledWith(
        expect.objectContaining({ cc: ['current-teacher@test.com'] }),
      )
    })

    // The enrollment stands either way; only its confirmation goes unsent.
    it('POST sends no confirmation for a class with no instructorUid, ignoring its stored address', async () => {
      mockEnrollStudent.mockResolvedValueOnce(
        enrollment({ instructorUid: undefined }),
      )

      const res: any = await call(enrollPOST)

      expect(mockAdminAuth.getUser).not.toHaveBeenCalled()
      expect(MailService.send).not.toHaveBeenCalled()
      expect(await bodyOf(res)).toEqual({ emailSent: false })
    })

    it('POST sends no confirmation when the instructorUid names no account', async () => {
      mockEnrollStudent.mockResolvedValueOnce(enrollment())
      mockAdminAuth.getUser.mockRejectedValueOnce(new Error('user-not-found'))

      const res: any = await call(enrollPOST)

      expect(MailService.send).not.toHaveBeenCalled()
      expect(await bodyOf(res)).toEqual({ emailSent: false })
    })

    it('POST uses the in-person template for an in-person class', async () => {
      mockEnrollStudent.mockResolvedValueOnce(enrollment({ online: false }))
      mockAdminAuth.getUser.mockResolvedValueOnce({
        uid: 'teacher-uid',
        email: 'current-teacher@test.com',
      })

      await call(enrollPOST)

      const [message] = (MailService.send as Mock).mock.calls[0]
      expect(message.html).toContain('in-person')
    })

    it('POST reports the enrollment without an email when no instructor address resolves', async () => {
      mockEnrollStudent.mockResolvedValueOnce(
        enrollment({ instructorUid: undefined, instructorEmail: '' }),
      )

      const res: any = await call(enrollPOST)

      expect(MailService.send).not.toHaveBeenCalled()
      expect(await bodyOf(res)).toEqual({ emailSent: false })
    })

    it('POST reports the enrollment without an email when sending fails', async () => {
      await withRejectedSend(async () => {
        mockEnrollStudent.mockResolvedValueOnce(enrollment())
        mockAdminAuth.getUser.mockResolvedValueOnce({
          uid: 'teacher-uid',
          email: 'current-teacher@test.com',
        })

        const res: any = await call(enrollPOST)

        expect(await bodyOf(res)).toEqual({ emailSent: false })
      })
    })

    it('POST passes a refused enrollment through, and sends nothing', async () => {
      mockEnrollStudent.mockRejectedValueOnce({
        status: 409,
        message: 'That class is full.',
        __isSvelteKitError: true,
      })

      await expect(call(enrollPOST)).rejects.toEqual(
        expect.objectContaining({
          status: 409,
          message: 'That class is full.',
        }),
      )
      expect(MailService.send).not.toHaveBeenCalled()
    })

    it('POST rejects a payload without a student', async () => {
      await expect(call(enrollPOST, { classId: CLASS_ID })).rejects.toEqual(
        expect.objectContaining({ status: 400 }),
      )
      expect(mockEnrollStudent).not.toHaveBeenCalled()
    })

    it('POST rejects an instructor with a 403', async () => {
      await expect(
        call(enrollPOST, undefined, {
          user: {
            uid: 'i',
            email: 'i@x.org',
            role: 'instructor',
            emailVerified: true,
          },
        }),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(mockEnrollStudent).not.toHaveBeenCalled()
    })

    it('POST propagates the auth error when the user is not signed in', async () => {
      await expect(call(enrollPOST, undefined, {})).rejects.toEqual(
        expect.objectContaining({ status: 401, __isSvelteKitError: true }),
      )
      expect(mockEnrollStudent).not.toHaveBeenCalled()
    })

    it('DELETE unenrolls as the caller', async () => {
      mockUnenrollStudent.mockResolvedValueOnce(undefined)

      const res: any = await call(enrollDELETE)

      expect(mockUnenrollStudent).toHaveBeenCalledWith(
        { uid: 'parent-uid' },
        CLASS_ID,
        STUDENT_UID,
      )
      expect(await bodyOf(res)).toEqual({ message: 'Unenrolled from class.' })
      expect(MailService.send).not.toHaveBeenCalled()
    })

    it('DELETE rejects an instructor with a 403', async () => {
      await expect(
        call(enrollDELETE, undefined, {
          user: {
            uid: 'i',
            email: 'i@x.org',
            role: 'instructor',
            emailVerified: true,
          },
        }),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(mockUnenrollStudent).not.toHaveBeenCalled()
    })
  })

  describe('/api/interview', () => {
    const applicantLocals = {
      user: {
        uid: 'applicant-uid',
        email: 'applicant@test.com',
        role: 'instructor',
        emailVerified: true,
      },
    }

    /** The slot as bookInterviewTime books it; `overrides` edits it. */
    const booked = (overrides: Record<string, unknown> = {}) => ({
      id: 'slot-1',
      date: new Date('2026-10-01T18:00:00.000Z'),
      interviewerName: 'Interviewer',
      interviewerUid: 'interviewer-uid-1',
      meetingLink: 'https://zoom.us/j/123456789',
      intervieweeFirstName: 'Student',
      ...overrides,
    })

    const WHEN = '2026-10-01T18:00:00.000Z'
    const bookAs = (
      locals: any = applicantLocals,
      body: unknown = { date: WHEN },
    ) => {
      mockRequest.json.mockResolvedValue(body)
      return interviewPOST({ request: mockRequest as any, locals } as any)
    }
    const released = {
      id: 'slot-old',
      date: new Date('2026-09-30T18:00:00.000Z'),
      interviewerName: 'Old Interviewer',
      interviewerUid: 'old-interviewer-uid',
      intervieweeName: 'Student Applicant',
    }

    it("GET returns the applicant's interview and the times they could book", async () => {
      const data = {
        scheduledInterview: null,
        availableTimes: ['2026-10-01T18:00:00.000Z'],
        availability: null,
      }
      mockFetchInterviewData.mockResolvedValueOnce(data)

      const res: any = await interviewGET({ locals: applicantLocals } as any)

      // The real window: unit tests run with no emulator, so no e2e override.
      expect(mockFetchInterviewData).toHaveBeenCalledWith(
        'applicant-uid',
        interviewSchedulingWindow({}),
      )
      expect(await bodyOf(res)).toEqual(data)
    })

    it('GET rejects a student with a 403', async () => {
      await expect(
        interviewGET({
          locals: {
            user: {
              uid: 's',
              email: 's@x.org',
              role: 'student',
              emailVerified: true,
            },
          },
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(mockFetchInterviewData).not.toHaveBeenCalled()
    })

    it("POST books as the caller and emails them, copying the interviewer's current address", async () => {
      mockBookInterviewTime.mockResolvedValueOnce({ booked: booked() })
      mockAdminAuth.getUser.mockResolvedValueOnce({
        uid: 'interviewer-uid-1',
        email: 'updated-interviewer@test.com',
      })

      const res: any = await bookAs()

      expect(mockBookInterviewTime).toHaveBeenCalledWith(
        { uid: 'applicant-uid', email: 'applicant@test.com' },
        new Date(WHEN),
        interviewSchedulingWindow({}),
        { reschedule: undefined },
      )
      expect(mockAdminAuth.getUser).toHaveBeenCalledWith('interviewer-uid-1')
      expect(MailService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: ['applicant@test.com'],
          cc: ['updated-interviewer@test.com'],
          replyTo: 'updated-interviewer@test.com',
          subject:
            'Student, your interview with Interviewer has been scheduled',
        }),
      )
      expect((MailService.send as Mock).mock.calls.at(-1)![0].html).toContain(
        'usually take about 15 minutes',
      )
      // No interviewer address or uid goes back to the applicant.
      expect(await bodyOf(res)).toEqual({
        interview: {
          id: 'slot-1',
          date: '2026-10-01T18:00:00.000Z',
          interviewerName: 'Interviewer',
          meetingLink: 'https://zoom.us/j/123456789',
          interviewSlotStatus: 'pending',
        },
        emailSent: true,
      })
    })

    it('POST names the interview time in gbSTEM’s time zone, not the server’s', async () => {
      mockBookInterviewTime.mockResolvedValueOnce({ booked: booked() })
      mockAdminAuth.getUser.mockResolvedValueOnce({
        uid: 'interviewer-uid-1',
        email: 'interviewer@test.com',
      })

      await bookAs()

      const [message] = (MailService.send as Mock).mock.calls[0]
      expect(message.html).toContain('2:00 PM Eastern Daylight Time')
      expect(message.html).toContain('https://zoom.us/j/123456789')
    })

    it('POST strips an invalid meeting link from the confirmation email', async () => {
      mockBookInterviewTime.mockResolvedValueOnce({
        booked: booked({ meetingLink: 'javascript:alert(1)' }),
      })
      mockAdminAuth.getUser.mockResolvedValueOnce({
        uid: 'interviewer-uid-1',
        email: 'interviewer@test.com',
      })

      await bookAs()

      const [message] = (MailService.send as Mock).mock.calls[0]
      expect(message.html).not.toContain('javascript:alert(1)')
    })

    // The slot is booked by then, so the applicant is told so either way.
    it('POST still returns the booking, unconfirmed, for a slot with no interviewer uid', async () => {
      mockBookInterviewTime.mockResolvedValueOnce({
        booked: booked({ interviewerUid: undefined }),
      })

      const res: any = await bookAs()

      expect(mockAdminAuth.getUser).not.toHaveBeenCalled()
      expect(MailService.send).not.toHaveBeenCalled()
      expect((await bodyOf(res)).emailSent).toBe(false)
      expect((await bodyOf(res)).interview.id).toBe('slot-1')
    })

    it('POST still returns the booking, unconfirmed, when the interviewer uid names no account', async () => {
      mockBookInterviewTime.mockResolvedValueOnce({ booked: booked() })
      mockAdminAuth.getUser.mockRejectedValueOnce(new Error('user-not-found'))

      const res: any = await bookAs()

      expect(MailService.send).not.toHaveBeenCalled()
      expect((await bodyOf(res)).emailSent).toBe(false)
      expect((await bodyOf(res)).interview.id).toBe('slot-1')
    })

    it('POST still returns the booking when the email fails to send', async () => {
      await withRejectedSend(async () => {
        mockBookInterviewTime.mockResolvedValueOnce({ booked: booked() })
        mockAdminAuth.getUser.mockResolvedValueOnce({
          uid: 'interviewer-uid-1',
          email: 'interviewer@test.com',
        })
        const res: any = await bookAs()
        expect((await bodyOf(res)).emailSent).toBe(false)
        expect((await bodyOf(res)).interview.id).toBe('slot-1')
      })
    })

    it('POST passes a refused booking straight through and sends nothing', async () => {
      mockBookInterviewTime.mockRejectedValueOnce({
        status: 409,
        message:
          'The interview slot you selected is no longer available. Please select another slot.',
        __isSvelteKitError: true,
      })

      await expect(bookAs()).rejects.toEqual(
        expect.objectContaining({ status: 409 }),
      )
      expect(MailService.send).not.toHaveBeenCalled()
    })

    it('POST rejects a body with no instant to book', async () => {
      mockRequest.json.mockResolvedValue({
        slotId: 'slot-1',
        date: '2026-06-01',
      })

      await expect(
        interviewPOST({
          request: mockRequest as any,
          locals: applicantLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 400 }))
      expect(mockBookInterviewTime).not.toHaveBeenCalled()
    })

    it('POST rejects a student with a 403', async () => {
      await expect(
        bookAs({
          user: {
            uid: 's',
            email: 's@x.org',
            role: 'student',
            emailVerified: true,
          },
        }),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(mockBookInterviewTime).not.toHaveBeenCalled()
    })

    it('POST propagates the auth error when the user is not signed in', async () => {
      await expect(bookAs({})).rejects.toEqual(
        expect.objectContaining({ status: 401, __isSvelteKitError: true }),
      )
    })

    it('POST reschedules, confirming the new interview and telling the previous interviewer', async () => {
      mockBookInterviewTime.mockResolvedValueOnce({
        booked: booked(),
        released,
      })
      mockAdminAuth.getUser.mockImplementation(async (uid: string) => ({
        uid,
        email: `${uid}@test.com`,
      }))

      const res: any = await bookAs(applicantLocals, {
        date: WHEN,
        reschedule: true,
      })

      expect(mockBookInterviewTime).toHaveBeenCalledWith(
        expect.anything(),
        new Date(WHEN),
        expect.anything(),
        { reschedule: true },
      )
      expect(MailService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: ['old-interviewer-uid@test.com'],
          cc: ['applicant@test.com'],
          subject: 'Student Applicant has rescheduled their interview',
        }),
      )
      expect(MailService.send).toHaveBeenCalledWith(
        expect.objectContaining({ to: ['applicant@test.com'] }),
      )
      expect((await bodyOf(res)).emailSent).toBe(true)
      mockAdminAuth.getUser.mockReset()
    })

    it('DELETE cancels the caller’s interview and tells its interviewer', async () => {
      mockCancelInterview.mockResolvedValueOnce(released)
      mockAdminAuth.getUser.mockResolvedValueOnce({
        uid: 'old-interviewer-uid',
        email: 'old@test.com',
      })

      const res: any = await interviewDELETE({ locals: applicantLocals } as any)

      expect(mockCancelInterview).toHaveBeenCalledWith({
        uid: 'applicant-uid',
        email: 'applicant@test.com',
      })
      const [message] = (MailService.send as Mock).mock.calls[0]
      expect(message).toMatchObject({
        to: ['old@test.com'],
        cc: ['applicant@test.com'],
        subject: 'Student Applicant has canceled their interview',
      })
      expect(message.html).toMatch(/canceled their interview\s+with you/)
      expect(await bodyOf(res)).toEqual({ emailSent: true })
    })

    it('DELETE passes a refusal through, telling nobody', async () => {
      mockCancelInterview.mockRejectedValueOnce({
        status: 409,
        message: 'You have no interview booked to change.',
        __isSvelteKitError: true,
      })

      await expect(
        interviewDELETE({ locals: applicantLocals } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 409 }))
      expect(MailService.send).not.toHaveBeenCalled()
    })

    it('DELETE rejects a student with a 403', async () => {
      await expect(
        interviewDELETE({
          locals: { user: { uid: 's', role: 'student', emailVerified: true } },
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(mockCancelInterview).not.toHaveBeenCalled()
    })
  })

  it('remindStudentsPOST rejects payload missing required class fields with 400', async () => {
    mockRequest.json.mockResolvedValue({
      name: 'Student',
      email: 'student@test.com',
      instructorName: 'Instructor',
      instructorEmail: 'inst@test.com',
      instructorUids: [],
      class: 'Math',
      classTime: 'Monday at 2:00 PM',
    })
    await expect(
      remindStudentsPOST({
        request: mockRequest as any,
        locals: instructorLocals,
      } as any),
    ).rejects.toEqual(
      expect.objectContaining({
        status: 400,
      }),
    )
  })

  it('remindStudentsPOST rejects a non-instructor with a 403', async () => {
    mockRequest.json.mockResolvedValue({
      classId: 'c-1',
      classTime: 'Monday at 2:00 PM',
    })
    await expect(
      remindStudentsPOST({
        request: mockRequest as any,
        locals: {
          user: {
            email: 'test@test.com',
            role: 'student',
            emailVerified: true,
          },
        },
      } as any),
    ).rejects.toEqual(
      expect.objectContaining({
        status: 403,
        message: 'Only instructors can do that.',
      }),
    )
  })

  it('remindStudentsPOST logs and continues when sending an email fails', async () => {
    await withRejectedSend(async () => {
      mockFirestoreDocs({
        [`${classesCollection}/c-1`]: {
          instructorUid: 'caller-uid',
          students: ['s-1'],
        },
        [`${registrationsCollection}/s-1`]: {
          personal: {
            studentFirstName: 'Ada',
            email: 'ada@example.com',
          },
        },
      })
      mockRequest.json.mockResolvedValue({
        classId: 'c-1',
        classTime: 'Friday at 4:00 PM',
      })
      const res: any = await remindStudentsPOST({
        request: mockRequest as any,
        locals: instructorLocals,
      } as any)
      expect(res).toBeInstanceOf(Response)
      expect((await bodyOf(res)).count).toBe(0)
    })
  })

  // The point of resolving uids server-side: the cc goes to whatever
  // address the account has right now, and the client never gets to name it.
  it('remindStudentsPOST resolves co-instructor uids to current emails server-side', async () => {
    mockAuthAccounts({
      'co-uid-1': 'renamed@gbstem.org',
      'ada-parent': 'ada@example.com',
    })
    mockFirestoreDocs({
      [`${classesCollection}/c-1`]: {
        instructorUid: 'caller-uid',
        instructorFirstName: 'Lead',
        otherInstructorUids: ['co-uid-1', 'co-uid-deleted'],
        course: 'Python 1',
        students: ['ada-parent-1'],
      },
      [`${registrationsCollection}/ada-parent-1`]: {
        personal: {
          studentFirstName: 'Ada',
          email: 'stale-ada@example.com',
        },
      },
    })
    mockRequest.json.mockResolvedValue({
      classId: 'c-1',
      classTime: 'Monday at 2:00 PM',
    })

    ;(MailService.send as Mock).mockClear()
    await remindStudentsPOST({
      request: mockRequest as any,
      locals: instructorLocals,
    } as any)

    // The deleted account is dropped rather than bouncing the whole send.
    expect(MailService.send).toHaveBeenCalledWith(
      expect.objectContaining({ cc: ['renamed@gbstem.org'] }),
    )
  })

  // The class's whole teaching staff is checked, but the caller is dropped
  // by uid so whoever pressed the button doesn't get a copy of their own
  // reminder - everyone else teaching the class does.
  it('remindStudentsPOST cc’s the class’s other instructors but not the sender', async () => {
    mockAuthAccounts({
      'owner-uid': 'owner@gbstem.org',
      'ada-parent': 'ada@example.com',
    })
    mockFirestoreDocs({
      [`${classesCollection}/c-1`]: {
        instructorUid: 'owner-uid',
        instructorFirstName: 'Owner',
        otherInstructorUids: ['caller-uid'],
        course: 'Python 1',
        students: ['ada-parent-1'],
      },
      [`${registrationsCollection}/ada-parent-1`]: {
        personal: {
          studentFirstName: 'Ada',
          email: 'stale-ada@example.com',
        },
      },
    })
    mockRequest.json.mockResolvedValue({
      classId: 'c-1',
      classTime: 'Monday at 2:00 PM',
    })

    ;(MailService.send as Mock).mockClear()
    await remindStudentsPOST({
      request: mockRequest as any,
      locals: {
        user: {
          uid: 'caller-uid',
          email: 'caller@gbstem.org',
          role: 'instructor',
          emailVerified: true,
        },
      },
    } as any)

    // Only the other instructor was ever looked up - the caller is dropped
    // by uid, before resolution, so a changed email can't reintroduce them.
    expect(mockAdminAuth.getUsers).toHaveBeenCalledWith([{ uid: 'owner-uid' }])
    // ...and the family is reached at the parent account's current address,
    // not the one stored on the registration.
    expect(MailService.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: ['ada@example.com'] }),
    )
    expect(MailService.send).toHaveBeenCalledWith(
      expect.objectContaining({ cc: ['owner@gbstem.org'] }),
    )
  })

  it('remindStudentsPOST propagates the auth error when the user is not signed in', async () => {
    mockRequest.json.mockResolvedValue({
      classId: 'c-1',
      classTime: 'Monday at 2:00 PM',
    })
    await expect(
      remindStudentsPOST({ request: mockRequest as any, locals: {} } as any),
    ).rejects.toEqual(
      expect.objectContaining({ status: 401, __isSvelteKitError: true }),
    )
  })

  it('remindStudentsPOST sends reminders to all enrolled students and CCs co-instructors', async () => {
    mockAuthAccounts({
      'co-inst-1': 'coinst@gbstem.org',
      'ada-parent': 'ada@example.com',
      'charles-parent': 'charles@example.com',
    })
    mockFirestoreDocs({
      [`${classesCollection}/c-1`]: {
        instructorUid: 'caller-uid',
        instructorFirstName: 'Lead',
        otherInstructorUids: ['co-inst-1'],
        course: 'Python 1',
        students: ['ada-parent-1', 'charles-parent-1'],
      },
      [`${registrationsCollection}/ada-parent-1`]: {
        personal: {
          studentFirstName: 'Ada',
          email: 'stale-ada@example.com',
        },
      },
      [`${registrationsCollection}/charles-parent-1`]: {
        personal: {
          studentFirstName: 'Charles',
          email: 'stale-charles@example.com',
        },
      },
    })

    mockRequest.json.mockResolvedValue({
      classId: 'c-1',
      classTime: 'Friday at 4:00 PM',
    })

    ;(MailService.send as Mock).mockClear()
    const res: any = await remindStudentsPOST({
      request: mockRequest as any,
      locals: instructorLocals,
    } as any)

    expect(res).toBeInstanceOf(Response)
    expect((await bodyOf(res)).count).toBe(2)
    expect(MailService.send).toHaveBeenCalledTimes(2)
    expect(MailService.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ['ada@example.com'],
        cc: ['coinst@gbstem.org'],
        subject: 'gbSTEM Class Reminder',
      }),
    )
    expect(MailService.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ['charles@example.com'],
        cc: ['coinst@gbstem.org'],
        subject: 'gbSTEM Class Reminder',
      }),
    )
  })

  it('remindStudentsPOST sends to a single enrolled student when studentUid is specified', async () => {
    mockAuthAccounts({ 'ada-parent': 'ada@example.com' })
    mockFirestoreDocs({
      [`${classesCollection}/c-1`]: {
        instructorUid: 'caller-uid',
        instructorFirstName: 'Lead',
        course: 'Python 1',
        students: ['ada-parent-1', 'charles-parent-1'],
      },
      [`${registrationsCollection}/ada-parent-1`]: {
        personal: {
          studentFirstName: 'Ada',
          email: 'stale-ada@example.com',
        },
      },
    })

    mockRequest.json.mockResolvedValue({
      classId: 'c-1',
      classTime: 'Friday at 4:00 PM',
      studentUid: 'ada-parent-1',
    })

    ;(MailService.send as Mock).mockClear()
    const res: any = await remindStudentsPOST({
      request: mockRequest as any,
      locals: instructorLocals,
    } as any)

    expect((await bodyOf(res)).count).toBe(1)
    expect(MailService.send).toHaveBeenCalledTimes(1)
    expect(MailService.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ['ada@example.com'],
      }),
    )
  })

  it('remindStudentsPOST sends reminders when called by authorized substitute without co-instructor CCs', async () => {
    mockAuthAccounts({ 'ada-parent': 'ada@example.com' })
    mockFirestoreDocs({
      [`${substituteRequestsCollection}/c-1---1`]: {
        subInstructorId: 'caller-uid',
        subInstructorFirstName: 'Substitute',
        classNumber: 1,
      },
      [`${classesCollection}/c-1`]: {
        instructorUid: 'owner-uid',
        otherInstructorUids: ['co-inst-1'],
        course: 'Python 1',
        students: ['ada-parent-1'],
        classStatuses: ['substitute needed'],
        meetingTimes: ['2026-10-01T10:00:00.000Z'],
      },
      [`${registrationsCollection}/ada-parent-1`]: {
        personal: {
          studentFirstName: 'Ada',
          email: 'stale-ada@example.com',
        },
      },
    })

    mockRequest.json.mockResolvedValue({
      classId: 'c-1',
      classTime: 'Friday at 4:00 PM',
      subRequestId: 'c-1---1',
    })

    ;(MailService.send as Mock).mockClear()
    const res: any = await remindStudentsPOST({
      request: mockRequest as any,
      locals: instructorLocals,
    } as any)

    expect((await bodyOf(res)).count).toBe(1)
    expect(MailService.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ['ada@example.com'],
        subject: 'gbSTEM Class Reminder',
      }),
    )
    expect((MailService.send as Mock).mock.calls[0][0].cc).toBeUndefined()
  })

  it('remindStudentsPOST rejects student not in class with 400', async () => {
    mockFirestoreDocs({
      [`${classesCollection}/c-1`]: {
        instructorUid: 'caller-uid',
        students: ['s-1'],
      },
    })

    mockRequest.json.mockResolvedValue({
      classId: 'c-1',
      classTime: 'Friday at 4:00 PM',
      studentUid: 'unregistered-student',
    })

    await expect(
      remindStudentsPOST({
        request: mockRequest as any,
        locals: instructorLocals,
      } as any),
    ).rejects.toEqual(
      expect.objectContaining({
        status: 400,
        message: 'Student is not enrolled in this class.',
      }),
    )
  })

  it('remindStudentsPOST returns 400 when class has no students', async () => {
    mockFirestoreDocs({
      [`${classesCollection}/c-1`]: {
        instructorUid: 'caller-uid',
        students: [],
      },
    })

    mockRequest.json.mockResolvedValue({
      classId: 'c-1',
      classTime: 'Friday at 4:00 PM',
    })

    const res: any = await remindStudentsPOST({
      request: mockRequest as any,
      locals: instructorLocals,
    } as any)

    expect(res.status).toBe(400)
    expect((await bodyOf(res)).message).toBe(
      'That class has no students to remind.',
    )
  })

  describe('GET /api/classRoster', () => {
    it('rejects unauthenticated caller with 401', async () => {
      const url = new URL('http://localhost/api/classRoster?classId=c-1')
      await expect(classRosterGET({ url, locals: {} } as any)).rejects.toEqual(
        expect.objectContaining({ status: 401, __isSvelteKitError: true }),
      )
    })

    it('rejects student role with 403', async () => {
      const url = new URL('http://localhost/api/classRoster?classId=c-1')
      await expect(
        classRosterGET({
          url,
          locals: {
            user: { uid: 's-1', role: 'student', emailVerified: true },
          },
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({ status: 403, __isSvelteKitError: true }),
      )
    })

    it('returns 404 when class does not exist', async () => {
      mockFirestoreDocs({})
      const url = new URL(
        'http://localhost/api/classRoster?classId=nonexistent',
      )
      await expect(
        classRosterGET({
          url,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({ status: 404, message: 'Class not found.' }),
      )
    })

    it('returns 403 when instructor is neither owner, co-instructor, nor admin', async () => {
      mockFirestoreDocs({
        [`${classesCollection}/c-1`]: {
          instructorUid: 'other-instructor',
          otherInstructorUids: [],
          students: ['student-1'],
        },
      })
      const url = new URL('http://localhost/api/classRoster?classId=c-1')
      await expect(
        classRosterGET({
          url,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({
          status: 403,
          message: 'You are not an instructor of that class.',
        }),
      )
    })

    it('returns sanitized student roster for class owner, stripping demographics/PII', async () => {
      mockFirestoreDocs({
        [`${classesCollection}/c-1`]: {
          instructorUid: 'caller-uid',
          otherInstructorUids: [],
          students: ['ada-parent-1', 'student-missing'],
        },
        [`${registrationsCollection}/ada-parent-1`]: {
          personal: {
            studentFirstName: 'Ada',
            studentLastName: 'Lovelace',
            // Stale: the roster shows the parent account's current address.
            email: 'stale-ada@example.com',
            secondaryEmail: 'parent@example.com',
            phoneNumber: '555-1234',
            dateOfBirth: '2014-01-01',
            gender: 'Female',
            race: ['White'],
            frlp: 'Yes',
            parentEducation: 'College',
          },
          academic: {
            grade: 5,
            school: 'Test Academy',
          },
          inPerson: {
            allergies: 'Peanuts',
          },
        },
      })

      mockAuthAccounts({ 'ada-parent': 'ada@example.com' })

      const url = new URL('http://localhost/api/classRoster?classId=c-1')
      const res: any = await classRosterGET({
        url,
        locals: instructorLocals,
      } as any)

      expect(res).toBeInstanceOf(Response)
      expect((await bodyOf(res)).students).toEqual([
        {
          uid: 'ada-parent-1',
          name: 'Ada Lovelace',
          email: 'ada@example.com',
          secondaryEmail: 'parent@example.com',
          phone: '555-1234',
          grade: 5,
          school: 'Test Academy',
        },
        {
          uid: 'student-missing',
          name: 'Unknown Student',
          email: '',
          secondaryEmail: '',
          phone: '',
          grade: '',
          school: '',
        },
      ])
      expect((await bodyOf(res)).students[0]).not.toHaveProperty('dateOfBirth')
      expect((await bodyOf(res)).students[0]).not.toHaveProperty('gender')
      expect((await bodyOf(res)).students[0]).not.toHaveProperty('race')
      expect((await bodyOf(res)).students[0]).not.toHaveProperty('frlp')
      expect((await bodyOf(res)).students[0]).not.toHaveProperty('allergies')
    })

    it('returns roster for co-instructor', async () => {
      mockFirestoreDocs({
        [`${classesCollection}/c-1`]: {
          instructorUid: 'owner-uid',
          otherInstructorUids: ['caller-uid'],
          students: ['student-1'],
        },
        [`${registrationsCollection}/student-1`]: {
          personal: {
            studentFirstName: 'Charles',
            studentLastName: 'Babbage',
            email: 'charles@example.com',
          },
          academic: { grade: 6, school: 'London School' },
        },
      })

      const url = new URL('http://localhost/api/classRoster?classId=c-1')
      const res: any = await classRosterGET({
        url,
        locals: instructorLocals,
      } as any)
      expect((await bodyOf(res)).students[0].name).toBe('Charles Babbage')
    })

    it('returns roster for substitute when subRequestId is valid', async () => {
      mockFirestoreDocs({
        [`${substituteRequestsCollection}/c-1---1`]: {
          subInstructorId: 'caller-uid',
          classNumber: 1,
        },
        [`${classesCollection}/c-1`]: {
          instructorUid: 'owner-uid',
          students: ['student-1'],
          classStatuses: ['substitute needed'],
          meetingTimes: ['2026-10-01T10:00:00.000Z'],
        },
        [`${registrationsCollection}/student-1`]: {
          personal: {
            studentFirstName: 'Grace',
            studentLastName: 'Hopper',
            email: 'grace@example.com',
          },
        },
      })

      const url = new URL(
        'http://localhost/api/classRoster?classId=c-1&subRequestId=c-1---1',
      )
      const res: any = await classRosterGET({
        url,
        locals: instructorLocals,
      } as any)
      expect((await bodyOf(res)).students[0].name).toBe('Grace Hopper')
    })
  })

  describe('/api/availability', () => {
    const TIMES = ['2026-10-05T22:30:00.000Z', '2026-10-05T22:45:00.000Z']
    const applicantLocals = {
      user: {
        uid: 'applicant-uid',
        email: 'authenticated@test.com',
        role: 'instructor',
        emailVerified: true,
      },
    }
    const put = (locals: any = applicantLocals) =>
      availabilityPUT({ request: mockRequest as any, locals } as any)

    beforeEach(() => {
      ;(MailService.send as Mock).mockClear()
      mockSaveAvailability
        .mockReset()
        .mockImplementation(async (_uid: string, times: Date[]) => ({
          firstName: 'Grace',
          times,
        }))
    })

    it('saves the times as the signed-in applicant, then emails admins once with a summary', async () => {
      // The uid and name come from the session and the profile.
      mockRequest.json.mockResolvedValue({ times: TIMES, uid: 'someone-else' })

      const res: any = await put()

      expect(mockSaveAvailability).toHaveBeenCalledWith(
        'applicant-uid',
        TIMES.map((time) => new Date(time)),
        interviewSchedulingWindow({}),
      )
      expect(await bodyOf(res)).toEqual({ times: TIMES, emailSent: true })
      expect(MailService.send).toHaveBeenCalledTimes(1)
      const [message] = (MailService.send as Mock).mock.calls[0]
      expect(message).toMatchObject({
        to: ['admin@gbstem.org'],
        cc: ['contact@gbstem.org'],
        subject: 'Interview Availability From Grace',
      })
      expect(message.html).toContain('Mon, Oct 5: 6:30 PM – 7:00 PM')
    })

    it('emails nobody when the availability was cleared', async () => {
      mockRequest.json.mockResolvedValue({ times: [] })

      const res: any = await put()

      expect(await bodyOf(res)).toEqual({ times: [], emailSent: true })
      expect(MailService.send).not.toHaveBeenCalled()
    })

    // Interviewers work from the saved times, so a failed email doesn't fail it.
    it('still succeeds when the email fails, saying it was not sent', async () => {
      await withRejectedSend(async () => {
        mockRequest.json.mockResolvedValue({ times: TIMES })
        const res: any = await put()
        expect(mockSaveAvailability).toHaveBeenCalled()
        expect((await bodyOf(res)).emailSent).toBe(false)
      })
    })

    it.each([
      ['a local time rather than an instant', { times: ['2026-10-05T18:30'] }],
      ['no list at all', {}],
      ['more times than a grid holds', { times: Array(1001).fill(TIMES[0]) }],
    ])('refuses %s without saving', async (_, body) => {
      mockRequest.json.mockResolvedValue(body)
      await expect(put()).rejects.toEqual(
        expect.objectContaining({ status: 400 }),
      )
      expect(mockSaveAvailability).not.toHaveBeenCalled()
    })

    it('refuses a parent with a 403 and a signed-out caller with a 401', async () => {
      mockRequest.json.mockResolvedValue({ times: TIMES })
      await expect(
        put({ user: { uid: 's-1', role: 'student', emailVerified: true } }),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      await expect(put({})).rejects.toEqual(
        expect.objectContaining({ status: 401, __isSvelteKitError: true }),
      )
      expect(mockSaveAvailability).not.toHaveBeenCalled()
    })
  })

  describe('/api/substitute', () => {
    const SUB_REQUEST_ID = 'owner-uid-1---1'
    const subLocals = {
      user: {
        uid: 'sub-uid',
        email: 'sub@gbstem.org',
        role: 'instructor',
        emailVerified: true,
      },
    }

    /** The request as claimSubRequest returns it; `overrides` edits it. */
    const claimed = (overrides: Record<string, unknown> = {}) => ({
      id: SUB_REQUEST_ID,
      classNumber: 1,
      course: 'Math',
      dateOfClass: new Date('2026-09-10T20:00:00.000Z'),
      notes: 'Fractions.',
      link: 'https://zoom.us/j/1',
      originalInstructorEmail: 'stored-orig@gbstem.org',
      originalInstructorUid: 'orig-uid-1',
      requestedByUid: 'orig-uid-1',
      subInstructorId: 'sub-uid',
      subInstructorFirstName: 'Alice',
      subInstructorEmail: 'sub@gbstem.org',
      subRequestStatus: 'SubstituteFound',
      ...overrides,
    })

    const claimAs = (locals: any = subLocals) => {
      mockRequest.json.mockResolvedValue({ subRequestId: SUB_REQUEST_ID })
      return substitutePOST({ request: mockRequest as any, locals } as any)
    }

    it('GET returns the sessions the caller could cover', async () => {
      const open = [
        {
          id: 'a-1---1',
          course: 'Math',
          classNumber: 1,
          dateOfClass: '2026-09-10T20:00:00.000Z',
        },
      ]
      mockFetchOpenSubRequests.mockResolvedValueOnce(open)

      const res: any = await substituteGET({ locals: subLocals } as any)

      expect(mockFetchOpenSubRequests).toHaveBeenCalledWith('sub-uid')
      expect(await bodyOf(res)).toEqual({ subRequests: open })
    })

    it('GET rejects a student with a 403', async () => {
      await expect(
        substituteGET({
          locals: {
            user: {
              uid: 's',
              email: 's@x.org',
              role: 'student',
              emailVerified: true,
            },
          },
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(mockFetchOpenSubRequests).not.toHaveBeenCalled()
    })

    it('POST claims as the caller, emails from the stored request, and returns the claim', async () => {
      mockClaimSubRequest.mockResolvedValueOnce(claimed())
      mockAdminAuth.getUser
        .mockResolvedValueOnce({ uid: 'orig-uid-1', email: 'orig@gbstem.org' })
        .mockResolvedValueOnce({ uid: 'orig-uid-1', email: 'orig@gbstem.org' })

      const res: any = await claimAs()

      expect(mockClaimSubRequest).toHaveBeenCalledWith(
        { uid: 'sub-uid', email: 'sub@gbstem.org' },
        SUB_REQUEST_ID,
      )
      // The address on the account now, not the one stored on the request.
      expect(mockAdminAuth.getUser).toHaveBeenCalledWith('orig-uid-1')
      expect(MailService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: ['sub@gbstem.org'],
          cc: ['orig@gbstem.org'],
          replyTo: 'orig@gbstem.org',
        }),
      )
      expect((await bodyOf(res)).subRequest).toMatchObject({
        id: SUB_REQUEST_ID,
        notes: 'Fractions.',
        dateOfClass: '2026-09-10T20:00:00.000Z',
      })
    })

    it('POST names the session in gbSTEM’s time zone, not the server’s', async () => {
      mockClaimSubRequest.mockResolvedValueOnce(claimed())
      mockAdminAuth.getUser
        .mockResolvedValueOnce({ uid: 'orig-uid-1', email: 'orig@gbstem.org' })
        .mockResolvedValueOnce({ uid: 'orig-uid-1', email: 'orig@gbstem.org' })

      await claimAs()

      const [message] = (MailService.send as Mock).mock.calls[0]
      expect(message.html).toContain('4:00 PM EDT')
    })

    // Whoever asked for the sub has to hear that one turned up, and for a
    // class with co-instructors that is not always the instructor the request
    // is filed against.
    it('POST cc’s the requester alongside the original instructor', async () => {
      mockClaimSubRequest.mockResolvedValueOnce(
        claimed({ requestedByUid: 'co-uid-1' }),
      )
      mockAdminAuth.getUser
        .mockResolvedValueOnce({ uid: 'orig-uid-1', email: 'orig@gbstem.org' })
        .mockResolvedValueOnce({ uid: 'co-uid-1', email: 'co@gbstem.org' })

      await claimAs()

      expect(MailService.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: ['sub@gbstem.org'],
          cc: ['orig@gbstem.org', 'co@gbstem.org'],
          // Replies still go to the class's instructor of record.
          replyTo: 'orig@gbstem.org',
        }),
      )
    })

    it('POST does not cc the substitute, even as the one who asked', async () => {
      mockClaimSubRequest.mockResolvedValueOnce(
        claimed({ requestedByUid: 'sub-uid' }),
      )
      mockAdminAuth.getUser
        .mockResolvedValueOnce({ uid: 'orig-uid-1', email: 'orig@gbstem.org' })
        .mockResolvedValueOnce({ uid: 'sub-uid', email: 'sub@gbstem.org' })

      await claimAs()

      expect(MailService.send).toHaveBeenCalledWith(
        expect.objectContaining({ cc: ['orig@gbstem.org'] }),
      )
    })

    it('POST still sends when the requester’s account is gone', async () => {
      mockClaimSubRequest.mockResolvedValueOnce(
        claimed({ requestedByUid: 'deleted-uid' }),
      )
      mockAdminAuth.getUser
        .mockResolvedValueOnce({ uid: 'orig-uid-1', email: 'orig@gbstem.org' })
        .mockRejectedValueOnce(new Error('no such user'))

      const res = await claimAs()

      expect(res).toBeInstanceOf(Response)
      expect(MailService.send).toHaveBeenCalledWith(
        expect.objectContaining({ cc: ['orig@gbstem.org'] }),
      )
    })

    it('POST returns 400 for a request with no instructor uid, ignoring its stored address', async () => {
      mockClaimSubRequest.mockResolvedValueOnce(
        claimed({
          originalInstructorUid: undefined,
          requestedByUid: undefined,
        }),
      )

      const res = await claimAs()

      expect(mockAdminAuth.getUser).not.toHaveBeenCalled()
      expect(MailService.send).not.toHaveBeenCalled()
      expect(res.status).toBe(400)
      expect(await bodyOf(res)).toEqual({
        error: 'Original instructor email could not be resolved.',
      })
    })

    it('POST returns 400 when the instructor uid names no account', async () => {
      mockClaimSubRequest.mockResolvedValueOnce(
        claimed({ requestedByUid: undefined }),
      )
      mockAdminAuth.getUser.mockRejectedValueOnce(new Error('user-not-found'))

      const res = await claimAs()

      expect(MailService.send).not.toHaveBeenCalled()
      expect(res.status).toBe(400)
      expect(await bodyOf(res)).toEqual({
        error: 'Original instructor email could not be resolved.',
      })
    })

    it('POST returns a 500 json response when sending the email fails', async () => {
      await withRejectedSend(async () => {
        mockClaimSubRequest.mockResolvedValueOnce(
          claimed({ requestedByUid: undefined }),
        )
        mockAdminAuth.getUser.mockResolvedValueOnce({
          uid: 'orig-uid-1',
          email: 'orig@gbstem.org',
        })
        const res = await claimAs()
        expect(res.status).toBe(500)
        expect(await bodyOf(res)).toEqual({
          error: 'Failed to send email. Please try again later.',
        })
      })
    })

    it('POST passes a refused claim straight through and sends nothing', async () => {
      mockClaimSubRequest.mockRejectedValueOnce({
        status: 409,
        message: 'Somebody has already signed up to cover that class.',
        __isSvelteKitError: true,
      })

      await expect(claimAs()).rejects.toEqual(
        expect.objectContaining({ status: 409 }),
      )
      expect(MailService.send).not.toHaveBeenCalled()
    })

    it('POST rejects a body with no request id', async () => {
      mockRequest.json.mockResolvedValue({ firstName: 'Alice', course: 'Math' })

      await expect(
        substitutePOST({
          request: mockRequest as any,
          locals: subLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 400 }))
      expect(mockClaimSubRequest).not.toHaveBeenCalled()
    })

    it('POST throws 403 when user is not an instructor', async () => {
      await expect(
        claimAs({
          user: {
            uid: 's',
            email: 'student@gbstem.org',
            role: 'student',
            emailVerified: true,
          },
        }),
      ).rejects.toEqual(
        expect.objectContaining({ status: 403, __isSvelteKitError: true }),
      )
      expect(mockClaimSubRequest).not.toHaveBeenCalled()
    })

    it('POST propagates the auth error when the user is not signed in', async () => {
      await expect(claimAs({})).rejects.toEqual(
        expect.objectContaining({ status: 401, __isSvelteKitError: true }),
      )
    })
  })

  describe('meetingLinkPOST', () => {
    const originalFetch = (global as any).fetch
    // __tests__/setup.ts's stand-in for $app/env/private, which the route
    // reads at call time, so these tests can swap its values.
    const env = privateEnv as Record<string, string | undefined>
    const originalEnv = { ...env }

    /** Replaces the Entra credentials in $app/env/private for one test. */
    function setEnv(vars: Record<string, string | undefined>) {
      for (const key of [
        'MS_CLIENT_ID',
        'MS_CLIENT_SECRET',
        'MS_TENANT_ID',
        'MS_CALENDAR_USER',
        'VITE_CLIENT_ID',
        'VITE_CLIENT_SECRET',
        'VITE_TENTANT_ID',
      ]) {
        env[key] = undefined
      }
      Object.assign(env, vars)
    }

    const instructorLocals = {
      user: {
        uid: 'uid-owner',
        email: 'owner@gbstem.org',
        role: 'instructor',
        emailVerified: true,
      },
    }
    const body = {
      classId: 'uid-owner-1',
      course: 'Scratch',
      classDay1: 'Monday',
      classDay2: '',
    }

    /**
     * Points adminDb.doc() at the class documents a test declares, alongside
     * the caller's `accepted` decision unless `accepted` is false.
     */
    function mockClasses(classes: Record<string, any>, accepted = true) {
      const docs: Record<string, any> = { ...classes }
      if (accepted) {
        docs[`${decisionsCollection}/uid-owner`] = { type: 'accepted' }
      }
      mockAdminDb.doc.mockImplementation((path: string) => ({
        get: async () => ({ exists: path in docs, data: () => docs[path] }),
      }))
    }

    /** A Graph token call followed by a successful event creation. */
    function mockGraphSuccess(joinUrl = 'https://teams.example/join') {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn(async () => ({ access_token: 'abc123' })),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn(async () => ({ onlineMeeting: { joinUrl } })),
        })
      ;(global as any).fetch = fetchMock
      return fetchMock
    }

    beforeEach(() => {
      mockRequest = { json: vi.fn() }
      mockClasses({})
    })

    afterEach(() => {
      ;(global as any).fetch = originalFetch
      mockAdminDb.doc.mockImplementation((id: string) => mockDoc(id))
      setEnv(originalEnv)
    })

    it('returns only the join URL, never the Graph token', async () => {
      const fetchMock = mockGraphSuccess()
      mockClasses({
        [`${classesCollection}/uid-owner-1`]: { instructorUid: 'uid-owner' },
      })
      mockRequest.json.mockResolvedValue(body)

      const res: any = await meetingLinkPOST({
        request: mockRequest,
        locals: instructorLocals,
      } as any)

      expect(await bodyOf(res)).toEqual({
        joinUrl: 'https://teams.example/join',
      })
      expect(JSON.stringify(await bodyOf(res))).not.toContain('abc123')
      // The token is used as a bearer header server-side and goes no further.
      expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe(
        'Bearer abc123',
      )
    })

    // The role claim is chosen at signup, before any interview, so without
    // this any account could book recurring events on gbSTEM's calendar.
    it('refuses an instructor who has not been accepted, for a new class id', async () => {
      const fetchMock = mockGraphSuccess()
      mockClasses({}, false)
      mockRequest.json.mockResolvedValue(body)

      await expect(
        meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('refuses an instructor who has not been accepted, even on their own class', async () => {
      const fetchMock = mockGraphSuccess()
      mockClasses(
        {
          [`${classesCollection}/uid-owner-1`]: { instructorUid: 'uid-owner' },
        },
        false,
      )
      mockRequest.json.mockResolvedValue(body)

      await expect(
        meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('allows a co-instructor of the class', async () => {
      mockGraphSuccess()
      mockClasses({
        [`${classesCollection}/uid-owner-1`]: {
          instructorUid: 'uid-someone-else',
          otherInstructorUids: ['uid-owner'],
        },
      })
      mockRequest.json.mockResolvedValue(body)

      const res: any = await meetingLinkPOST({
        request: mockRequest,
        locals: instructorLocals,
      } as any)

      expect(await bodyOf(res)).toEqual({
        joinUrl: 'https://teams.example/join',
      })
    })

    it('allows a class that does not exist yet under the caller uid', async () => {
      mockGraphSuccess()
      mockClasses({})
      mockRequest.json.mockResolvedValue(body)

      const res: any = await meetingLinkPOST({
        request: mockRequest,
        locals: instructorLocals,
      } as any)

      expect(await bodyOf(res)).toEqual({
        joinUrl: 'https://teams.example/join',
      })
    })

    it('refuses a class the caller does not teach', async () => {
      mockGraphSuccess()
      mockClasses({
        [`${classesCollection}/uid-owner-1`]: {
          instructorUid: 'uid-someone-else',
          otherInstructorUids: [],
        },
      })
      mockRequest.json.mockResolvedValue(body)

      await expect(
        meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({ status: 403, __isSvelteKitError: true }),
      )
    })

    it("refuses a new class id that isn't the caller's own", async () => {
      mockGraphSuccess()
      mockClasses({})
      mockRequest.json.mockResolvedValue({ ...body, classId: 'uid-victim-1' })

      await expect(
        meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({ status: 403, __isSvelteKitError: true }),
      )
    })

    it('refuses a signed-in non-instructor', async () => {
      mockRequest.json.mockResolvedValue(body)

      await expect(
        meetingLinkPOST({
          request: mockRequest,
          locals: {
            user: { uid: 'uid-kid', role: 'student', emailVerified: true },
          },
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({ status: 403, __isSvelteKitError: true }),
      )
    })

    it('refuses an unauthenticated caller', async () => {
      mockRequest.json.mockResolvedValue(body)

      await expect(
        meetingLinkPOST({ request: mockRequest, locals: {} } as any),
      ).rejects.toEqual(
        expect.objectContaining({ status: 401, __isSvelteKitError: true }),
      )
    })

    it('surfaces a 502 when Graph refuses the token request', async () => {
      ;(global as any).fetch = vi.fn(async () => ({
        ok: false,
        json: vi.fn().mockResolvedValue({ error: 'invalid_client' }),
      }))
      mockClasses({
        [`${classesCollection}/uid-owner-1`]: { instructorUid: 'uid-owner' },
      })
      mockRequest.json.mockResolvedValue(body)

      await expect(
        meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({ status: 502, __isSvelteKitError: true }),
      )
    })

    it('surfaces a 502 when Graph creates no online meeting', async () => {
      ;(global as any).fetch = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn(async () => ({ access_token: 'abc123' })),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: vi.fn(async () => ({})),
        })
      mockClasses({
        [`${classesCollection}/uid-owner-1`]: { instructorUid: 'uid-owner' },
      })
      mockRequest.json.mockResolvedValue(body)

      await expect(
        meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({ status: 502, __isSvelteKitError: true }),
      )
    })

    it('rejects a body with no class day', async () => {
      mockRequest.json.mockResolvedValue({ ...body, classDay1: '' })

      await expect(
        meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({ status: 400, __isSvelteKitError: true }),
      )
    })

    describe('Entra credentials', () => {
      const owned = { instructorUid: 'uid-owner' }

      it('prefers the MS_* variables', async () => {
        setEnv({
          MS_CLIENT_ID: 'ms-id',
          MS_CLIENT_SECRET: 'ms-secret',
          MS_TENANT_ID: 'ms-tenant',
          MS_CALENDAR_USER: 'classes@gbstem.test',
          VITE_CLIENT_ID: 'vite-id',
          VITE_CLIENT_SECRET: 'vite-secret',
          VITE_TENTANT_ID: 'vite-tenant',
        })
        const fetchMock = mockGraphSuccess()
        mockClasses({ [`${classesCollection}/uid-owner-1`]: owned })
        mockRequest.json.mockResolvedValue(body)

        await meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any)

        const [tokenUrl, tokenInit] = fetchMock.mock.calls[0]
        expect(tokenUrl).toContain('/ms-tenant/')
        expect(tokenInit.body).toContain('client_id=ms-id')
        expect(tokenInit.body).toContain('client_secret=ms-secret')
      })

      it('falls back to the VITE_* variables when the MS_* ones are unset', async () => {
        // The transitional state: production holds the old values as secrets
        // that cannot be read back and copied to the new names.
        setEnv({
          MS_CALENDAR_USER: 'classes@gbstem.test',
          VITE_CLIENT_ID: 'vite-id',
          VITE_CLIENT_SECRET: 'vite-secret',
          VITE_TENTANT_ID: 'vite-tenant',
        })
        const fetchMock = mockGraphSuccess()
        mockClasses({ [`${classesCollection}/uid-owner-1`]: owned })
        mockRequest.json.mockResolvedValue(body)

        const res: any = await meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any)

        expect(await bodyOf(res)).toEqual({
          joinUrl: 'https://teams.example/join',
        })
        const [tokenUrl, tokenInit] = fetchMock.mock.calls[0]
        expect(tokenUrl).toContain('/vite-tenant/')
        expect(tokenInit.body).toContain('client_id=vite-id')
        expect(tokenInit.body).toContain('client_secret=vite-secret')
      })

      it('logs [legacy-vite-env-fallback] whenever an old name is used', async () => {
        // The signal for when the fallback can be deleted: it is done when
        // this line stops appearing in the logs.
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        setEnv({
          MS_CALENDAR_USER: 'classes@gbstem.test',
          VITE_CLIENT_ID: 'vite-id',
          VITE_CLIENT_SECRET: 'vite-secret',
          VITE_TENTANT_ID: 'vite-tenant',
        })
        mockGraphSuccess()
        mockClasses({ [`${classesCollection}/uid-owner-1`]: owned })
        mockRequest.json.mockResolvedValue(body)

        await meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any)

        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('[legacy-vite-env-fallback]'),
        )
        warn.mockRestore()
      })

      it('does not log the fallback warning when every MS_* name is set', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        mockGraphSuccess()
        mockClasses({ [`${classesCollection}/uid-owner-1`]: owned })
        mockRequest.json.mockResolvedValue(body)

        await meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any)

        expect(warn).not.toHaveBeenCalledWith(
          expect.stringContaining('[legacy-vite-env-fallback]'),
        )
        warn.mockRestore()
      })

      it('uses the known tenant id when neither tenant variable is set', async () => {
        // A tenant id is not a secret, so a missing or misspelled variable
        // should not take the feature down.
        setEnv({
          MS_CLIENT_ID: 'ms-id',
          MS_CLIENT_SECRET: 'ms-secret',
          MS_CALENDAR_USER: 'classes@gbstem.test',
        })
        const fetchMock = mockGraphSuccess()
        mockClasses({ [`${classesCollection}/uid-owner-1`]: owned })
        mockRequest.json.mockResolvedValue(body)

        await meetingLinkPOST({
          request: mockRequest,
          locals: instructorLocals,
        } as any)

        expect(fetchMock.mock.calls[0][0]).toContain(
          '/c9f983d8-6c86-4534-8471-99c48eaab882/',
        )
      })

      it('returns a 503 naming what is missing when no credential is set', async () => {
        setEnv({ MS_CALENDAR_USER: 'classes@gbstem.test' })
        const fetchMock = mockGraphSuccess()
        mockClasses({ [`${classesCollection}/uid-owner-1`]: owned })
        mockRequest.json.mockResolvedValue(body)

        await expect(
          meetingLinkPOST({
            request: mockRequest,
            locals: instructorLocals,
          } as any),
        ).rejects.toEqual(
          expect.objectContaining({ status: 503, __isSvelteKitError: true }),
        )
        // Never reached Microsoft with an undefined secret.
        expect(fetchMock).not.toHaveBeenCalled()
      })

      it('returns a 503 when the calendar mailbox is unset', async () => {
        setEnv({
          MS_CLIENT_ID: 'ms-id',
          MS_CLIENT_SECRET: 'ms-secret',
          MS_TENANT_ID: 'ms-tenant',
        })
        mockGraphSuccess()
        mockClasses({ [`${classesCollection}/uid-owner-1`]: owned })
        mockRequest.json.mockResolvedValue(body)

        await expect(
          meetingLinkPOST({
            request: mockRequest,
            locals: instructorLocals,
          } as any),
        ).rejects.toEqual(
          expect.objectContaining({ status: 503, __isSvelteKitError: true }),
        )
      })
    })
  })
})

/**
 * The two endpoints that exist because a substitute cannot write to the class
 * they are covering: firestore.rules opens a class document to its own
 * instructors and its co-instructors, and a substitute is neither. Their
 * claim to write lives in the sub request naming them, which rules cannot
 * follow - so the Admin SDK checks it here, and these are the tests of that
 * check.
 */
describe('substitute session endpoints', () => {
  let mockRequest: any

  const SUB_REQUEST_ID = 'owner-uid-1---2'
  const substituteLocals = {
    user: {
      uid: 'sub-uid',
      email: 'sub@gbstem.org',
      role: 'instructor',
      emailVerified: true,
    },
  }

  /**
   * Points adminDb.doc() at a sub request and the class it belongs to.
   * `overrides` edits either document for the case under test.
   */
  function mockSubRequestAndClass(overrides: {
    subRequest?: Record<string, unknown>
    classData?: Record<string, unknown>
    missing?: 'subRequest' | 'class'
  }) {
    const subRequest = {
      classNumber: 2,
      course: 'Python 1',
      dateOfClass: 'timestamp-for-week-2',
      subInstructorId: 'sub-uid',
      subInstructorFirstName: 'Sub',
      subRequestStatus: 'SubstituteFound',
      ...overrides.subRequest,
    }
    const classData = {
      meetingLink: 'https://zoom.us/j/1',
      completedClassDates: ['timestamp-for-week-1'],
      classStatuses: ['EverythingComplete', 'ClassInFuture', 'ClassInFuture'],
      feedbackCompleted: [true, false, false],
      ...overrides.classData,
    }
    mockAdminDb.doc.mockImplementation((path: string) => {
      if (path === `${substituteRequestsCollection}/${SUB_REQUEST_ID}`) {
        return {
          get: async () => ({
            exists: overrides.missing !== 'subRequest',
            data: () => subRequest,
          }),
        }
      }
      if (path.startsWith(`${classesCollection}/`)) {
        return {
          get: async () => ({
            exists: overrides.missing !== 'class',
            data: () => classData,
          }),
        }
      }
      return { get: async () => ({ exists: false, data: () => undefined }) }
    })
    return { subRequest, classData }
  }

  beforeEach(() => {
    mockRequest = { json: vi.fn() }
  })

  afterEach(() => {
    mockAdminDb.doc.mockImplementation((id: string) => mockDoc(id))
  })

  describe('/api/substituteSession', () => {
    const linkUrl = new URL(
      `https://portal.gbstem.org/api/substituteSession?subRequestId=${SUB_REQUEST_ID}`,
    )

    it("GET gives the substitute the class's meeting link, writing nothing", async () => {
      mockSubRequestAndClass({})
      const res: any = await substituteSessionGET({
        locals: substituteLocals,
        url: linkUrl,
      } as any)
      expect(await bodyOf(res)).toEqual({ meetingLink: 'https://zoom.us/j/1' })
      expect(mockAdminDb.runTransaction).not.toHaveBeenCalled()
    })

    it('GET refuses an instructor who is not the substitute for that class', async () => {
      mockSubRequestAndClass({
        subRequest: { subInstructorId: 'someone-else' },
      })
      await expect(
        substituteSessionGET({ locals: substituteLocals, url: linkUrl } as any),
      ).rejects.toMatchObject({ status: 403 })
    })

    it('marks the session held and asks the substitute for feedback', async () => {
      mockSubRequestAndClass({})
      mockRequest.json.mockResolvedValue({ subRequestId: SUB_REQUEST_ID })

      const res: any = await substituteSessionPOST({
        request: mockRequest as any,
        locals: substituteLocals,
      } as any)

      expect(await bodyOf(res)).toEqual({
        meetingLink: 'https://zoom.us/j/1',
        alreadyRecorded: false,
      })
      // The class is written once, the request once, in one transaction that
      // also made both reads - the arrays are rewritten from what it read.
      expect(mockAdminDb.runTransaction).toHaveBeenCalledTimes(1)
      expect(mockTransaction.get).toHaveBeenCalledTimes(2)
      const [, classPayload] = mockTransaction.update.mock.calls[0]
      expect(classPayload.completedClassDates).toEqual([
        'timestamp-for-week-1',
        'timestamp-for-week-2',
      ])
      // Indexed by classNumber - 1: week 2, leaving weeks 1 and 3 alone.
      expect(classPayload.classStatuses).toEqual([
        'EverythingComplete',
        'FeedbackIncomplete',
        'ClassInFuture',
      ])
      const [, subRequestPayload] = mockTransaction.update.mock.calls[1]
      expect(subRequestPayload).toEqual({
        subRequestStatus: 'SubstituteFeedbackNeeded',
      })
    })

    it('is idempotent - joining twice records the date once', async () => {
      mockSubRequestAndClass({
        subRequest: { subRequestStatus: 'SubstituteFeedbackNeeded' },
      })
      mockRequest.json.mockResolvedValue({ subRequestId: SUB_REQUEST_ID })

      const res: any = await substituteSessionPOST({
        request: mockRequest as any,
        locals: substituteLocals,
      } as any)

      // The link still comes back, so a dropped call can be rejoined.
      expect(await bodyOf(res)).toEqual({
        meetingLink: 'https://zoom.us/j/1',
        alreadyRecorded: true,
      })
      expect(mockTransaction.update).not.toHaveBeenCalled()
    })

    it('refuses an instructor who is not the substitute for that class', async () => {
      mockSubRequestAndClass({
        subRequest: { subInstructorId: 'someone-else' },
      })
      mockRequest.json.mockResolvedValue({ subRequestId: SUB_REQUEST_ID })

      await expect(
        substituteSessionPOST({
          request: mockRequest as any,
          locals: substituteLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({
          status: 403,
          message: 'You are not the substitute for that class.',
        }),
      )
      expect(mockTransaction.update).not.toHaveBeenCalled()
    })

    it('refuses a request nobody has signed up for', async () => {
      mockSubRequestAndClass({ subRequest: { subInstructorId: '' } })
      mockRequest.json.mockResolvedValue({ subRequestId: SUB_REQUEST_ID })

      await expect(
        substituteSessionPOST({
          request: mockRequest as any,
          locals: substituteLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
    })

    it('404s a request or class that has since been deleted', async () => {
      mockSubRequestAndClass({ missing: 'subRequest' })
      mockRequest.json.mockResolvedValue({ subRequestId: SUB_REQUEST_ID })
      await expect(
        substituteSessionPOST({
          request: mockRequest as any,
          locals: substituteLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({
          status: 404,
          message: 'That substitute request no longer exists.',
        }),
      )

      mockSubRequestAndClass({ missing: 'class' })
      await expect(
        substituteSessionPOST({
          request: mockRequest as any,
          locals: substituteLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 404 }))
    })

    it('refuses a session that is off the end of the schedule', async () => {
      // The per-session arrays are indexed by `classNumber - 1`, and writing
      // past the end extends the array with holes rather than failing - so a
      // request left pointing at a session the instructor has since deleted
      // has to be caught before anything is written.
      mockSubRequestAndClass({ subRequest: { classNumber: 9 } })
      mockRequest.json.mockResolvedValue({ subRequestId: SUB_REQUEST_ID })

      await expect(
        substituteSessionPOST({
          request: mockRequest as any,
          locals: substituteLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({
          status: 400,
          message: expect.stringContaining('no longer on the schedule'),
        }),
      )
      expect(mockTransaction.update).not.toHaveBeenCalled()
    })

    it('rejects a caller who is not an instructor at all', async () => {
      mockSubRequestAndClass({})
      mockRequest.json.mockResolvedValue({ subRequestId: SUB_REQUEST_ID })

      await expect(
        substituteSessionPOST({
          request: mockRequest as any,
          locals: {
            user: {
              uid: 's',
              email: 's@x.org',
              role: 'student',
              emailVerified: true,
            },
          },
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
    })
  })

  describe('/api/substituteFeedback', () => {
    const feedbackBody = {
      subRequestId: SUB_REQUEST_ID,
      date: '2026-10-02',
      feedback: 'Covered lists and loops.',
      attendanceList: { 'Ada Lovelace': { present: true } },
      classNumber: 2,
    }

    it('files the feedback, completes the session and closes the request', async () => {
      mockSubRequestAndClass({})
      mockRequest.json.mockResolvedValue(feedbackBody)

      const res: any = await substituteFeedbackPOST({
        request: mockRequest as any,
        locals: substituteLocals,
      } as any)

      expect((await bodyOf(res)).feedbackId).toMatch(/^owner-uid-1-\d+$/)
      expect(mockAdminDb.runTransaction).toHaveBeenCalledTimes(1)
      expect(mockTransaction.get).toHaveBeenCalledTimes(2)
      const [, feedbackDoc] = mockTransaction.set.mock.calls[0]
      expect(feedbackDoc).toEqual(
        expect.objectContaining({
          date: '2026-10-02',
          feedback: 'Covered lists and loops.',
          attendanceList: { 'Ada Lovelace': { present: true } },
          classNumber: 2,
          // Both read off the request rather than taken from the browser.
          courseName: 'Python 1',
          instructorName: 'Sub',
        }),
      )
      const [, classPayload] = mockTransaction.update.mock.calls[0]
      expect(classPayload.feedbackCompleted).toEqual([true, true, false])
      expect(classPayload.classStatuses).toEqual([
        'EverythingComplete',
        'EverythingComplete',
        'ClassInFuture',
      ])
      // Closing the request out is what credits the substitute's hours, so it
      // has to be in the same transaction as the feedback.
      const [, subRequestPayload] = mockTransaction.update.mock.calls[1]
      expect(subRequestPayload).toEqual({
        subRequestStatus: 'NoSubstituteNeeded',
      })
    })

    it('refuses feedback filed against a different session', async () => {
      mockSubRequestAndClass({})
      mockRequest.json.mockResolvedValue({ ...feedbackBody, classNumber: 3 })

      await expect(
        substituteFeedbackPOST({
          request: mockRequest as any,
          locals: substituteLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({
          status: 400,
          message: expect.stringContaining('That request is for class #2'),
        }),
      )
      expect(mockTransaction.update).not.toHaveBeenCalled()
    })

    it('refuses an instructor who is not the substitute for that class', async () => {
      mockSubRequestAndClass({
        subRequest: { subInstructorId: 'someone-else' },
      })
      mockRequest.json.mockResolvedValue(feedbackBody)

      await expect(
        substituteFeedbackPOST({
          request: mockRequest as any,
          locals: substituteLocals,
        } as any),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(mockTransaction.update).not.toHaveBeenCalled()
    })

    it('rejects an empty reflection rather than storing one', async () => {
      mockSubRequestAndClass({})
      mockRequest.json.mockResolvedValue({ ...feedbackBody, feedback: '' })

      await expect(
        substituteFeedbackPOST({
          request: mockRequest as any,
          locals: substituteLocals,
        } as any),
      ).rejects.toEqual(
        expect.objectContaining({
          status: 400,
          message: expect.stringContaining('Reflection/feedback is required'),
        }),
      )
    })
  })
})

describe('class feedback endpoints', () => {
  const call = (handler: any, body: unknown, locals: any) =>
    handler({
      request: { json: vi.fn(async () => body) },
      locals,
    } as any)

  beforeEach(() => {
    mockFileInstructorFeedback.mockResolvedValue('owner-uid-1-123')
    mockFileStudentFeedback.mockResolvedValue('owner-uid-1-123')
  })

  describe('/api/instructorFeedback', () => {
    const body = {
      classId: 'owner-uid-1',
      date: '2026-10-02',
      feedback: 'Covered lists and loops.',
      attendanceList: { 'Ada Lovelace': { present: true } },
      classNumber: 2,
    }

    it("files the caller's feedback and returns the document id", async () => {
      const res: any = await call(
        instructorFeedbackPOST,
        body,
        instructorLocals,
      )

      expect(mockFileInstructorFeedback).toHaveBeenCalledWith(
        { uid: 'caller-uid' },
        body,
      )
      expect(await bodyOf(res)).toEqual({ feedbackId: 'owner-uid-1-123' })
    })

    it('drops the fields the server fills in itself', async () => {
      await call(
        instructorFeedbackPOST,
        {
          ...body,
          courseName: 'Forged',
          instructorName: 'Someone Else',
          semester: 'Spring20',
        },
        instructorLocals,
      )

      expect(mockFileInstructorFeedback).toHaveBeenCalledWith(
        { uid: 'caller-uid' },
        body,
      )
    })

    it('coerces a typed session number', async () => {
      await call(
        instructorFeedbackPOST,
        { ...body, classNumber: '2' },
        instructorLocals,
      )

      expect(mockFileInstructorFeedback.mock.calls[0][1].classNumber).toBe(2)
    })

    it('refuses a signed-out caller', async () => {
      await expect(
        call(instructorFeedbackPOST, body, { user: null }),
      ).rejects.toEqual(expect.objectContaining({ status: 401 }))
      expect(mockFileInstructorFeedback).not.toHaveBeenCalled()
    })

    it('refuses a student account', async () => {
      await expect(
        call(instructorFeedbackPOST, body, {
          user: { uid: 'parent-uid', role: 'student', emailVerified: true },
        }),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(mockFileInstructorFeedback).not.toHaveBeenCalled()
    })

    it.each([
      [
        'an empty reflection',
        { feedback: '' },
        'Reflection/feedback is required',
      ],
      ['no class', { classId: '' }, 'A class is required'],
      ['no date', { date: '' }, 'Date of class is required'],
      ['session zero', { classNumber: 0 }, 'classNumber'],
      [
        'attendance that is not a checkbox',
        { attendanceList: { Ada: { present: 'yes' } } },
        'attendanceList',
      ],
    ])('rejects %s', async (_label, overrides, message) => {
      await expect(
        call(
          instructorFeedbackPOST,
          { ...body, ...overrides },
          instructorLocals,
        ),
      ).rejects.toEqual(
        expect.objectContaining({
          status: 400,
          message: expect.stringContaining(message),
        }),
      )
      expect(mockFileInstructorFeedback).not.toHaveBeenCalled()
    })

    it("passes on the DAL's refusal", async () => {
      mockFileInstructorFeedback.mockRejectedValueOnce({
        status: 403,
        message: 'You are not an instructor of that class.',
        __isSvelteKitError: true,
      })

      await expect(
        call(instructorFeedbackPOST, body, instructorLocals),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
    })
  })

  describe('/api/studentFeedback', () => {
    const parentLocals = {
      user: {
        uid: 'parent-uid',
        email: 'parent@test.com',
        role: 'student',
        emailVerified: true,
      },
    }
    const body = {
      studentId: 'parent-uid-1',
      classId: 'owner-uid-1',
      date: '2026-10-02',
      rating: 4,
      feedback: 'Loved it!',
    }

    it("files the caller's feedback and returns the document id", async () => {
      const res: any = await call(studentFeedbackPOST, body, parentLocals)

      expect(mockFileStudentFeedback).toHaveBeenCalledWith(
        { uid: 'parent-uid' },
        body,
      )
      expect(await bodyOf(res)).toEqual({ feedbackId: 'owner-uid-1-123' })
    })

    it('drops the fields the server fills in itself', async () => {
      await call(
        studentFeedbackPOST,
        {
          ...body,
          studentName: 'Forged',
          course: 'Forged',
          instructor: 'Forged',
          semester: 'Spring20',
        },
        parentLocals,
      )

      expect(mockFileStudentFeedback).toHaveBeenCalledWith(
        { uid: 'parent-uid' },
        body,
      )
    })

    it('refuses a signed-out caller', async () => {
      await expect(
        call(studentFeedbackPOST, body, { user: null }),
      ).rejects.toEqual(expect.objectContaining({ status: 401 }))
      expect(mockFileStudentFeedback).not.toHaveBeenCalled()
    })

    it('refuses an instructor account', async () => {
      await expect(
        call(studentFeedbackPOST, body, instructorLocals),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
      expect(mockFileStudentFeedback).not.toHaveBeenCalled()
    })

    it.each([
      ['a rating above 5', { rating: 6 }, 'Rating must be at most 5'],
      ['a rating below 1', { rating: 0 }, 'Rating must be at least 1'],
      ['a fractional rating', { rating: 2.5 }, 'rating'],
      ['empty feedback', { feedback: '' }, 'Feedback is required'],
      ['no student', { studentId: '' }, 'Please select a child'],
      ['no class', { classId: '' }, 'Please select a course'],
    ])('rejects %s', async (_label, overrides, message) => {
      await expect(
        call(studentFeedbackPOST, { ...body, ...overrides }, parentLocals),
      ).rejects.toEqual(
        expect.objectContaining({
          status: 400,
          message: expect.stringContaining(message),
        }),
      )
      expect(mockFileStudentFeedback).not.toHaveBeenCalled()
    })

    it("passes on the DAL's refusal", async () => {
      mockFileStudentFeedback.mockRejectedValueOnce({
        status: 403,
        message: 'That student is not enrolled in that class.',
        __isSvelteKitError: true,
      })

      await expect(
        call(studentFeedbackPOST, body, parentLocals),
      ).rejects.toEqual(expect.objectContaining({ status: 403 }))
    })
  })
})

describe('/api/classDetails', () => {
  const classDetailsBody = {
    classId: 'caller-uid-1',
    details: {
      course: 'Python 1',
      gradeRecommendation: '6-8',
      classCap: 7,
      meetingLink: '',
      classDay1: 'Monday',
      classTime1: '16:00',
      classDay2: '',
      classTime2: '',
      online: true,
      otherInstructorUids: ['co-uid'],
    },
    schedule: {
      meetingTimes: ['2026-10-05T20:00:00.000Z'],
      feedbackCompleted: [false],
      classStatuses: ['ClassInFuture'],
    },
  }

  const postWith = (body: unknown, locals: any = instructorLocals) =>
    classDetailsPOST({
      request: { json: async () => body },
      locals,
    } as any)

  beforeEach(() => {
    mockSaveClassDetails.mockResolvedValue(undefined)
  })

  it("GET returns the signed-in instructor's classes", async () => {
    mockFetchInstructorClasses.mockResolvedValue({
      'caller-uid-1': { course: 'Python 1' },
    })

    const res: any = await classDetailsGET({ locals: instructorLocals } as any)

    expect(mockFetchInstructorClasses).toHaveBeenCalledWith('caller-uid')
    expect(await bodyOf(res)).toEqual({
      classes: { 'caller-uid-1': { course: 'Python 1' } },
    })
  })

  it('GET rejects a student with a 403 and a signed-out caller with a 401', async () => {
    await expect(
      classDetailsGET({
        locals: { user: { uid: 's-1', role: 'student', emailVerified: true } },
      } as any),
    ).rejects.toEqual(expect.objectContaining({ status: 403 }))
    await expect(classDetailsGET({ locals: {} } as any)).rejects.toEqual(
      expect.objectContaining({ status: 401 }),
    )
    expect(mockFetchInstructorClasses).not.toHaveBeenCalled()
  })

  it('POST saves as the signed-in instructor, with schedule dates as Dates', async () => {
    const res: any = await postWith(classDetailsBody)

    expect(await bodyOf(res)).toEqual({ classId: 'caller-uid-1' })
    const [caller, classId, details, schedule] =
      mockSaveClassDetails.mock.calls[0]
    expect(caller).toEqual({ uid: 'caller-uid', email: 'caller@gbstem.org' })
    expect(classId).toBe('caller-uid-1')
    expect(details).toEqual(classDetailsBody.details)
    expect(schedule.meetingTimes).toEqual([
      new Date('2026-10-05T20:00:00.000Z'),
    ])
  })

  // A stored link is opened by co-instructors, substitutes and parents, so a
  // javascript: URL here ran as whoever clicked it.
  it('POST refuses a meeting link that is not an allowed https host, without saving', async () => {
    await expect(
      postWith({
        ...classDetailsBody,
        details: {
          ...classDetailsBody.details,
          meetingLink: "javascript://teams.microsoft.com/%0aalert('x')",
        },
      }),
    ).rejects.toEqual(expect.objectContaining({ status: 400 }))
    expect(mockSaveClassDetails).not.toHaveBeenCalled()
  })

  it('POST accepts a branded Zoom link', async () => {
    await postWith({
      ...classDetailsBody,
      details: {
        ...classDetailsBody.details,
        meetingLink: 'https://mit.zoom.us/j/99593863281',
      },
    })

    expect(mockSaveClassDetails.mock.calls[0][2].meetingLink).toBe(
      'https://mit.zoom.us/j/99593863281',
    )
  })

  it('POST drops ownership and roster fields rather than passing them on', async () => {
    await postWith({
      ...classDetailsBody,
      details: {
        ...classDetailsBody.details,
        instructorUid: 'someone-else',
        students: ['student-1'],
      },
    })

    const [, , details] = mockSaveClassDetails.mock.calls[0]
    expect(details).not.toHaveProperty('instructorUid')
    expect(details).not.toHaveProperty('students')
  })

  it('POST refuses a schedule whose arrays disagree in length', async () => {
    await expect(
      postWith({
        ...classDetailsBody,
        schedule: { ...classDetailsBody.schedule, classStatuses: [] },
      }),
    ).rejects.toEqual(expect.objectContaining({ status: 400 }))
    expect(mockSaveClassDetails).not.toHaveBeenCalled()
  })

  it('POST rejects a student with a 403', async () => {
    await expect(
      postWith(classDetailsBody, {
        user: { uid: 's-1', role: 'student', emailVerified: true },
      }),
    ).rejects.toEqual(expect.objectContaining({ status: 403 }))
    expect(mockSaveClassDetails).not.toHaveBeenCalled()
  })

  it("POST passes the save's refusal straight through", async () => {
    mockSaveClassDetails.mockRejectedValue({
      status: 403,
      message: 'You are not an instructor of that class.',
      __isSvelteKitError: true,
    })

    await expect(postWith(classDetailsBody)).rejects.toEqual(
      expect.objectContaining({
        status: 403,
        message: 'You are not an instructor of that class.',
      }),
    )
  })
})

describe('/api/classSchedule', () => {
  const postWith = (body: unknown, locals: any = instructorLocals) =>
    classSchedulePOST({
      request: { json: async () => body },
      locals,
    } as any)

  it('refreshes statuses as the signed-in instructor', async () => {
    mockRefreshClassStatuses.mockResolvedValue(['ClassNotHeld'])

    const res: any = await postWith({
      action: 'refreshStatuses',
      classId: 'c-1',
    })

    expect(mockRefreshClassStatuses).toHaveBeenCalledWith(
      { uid: 'caller-uid' },
      'c-1',
    )
    expect(await bodyOf(res)).toEqual({ classStatuses: ['ClassNotHeld'] })
  })

  it('reschedules with the times as Dates, and nothing else from the client', async () => {
    mockRescheduleClass.mockResolvedValue({ meetingTimes: [] })

    await postWith({
      action: 'reschedule',
      classId: 'c-1',
      meetingTimes: ['2026-10-05T20:00:00.000Z'],
      // Ignored: the server works these out from the class as stored.
      classStatuses: ['EverythingComplete'],
      feedbackCompleted: [true],
    })

    expect(mockRescheduleClass).toHaveBeenCalledWith(
      { uid: 'caller-uid' },
      'c-1',
      [new Date('2026-10-05T20:00:00.000Z')],
    )
  })

  it('holds a session and returns the link', async () => {
    mockHoldClassSession.mockResolvedValue({
      meetingLink: 'https://zoom.us/j/1',
    })

    const res: any = await postWith({ action: 'holdSession', classId: 'c-1' })

    expect(mockHoldClassSession).toHaveBeenCalledWith(
      { uid: 'caller-uid' },
      'c-1',
    )
    expect(await bodyOf(res)).toEqual({ meetingLink: 'https://zoom.us/j/1' })
  })

  it('refuses an unknown action, and a reschedule with no sessions', async () => {
    await expect(
      postWith({ action: 'setStatuses', classId: 'c-1' }),
    ).rejects.toEqual(expect.objectContaining({ status: 400 }))
    await expect(
      postWith({ action: 'reschedule', classId: 'c-1', meetingTimes: [] }),
    ).rejects.toEqual(expect.objectContaining({ status: 400 }))
    expect(mockRescheduleClass).not.toHaveBeenCalled()
  })

  it('refuses a parent with a 403 and a signed-out caller with a 401', async () => {
    const body = { action: 'holdSession', classId: 'c-1' }
    await expect(
      postWith(body, {
        user: { uid: 's-1', role: 'student', emailVerified: true },
      }),
    ).rejects.toEqual(expect.objectContaining({ status: 403 }))
    await expect(postWith(body, {})).rejects.toEqual(
      expect.objectContaining({ status: 401 }),
    )
    expect(mockHoldClassSession).not.toHaveBeenCalled()
  })
})

describe('/api/subRequest', () => {
  const call = (handler: any, body: unknown, locals: any = instructorLocals) =>
    handler({ request: { json: async () => body }, locals } as any)
  const session = {
    classNumber: 2,
    // Sent by clients from before the date was read off the schedule, and
    // dropped: none of the handlers below may pass it on.
    dateOfClass: '2026-10-05T20:00:00.000Z',
    notes: 'Loops.',
  }

  beforeEach(() => {
    mockFileSubRequest.mockResolvedValue('c-1---2')
    mockEditSubRequest.mockResolvedValue('c-1---3')
    mockCancelSubRequest.mockResolvedValue(undefined)
  })

  it('POST files as the signed-in instructor, taking nobody else from the client', async () => {
    const res: any = await call(subRequestPOST, {
      classId: 'c-1',
      ...session,
      // Ignored: who the request names is read from the class.
      requestedByUid: 'someone-else',
      originalInstructorUid: 'someone-else',
    })

    expect(mockFileSubRequest).toHaveBeenCalledWith(
      { uid: 'caller-uid' },
      'c-1',
      {
        classNumber: 2,
        notes: 'Loops.',
      },
    )
    expect(await bodyOf(res)).toEqual({ subRequestId: 'c-1---2' })
  })

  it('PATCH edits by document id and returns where the request now is', async () => {
    const res: any = await call(subRequestPATCH, {
      subRequestId: 'c-1---2',
      ...session,
      classNumber: 3,
    })

    expect(mockEditSubRequest).toHaveBeenCalledWith(
      { uid: 'caller-uid' },
      'c-1---2',
      expect.objectContaining({ classNumber: 3 }),
    )
    expect(await bodyOf(res)).toEqual({ subRequestId: 'c-1---3' })
  })

  it('DELETE cancels by document id', async () => {
    await call(subRequestDELETE, { subRequestId: 'c-1---2' })
    expect(mockCancelSubRequest).toHaveBeenCalledWith(
      { uid: 'caller-uid' },
      'c-1---2',
    )
  })

  it('refuses a session number below 1', async () => {
    await expect(
      call(subRequestPOST, { classId: 'c-1', ...session, classNumber: 0 }),
    ).rejects.toEqual(expect.objectContaining({ status: 400 }))
    expect(mockFileSubRequest).not.toHaveBeenCalled()
  })

  it('refuses a parent with a 403 and a signed-out caller with a 401, on every method', async () => {
    const student = {
      user: { uid: 's-1', role: 'student', emailVerified: true },
    }
    for (const [handler, body] of [
      [subRequestPOST, { classId: 'c-1', ...session }],
      [subRequestPATCH, { subRequestId: 'c-1---2', ...session }],
      [subRequestDELETE, { subRequestId: 'c-1---2' }],
    ]) {
      await expect(call(handler, body, student)).rejects.toEqual(
        expect.objectContaining({ status: 403 }),
      )
      await expect(call(handler, body, {})).rejects.toEqual(
        expect.objectContaining({ status: 401 }),
      )
    }
    expect(mockFileSubRequest).not.toHaveBeenCalled()
    expect(mockEditSubRequest).not.toHaveBeenCalled()
    expect(mockCancelSubRequest).not.toHaveBeenCalled()
  })
})
