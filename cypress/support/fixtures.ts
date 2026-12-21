import {
  classesCollection,
  substituteRequestsCollection,
} from '../../src/lib/data/collections'
import { subRequestDocId } from '../../src/lib/data/docIds'
import semesterDates from '../../src/lib/data/semesterDates.json'

/**
 * The seeded accounts and documents the instructor specs are written against,
 * plus the few helpers that read or drive them.
 *
 * Shared rather than duplicated because two specs now cover overlapping parts
 * of the same data: instructor.cy.ts (a class and its co-instructors) and
 * substitute.cy.ts (the sub request lifecycle). Everything here matches
 * admin's `scripts/seedLib.ts`; when a fixture changes there it changes here,
 * in one place.
 */

/** The class the seed gives instructor@gbstem.org. */
export const SEEDED_CLASS_ID = 'class-python1'
export const SEEDED_MEETING_LINK = 'https://zoom.us/j/123456789'
export const SEEDED_STUDENTS = ['student-demo-uid-1', 'student1', 'student2']
/**
 * The primary demo student among `SEEDED_STUDENTS`: the registration id of
 * student@gbstem.org's first child, enrolled in `SEEDED_CLASS_ID` alone.
 */
export const SEEDED_STUDENT_UID = 'student-demo-uid-1'
export const SEEDED_STUDENT_NAME = 'Demo Student One'
export const SEEDED_STUDENT_EMAIL = 'student@gbstem.org'

/**
 * A second class the demo student is not in, findable on the classes page by
 * its instructor's name - no generated class shares it.
 */
export const SCRATCH_CLASS_ID = 'class-scratch'
export const SCRATCH_INSTRUCTOR_NAME = 'Bob Jones'
export const SCRATCH_STUDENTS = ['student3']
export const SCRATCH_CLASS_CAP = 12

/** The class's own instructor. */
export const OWNER_UID = 'instructor-demo-uid'
export const OWNER_EMAIL = 'instructor@gbstem.org'
/** Accepted, teaching no class of their own: the co-instructor fixture. */
export const COHOST_UID = 'instructor-cohost-uid'
export const COHOST_EMAIL = 'cohost@gbstem.org'
/** Accepted as a substitute rather than to teach - a different dashboard. */
export const SUBSTITUTE_UID = 'instructor-substitute-uid'
export const SUBSTITUTE_EMAIL = 'substitute@gbstem.org'

/** Reads the seeded class document straight out of Firestore. */
export function readClassDoc(): Cypress.Chainable<any> {
  return cy
    .getFirebaseAuthToken()
    .then((authToken: string) =>
      cy.getFirestoreDoc(authToken, classesCollection, SEEDED_CLASS_ID),
    )
}

/** Asserts whether a document exists, straight through the Admin SDK. */
export function expectDocExists(
  docPath: string,
  exists: boolean,
  label: string,
) {
  cy.task('checkFirestoreDocExists', docPath).then((found) => {
    expect(found, label).to.equal(exists)
  })
}

/**
 * Moves the clock past instructor orientation, which is what makes
 * `ClassSchedule` - and so the "Request Sub" buttons - render at all. Has to
 * happen before the visit, or the page has already decided not to render it.
 */
export function afterOrientation(dayOffset = 1): Date {
  const frozenNow = new Date(
    new Date(semesterDates.instructorOrientation).getTime() +
      dayOffset * 24 * 60 * 60 * 1000,
  )
  cy.clock(frozenNow.getTime(), ['Date'])
  return frozenNow
}

/**
 * Files a sub request from the signed-in instructor's dashboard and yields its
 * class number, which is what names the document
 * (`${classId}---${classNumber}`).
 *
 * `sessionIndex` picks which scheduled session to ask for cover for; a second
 * request has to name a different one, since two requests for the same session
 * are the same document.
 */
export function fileSubRequest(
  notes: string,
  sessionIndex = 0,
): Cypress.Chainable<number> {
  // `cy.contains` yields one element, so it cannot be indexed into - the
  // second session's button has to be selected from the whole set.
  cy.get('button:contains("Request Sub")').eq(sessionIndex).click()
  cy.get('[role="dialog"]').should('contain', 'Submit A Sub Request')
  cy.get('[role="dialog"]').find('input[type="text"]').clear()
  cy.get('[role="dialog"]').find('input[type="text"]').type(notes)
  return cy
    .get('[role="dialog"]')
    .find('input[type="number"]')
    .invoke('val')
    .then((raw) => {
      const classNumber = Number(raw)
      // Tests in a spec share the emulator and ask cover for the same
      // sessions, and filing over a request that already exists is refused -
      // a substitute may be on it (Test Case 15l). So an earlier test's
      // request for this session is cleared first.
      cy.task(
        'deleteFirestoreDoc',
        `${substituteRequestsCollection}/${subRequestDocId(SEEDED_CLASS_ID, classNumber)}`,
      )
      cy.contains('button', 'Confirm Request').click({ force: true })
      cy.waitForNotification('Sub request sent!')
      // `sendSubRequest` calls location.reload() 1000ms later, and "Your Sub
      // Requests" only lists the new request once that reload has refetched.
      // The wait is pinned to that literal timer, not guesswork.
      // eslint-disable-next-line cypress/no-unnecessary-waiting
      cy.wait(2000)
      cy.contains('h2', 'Your Sub Requests', { timeout: 10000 }).should(
        'be.visible',
      )
      return cy.wrap(classNumber)
    })
}

