import { beforeEach, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'

// Route handlers intentionally log via console.error/warn before re-throwing
// or falling back (e.g. "[API ... Error]:", SendGrid failures, auth
// backfill warnings) - that's how a real user would see it in prod logs,
// but it's noise in test output: it makes `yarn test` look like something
// is broken to someone new to the codebase even when every test passes.
// Vitest's own pass/fail reporting is the actual signal, so mute both
// globally rather than chasing every message prefix. "Email sent" logs are
// muted for the same reason.
//
// beforeEach, not beforeAll: `restoreMocks` in vite.config.js puts every spy
// back before each test, so these are re-applied each time. A test can still
// `vi.spyOn(console, 'error')` itself to assert on what was logged.
const originalConsoleLog = console.log
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation((message, ...args) => {
    if (typeof message === 'string' && message.includes('Email sent')) {
      return
    }
    originalConsoleLog(message, ...args)
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

// Global mock for SvelteKit's public env (src/env.ts)
vi.mock('$app/env/public', () => ({
  PUBLIC_FIREBASE_API_KEY: 'apiKey',
  PUBLIC_FIREBASE_AUTH_DOMAIN: 'authDomain',
  PUBLIC_FIREBASE_PROJECT_ID: 'projectId',
  PUBLIC_FIREBASE_MESSAGE_SENDER_ID: 'senderId',
  PUBLIC_FIREBASE_APP_ID: 'appId',
  PUBLIC_FIREBASE_MEASUREMENT_ID: 'measurementId',
}))

// Global mock for SvelteKit's private env (src/env.ts)
vi.mock('$app/env/private', () => ({
  // A mutable object, not a frozen literal: /api/meetingLink reads its
  // Entra credentials from here and its tests rewrite them to exercise the
  // MS_* / VITE_* fallback.
  FIREBASE_PROJECT_ID: 'projectIdPrivate',
  FIREBASE_CLIENT_EMAIL: 'clientEmail',
  FIREBASE_PRIVATE_KEY: 'privateKey',
  SENDGRID_API_TOKEN: 'sgToken',
  FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST,
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST,
  MS_CLIENT_ID: 'msClientId',
  MS_CLIENT_SECRET: 'msClientSecret',
  MS_TENANT_ID: 'msTenantId',
  MS_CALENDAR_USER: 'classes@gbstem.test',
  // Vitest throws when code reads a name a mock doesn't define, so every
  // private env name src/ imports is listed, even if only as undefined.
  VITE_CLIENT_ID: undefined,
  VITE_CLIENT_SECRET: undefined,
  VITE_TENTANT_ID: undefined,
  E2E_INSTRUCTOR_APPS_DUE: undefined,
  E2E_REGISTRATIONS_DUE: undefined,
  E2E_INTERVIEWS_END: undefined,
}))

// Global mock for SvelteKit Environment Module
vi.mock('$app/env', () => ({
  building: false,
  browser: false,
  dev: true,
  version: '1.0.0',
}))

// SvelteKit's `$app/*` modules only work inside a running SvelteKit app, so
// every test gets these minimal stand-ins. A test that cares about one of
// these (e.g. asserting `goto` was called) mocks the module again itself,
// which replaces the version here for that file.
vi.mock('$app/state', () => ({
  page: {
    url: new URL('http://localhost/'),
    params: {},
    route: { id: null },
    status: 200,
    error: null,
    data: {},
    form: undefined,
  },
  navigating: { from: null, to: null, type: null },
  updated: { current: false, check: async () => false },
}))

vi.mock('$app/navigation', () => ({
  goto: async () => {},
  invalidate: async () => {},
  invalidateAll: async () => {},
  beforeNavigate: () => {},
  afterNavigate: () => {},
  preloadData: async () => {},
  preloadCode: async () => {},
  pushState: () => {},
  replaceState: () => {},
}))

vi.mock('$app/forms', () => ({
  enhance: () => ({ destroy: () => {} }),
  applyAction: async () => {},
  deserialize: (value: string) => JSON.parse(value),
}))

// Global mock for @sendgrid/mail
vi.mock('@sendgrid/mail', () => ({
  default: {
    setApiKey: vi.fn(),
    send: vi.fn(() => Promise.resolve()),
  },
}))

// Global mock for firebase/app
vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(),
  getApps: vi.fn(() => []),
  getApp: vi.fn(),
}))

// Global mock for firebase/auth
vi.mock('firebase/auth', () => ({
  initializeAuth: vi.fn(() => ({ currentUser: null })),
  onAuthStateChanged: vi.fn(() => vi.fn()), // returns its unsubscribe
}))

// Global mock for firebase/firestore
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
    getDoc: vi.fn(),
    getDocs: vi.fn(),
    collection: vi.fn(),
    setDoc: vi.fn(),
    updateDoc: vi.fn(),
    arrayUnion: vi.fn((...val: any[]) => val),
    serverTimestamp: vi.fn(() => ({ seconds: 0, nanoseconds: 0 })),
    Timestamp: MockTimestamp,
  }
})

// Global mock for firebase-admin/app
vi.mock('firebase-admin/app', () => ({
  getApps: vi.fn(() => []),
  initializeApp: vi.fn(),
  cert: vi.fn(),
}))

// Global mock for firebase-admin/auth
vi.mock('firebase-admin/auth', () => ({
  getAuth: vi.fn(() => ({
    verifyIdToken: vi.fn(),
    createSessionCookie: vi.fn(),
    verifySessionCookie: vi.fn(),
    getUser: vi.fn(),
    setCustomUserClaims: vi.fn(),
  })),
}))

// Global mock for firebase-admin/firestore
vi.mock('firebase-admin/firestore', () => ({
  // src/lib/server/firebase.ts wraps these classes' methods at import time.
  DocumentReference: class {},
  Query: class {},
  CollectionReference: class {},
  getFirestore: vi.fn(() => ({
    collection: vi.fn(),
  })),
  FieldValue: {
    arrayUnion: vi.fn((...val: any[]) => val),
  },
}))

// Global mock for @sveltejs/kit
// `error`/`redirect` THROW rather than return, matching the real package -
// code must write `throw error(...)`/`throw redirect(...)` exactly as it
// would against the real @sveltejs/kit, since relying on these to return a
// value instead of throwing masks real behavior (see hooks.server.ts, which
// had a bug where a non-thrown redirect() was silently swallowed by a
// surrounding try/catch under the old, non-throwing version of this mock).
vi.mock('@sveltejs/kit', () => {
  class HttpError extends Error {
    status: number
    body: any
    constructor(status: number, message: any) {
      super(typeof message === 'string' ? message : message?.message || 'Error')
      this.status = status
      this.body = typeof message === 'string' ? { message } : message
    }
  }
  class Redirect {
    status: number
    location: string
    constructor(status: number, location: string) {
      this.status = status
      this.location = location
    }
  }
  return {
    error: (status: number, message: any): never => {
      throw new HttpError(status, message)
    },
    isHttpError: (err: any): boolean => err instanceof HttpError,
    redirect: (status: number, location: string): never => {
      throw new Redirect(status, location)
    },
    isRedirect: (err: any): boolean => err instanceof Redirect,
    fail: (status: number, data: any) => ({
      status,
      data,
      __isSvelteKitFail: true,
    }),
  }
})

if (typeof Element !== 'undefined' && !Element.prototype.animate) {
  Element.prototype.animate = function () {
    return {
      finished: Promise.resolve(),
      cancel: () => {},
      onfinish: null,
    } as any
  }
}