/** One row of the "Your Sub Requests" card, by the session it covers. */
export function subRequestRow(classNumber: number) {
  return cy
    .contains('h2', 'Your Sub Requests')
    .parent()
    .contains('div', `class #${classNumber}`, { timeout: 10000 })
}

/** A Firestore timestamp as the Admin SDK task hands it back, in epoch ms. */
export function adminTimestampMs(value: {
  _seconds?: number
  _nanoseconds?: number
  seconds?: number
  nanoseconds?: number
}): number {
  const seconds = value._seconds ?? value.seconds ?? NaN
  const nanoseconds = value._nanoseconds ?? value.nanoseconds ?? 0
  return seconds * 1000 + Math.floor(nanoseconds / 1e6)
}

/**
 * Asserts a stored sub request's `dateOfClass` is the scheduled time of the
 * session it names - `meetingTimes[classNumber - 1]` on the seeded class. A
 * request that drifts from its session tells the substitute the wrong time,
 * and nothing on screen would show it: the cards print whatever is stored.
 */
export function expectRequestOnItsSession(subRequest: any) {
  cy.task('readFirestoreDoc', `${classesCollection}/${SEEDED_CLASS_ID}`).then(
    (klass: any) => {
      const session = klass.meetingTimes[subRequest.classNumber - 1]
      expect(session, `session ${subRequest.classNumber} exists`).to.not.equal(
        undefined,
      )
      expect(
        adminTimestampMs(subRequest.dateOfClass),
        `dateOfClass is session ${subRequest.classNumber}'s time`,
      ).to.equal(adminTimestampMs(session))
    },
  )
}

/**
 * A `datetime-local` value for a session that can be asked cover for, a
 * different one for each `offset`.
 *
 * Never write these as literal dates. The page decides on "Request Sub" by the
 * frozen browser clock, but /api/substitute lists only sessions after the
 * server's real one, so a session has to be ahead of both. Literal dates were
 * until they passed, and then the request was missing from the signup list.
 * Thirty days out also clears the seeded meeting times, which are within a
 * week or so of the seed run.
 */
function futureSessionTime(offset: number): string {
  const orientation = new Date(semesterDates.instructorOrientation).getTime()
  const date = new Date(Math.max(Date.now(), orientation))
  date.setDate(date.getDate() + 30 + offset)
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T11:00`
}

/**
 * Makes sure the schedule offers at least `count` sessions that can still be
 * asked cover for, adding them if it does not.
 *
 * "Request Sub" only renders for a session that is still in the future and
 * untaught, and specs teach some of them - by substitute.cy.ts's 15g the seeded class has
 * one session in the past and one already covered and complete, leaving
 * nothing to ask about, and instructor.cy.ts's 13a rebuilds it from the
 * semester's dates, all of which are past once the semester ends. Rather than have each test depend on what the ones
 * before it did to the schedule, they say how many they need.
 */
// Sessions the running spec has added so far. Each gets its own date: numbering them
// by how many "Request Sub" buttons show could pick a date an earlier test
// already added, and a duplicate time changes nothing - no "notify the
// parents" dialog, so addSessionToSchedule waits for one that never comes.
let sessionsAdded = 0

export function ensureRequestableSessions(count: number) {
  // The dashboard renders before the class does, and counting buttons on a
  // page that has not drawn its schedule yet always reads zero - which then
  // adds sessions nobody needed, or tries to before the form is there to add
  // them with. "Add Class to Schedule" appears with the schedule itself.
  cy.contains('button', 'Add Class to Schedule', { timeout: 15000 }).should(
    'be.visible',
  )
  cy.get('body').then(($body) => {
    const available = $body.find('button:contains("Request Sub")').length
    for (let i = available; i < count; i += 1) {
      sessionsAdded += 1
      addSessionToSchedule(futureSessionTime(sessionsAdded))
    }
  })
}

/**
 * Adds a session to the signed-in instructor's class schedule, and closes the
 * "tell the parents" dialog that every schedule change raises.
 */
function addSessionToSchedule(dateTime: string) {
  cy.contains('button', 'Add Class to Schedule').click()
  cy.get('[role="dialog"]').within(() => {
    cy.fillInput('input[type="datetime-local"]', dateTime)
    cy.contains('button', 'Add Class').click({ force: true })
  })
  cy.waitForNotification('Meeting times updated!')
  cy.get('[role="dialog"]').should('contain', "notify your student's parents")
  cy.contains('button', 'Close').click()
  // Closing that dialog reloads the page; the new session is only on the
  // schedule to ask cover for once it has.
  cy.contains('button', 'Request Sub', { timeout: 10000 }).should('be.visible')
}
