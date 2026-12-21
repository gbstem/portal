import { coursesJson } from '../../src/lib/data'
import {
  applicationsCollection,
  classesCollection,
  currentSemester,
  instructorFeedbackCollection,
  interviewCollection,
  interviewAvailabilityCollection,
  substituteRequestsCollection,
} from '../../src/lib/data/collections'
import semesterDates from '../../src/lib/data/semesterDates.json'
import {
  COHOST_EMAIL,
  COHOST_UID,
  OWNER_EMAIL,
  OWNER_UID,
  SCRATCH_CLASS_ID,
  SEEDED_CLASS_ID,
  SEEDED_MEETING_LINK,
  SEEDED_STUDENTS,
  SEEDED_STUDENT_EMAIL,
  SEEDED_STUDENT_NAME,
  adminTimestampMs,
  ensureRequestableSessions,
  expectDocExists,
  fileSubRequest,
  readClassDoc,
  subRequestRow,
} from '../support/fixtures'
import { generateDateHash, prepareDocForCompare } from '../support/utils'
import { subRequestDocId } from '../../src/lib/data/docIds'
import { parseCellKey } from '../../src/lib/shared/availabilityGrid'

/** Every field the instructor application form renders. */
interface ApplicationInput {
  phoneNumber: string
  dateOfBirth: string
  gender: string
  race: string[]
  school: string
  graduationYear: number
  courses: string[]
  preferences: string
  timeSlots: string
  notAvailable: string
  programInPerson: boolean
  reason: string
  taughtBefore: boolean
  academicBackground: string
  teachingScenario: string
  why: string
  entireProgram: boolean
  timeCommitment: boolean
  submitting: boolean
}

// `bind:group` stores checkbox selections in tick order, which isn't meaningful.
const APPLICATION_ARRAY_FIELDS = ['personal.race', 'program.courses']

function signUpInstructor(): string {
  const email = `${generateDateHash('inst')}@gbstem.org`
  cy.loadSignupPage()
  cy.get('select[name="role"]', { timeout: 10000 }).select(
    'High school/college student applying to be an instructor',
  )
  cy.fillInput('input[name="firstName"]', 'Instructor')
  cy.fillInput('input[name="lastName"]', 'Test')
  cy.fillInput('input[name="email"]', email)
  cy.fillInput('input[name="password"]', 'penguin')
  cy.fillInput('input[name="confirmPassword"]', 'penguin')
  cy.get('button[type="submit"]').click()

  // Handle email verification (emulated email side-channel)
  cy.get('[role="dialog"]', { timeout: 10000 })
    .contains('button', 'Close')
    .click()
  cy.get('[role="dialog"]').should('not.exist')
  cy.getLatestOobLink(email, 'VERIFY_EMAIL').then((link) => {
    cy.request(link)
  })
  return email
}

/**
 * Sets every field the form renders, clearing whatever was there first so the
 * same helper drives both the initial fill and the modify-everything pass.
 */
function fillApplicationForm(input: ApplicationInput) {
  cy.fillInput('input[name="personal.phoneNumber"]', input.phoneNumber)
  cy.fillInput('input[name="personal.dateOfBirth"]', input.dateOfBirth)
  cy.get('select[name="personal.gender"]').select(input.gender)

  // Race and courses are checkbox groups: clear the current selection before
  // applying the new one, or the modify pass would add to it rather than
  // replace it and would still pass while writing the wrong value.
  const setCheckboxGroup = (idPrefix: string, values: string[]) => {
    cy.get('body').then(($body) => {
      if ($body.find(`input[id^="${idPrefix}"]:checked`).length > 0) {
        cy.get(`input[id^="${idPrefix}"]:checked`).each(($el) => {
          cy.wrap($el).uncheck({ force: true })
        })
      }
    })
    values.forEach((value) => {
      cy.get(`[id="${idPrefix}${value}"]`).check({ force: true })
    })
  }
  setCheckboxGroup('app-race-', input.race)

  cy.fillInput('input[name="academic.school"]', input.school)
  cy.fillInput(
    'input[name="academic.graduationYear"]',
    String(input.graduationYear),
  )

  setCheckboxGroup('app-course-', input.courses)

  cy.fillInput('input[name="program.preferences"]', input.preferences)
  cy.fillInput('input[name="program.timeSlots"]', input.timeSlots)
  cy.fillInput('textarea[name="program.notAvailable"]', input.notAvailable)

  const setCheckbox = (selector: string, checked: boolean) => {
    if (checked) {
      cy.get(selector).check({ force: true })
    } else {
      cy.get(selector).uncheck({ force: true })
    }
  }
  setCheckbox('input[name="program.inPerson"]', input.programInPerson)
  cy.get('select[name="program.reason"]').select(input.reason)

  setCheckbox('input[name="essay.taughtBefore"]', input.taughtBefore)
  cy.fillInput(
    'textarea[name="essay.academicBackground"]',
    input.academicBackground,
  )
  // `teachingScenario` and `why` are the new-applicant questions - the form only
  // renders them while `taughtBefore` is false. With it checked they keep
  // whatever `$form` already held, and `ownedFields` writes that back unchanged.
  if (!input.taughtBefore) {
    cy.fillInput(
      'textarea[name="essay.teachingScenario"]',
      input.teachingScenario,
    )
    cy.fillInput('textarea[name="essay.why"]', input.why)
  }

  setCheckbox('input[name="agreements.entireProgram"]', input.entireProgram)
  setCheckbox('input[name="agreements.timeCommitment"]', input.timeCommitment)
  setCheckbox('input[name="agreements.submitting"]', input.submitting)
}

/**
 * The complete document the form is expected to have written. Every save after
 * the bootstrap write is a `{ merge: true }` write, so a field the form fails
 * to send keeps its previous value rather than resetting - which is exactly
 * what a per-field assertion list would miss.
 */
function expectedApplicationDoc(
  input: ApplicationInput,
  context: { email: string; uid: string; submitted: boolean },
) {
  return {
    semester: currentSemester,
    personal: {
      // Owned by the account, not by this form: `toApplyFormValues` omits these
      // so the profile values survive every merge.
      email: context.email,
      firstName: 'Instructor',
      lastName: 'Test',
      phoneNumber: input.phoneNumber,
      dateOfBirth: input.dateOfBirth,
      gender: input.gender,
      race: input.race,
    },
    academic: {
      school: input.school,
      graduationYear: input.graduationYear,
    },
    program: {
      courses: input.courses,
      preferences: input.preferences,
      timeSlots: input.timeSlots,
      notAvailable: input.notAvailable,
      inPerson: input.programInPerson,
      reason: input.reason,
    },
    essay: {
      taughtBefore: input.taughtBefore,
      academicBackground: input.academicBackground,
      teachingScenario: input.teachingScenario,
      why: input.why,
    },
    agreements: {
      entireProgram: input.entireProgram,
      timeCommitment: input.timeCommitment,
      submitting: input.submitting,
    },
    meta: {
      uid: context.uid,
      submitted: context.submitted,
      // Admin's to write: `ownedFields` deliberately never sends `meta`, so
      // these have to still be the values the bootstrap write laid down. If
      // either flips here, the form has started reverting admin's decisions.
      interview: false,
      decided: false,
    },
  }
}

/**
 * Reads the application straight out of the emulator and compares the whole
 * document, so that a form re-render can't stand in for a real write.
 */
function assertApplicationDoc(
  email: string,
  input: ApplicationInput,
  options: { submitted: boolean },
) {
  cy.getFirebaseAuthToken().then((authToken: string) => {
    cy.getFirestoreUserId(authToken, email).then((uid: string) => {
      cy.getFirestoreDoc(authToken, applicationsCollection, uid).then(
        (data: any) => {
          expect(data, 'application document').to.not.equal(null)
          expect(
            prepareDocForCompare(data, {
              sortArraysAt: APPLICATION_ARRAY_FIELDS,
            }),
          ).to.deep.equal(
            prepareDocForCompare(
              expectedApplicationDoc(input, {
                email,
                uid,
                submitted: options.submitted,
              }),
              { sortArraysAt: APPLICATION_ARRAY_FIELDS },
            ),
          )
        },
      )
    })
  })
}

function saveApplicationDraft() {
  // Waits on the request, not just the toast: back-to-back saves show the
  // same toast, so the previous one can still be up when this one is sent.
  cy.intercept('POST', '/apply?/saveApplication').as('saveApplication')
  cy.contains('button', 'Save draft').click()
  cy.wait('@saveApplication')
  cy.waitForNotification('Your progress was saved.')
}

/**
 * Every field the class details form renders inline on the dashboard.
 *
 * `meetingLink` is deliberately absent: the inline variant offers a
 * "create link" button rather than an input for it, so this form can't set it
 * directly. That makes it a useful control - it must survive every save
 * untouched.
 */
interface ClassDetailsInput {
  course: string
  gradeRecommendation: string
  classDay1: string
  classTime1: string
  classDay2: string
  classTime2: string
  classCap: number
  /**
   * Co-instructors to add, by email. Each is typed into the add box and
   * resolved through /api/lookupCoInstructor, so only addresses belonging to
   * an accepted instructor end up on the saved document - which is the whole
   * point of the field and what `expectedCoInstructorUids` encodes.
   */
  coInstructorEmails: string[]
  online: boolean
}

/**
 * The seeded instructors that /api/lookupCoInstructor will actually resolve,
 * and the uid each one resolves to. Anything not in here is expected to be
 * refused: `instructor-rejected@gbstem.org` and `instructor-interview@`
 * have instructor accounts but no accepted decision, and unseeded addresses
 * have no account at all.
 */
const ACCEPTED_CO_INSTRUCTOR_UIDS: Record<string, string> = {
  'cohost@gbstem.org': 'instructor-cohost-uid',
}

function expectedCoInstructorUids(emails: string[]): string[] {
  return emails
    .map((email) => ACCEPTED_CO_INSTRUCTOR_UIDS[email])
    .filter(Boolean)
}

/**
 * `meetingTimes` and `completedClassDates` hold Firestore timestamps, which
 * `getFirestoreDoc`'s converter returns as raw wrappers; `feedbackCompleted`
 * and `classStatuses` are regenerated per meeting date, so their length tracks
 * the semester's date range rather than anything this form sets. All four are
 * asserted separately by `assertGeneratedSchedule`.
 */
/** A stored session time, as `getFirestoreDoc` returns it, in epoch ms. */
/**
 * The class Test Case 13g creates, under the demo instructor's own uid, with
 * the co-instructor on it. The seed runs once per spec, so it outlives 13g.
 */
const CREATED_CLASS_ID = 'instructor-demo-uid-1'

const sessionTime = (value: { timestampValue: string }) =>
  new Date(value.timestampValue).getTime()

const CLASS_COMPUTED_FIELDS = [
  'meetingTimes',
  'completedClassDates',
  'feedbackCompleted',
  'classStatuses',
]

/**
 * Brings the co-instructor list to exactly `emails`.
 *
 * Reconciles rather than just adding, because the form is also used to *edit*
 * a class that already has co-instructors (Test Case 13b) - there is no
 * "clear the field" any more, only per-row Remove buttons. Each add
 * round-trips through /api/lookupCoInstructor, so this waits for the row to
 * settle rather than racing the next field.
 */
function setCoInstructors(emails: string[]) {
  cy.get('body').then(($body) => {
    const existing: string[] = $body
      .find('[data-co-instructor]')
      .toArray()
      .map((el: HTMLElement) => el.getAttribute('data-co-instructor') as string)

    existing
      .filter((email) => !emails.includes(email))
      .forEach((email) => {
        cy.get(`[data-co-instructor="${email}"]`)
          .contains('button', 'Remove')
          .click()
        cy.get(`[data-co-instructor="${email}"]`).should('not.exist')
      })

    emails
      .filter((email) => !existing.includes(email))
      .forEach((email) => {
        cy.fillInput('input[name="coInstructorEmail"]', email)
        cy.get('input[name="coInstructorEmail"]')
          .parent()
          .contains('button', 'Add')
          .click()
        cy.get(`[data-co-instructor="${email}"]`).should('exist')
      })
  })
}

/**
 * Fills the inline class details form. `classDay2`/`classTime2` only render for
 * a maths course taught online, so the caller has to pick one to reach them.
 */
function fillClassDetailsForm(input: ClassDetailsInput) {
  cy.get('select[name="course"]').select(input.course)
  cy.fillInput('input[name="gradeRecommendation"]', input.gradeRecommendation)
  cy.get('select[name="classDay1"]').select(input.classDay1)
  cy.fillInput('input[name="classTime1"]', input.classTime1)

  const showsSecondDay =
    input.course.toLowerCase().includes('math') && input.online
  if (showsSecondDay) {
    cy.get('select[name="classDay2"]').select(input.classDay2)
    cy.fillInput('input[name="classTime2"]', input.classTime2)
  }

  cy.fillInput('input[name="classCap"]', String(input.classCap))
  setCoInstructors(input.coInstructorEmails)

  const setCheckbox = (name: string, checked: boolean) => {
    const selector = `input[name="${name}"]`
    if (checked) {
      cy.get(selector).check({ force: true })
    } else {
      cy.get(selector).uncheck({ force: true })
    }
  }
  setCheckbox('online', input.online)
  // Not part of `ClassDetailsInput`: `confirmation` gates the save rather than
  // being stored, so every filled form has to tick it. Test Case 13e covers
  // leaving it alone.
  setCheckbox('confirmation', true)
}

/**
 * The complete class document the form is expected to have written. Note how
 * much of it the form never renders: `saveClassDetails` is a `{ merge: true }`
 * write of `{ ...values, ...formVal.data }`, so every one of these has to
 * survive, and a regression that drops one shows up here rather than silently
 * in production.
 */
function expectedClassDoc(
  input: ClassDetailsInput,
  context: { meetingLink: string; students?: string[] },
) {
  return {
    semester: currentSemester,
    course: input.course,
    gradeRecommendation: input.gradeRecommendation,
    classDay1: input.classDay1,
    classTime1: input.classTime1,
    classDay2: input.classDay2,
    classTime2: input.classTime2,
    classCap: input.classCap,
    online: input.online,
    meetingLink: context.meetingLink,
    // Written from the signed-in profile on every save, never from the form.
    // The owner is recorded as a uid only - no address is stored.
    instructorFirstName: 'Demo',
    instructorLastName: 'Instructor',
    instructorUid: 'instructor-demo-uid',
    otherInstructorUids: expectedCoInstructorUids(input.coInstructorEmails),
    // Owned by registration/admin - the form must not touch the roster.
    students: context.students ?? SEEDED_STUDENTS,
  }
}

function assertClassDoc(
  input: ClassDetailsInput,
  context: { meetingLink: string; students?: string[]; classId?: string },
) {
  cy.getFirebaseAuthToken().then((authToken: string) => {
    cy.getFirestoreDoc(
      authToken,
      classesCollection,
      context.classId ?? SEEDED_CLASS_ID,
    ).then((data: any) => {
      expect(data, 'class document').to.not.equal(null)
      expect(
        prepareDocForCompare(data, { omit: CLASS_COMPUTED_FIELDS }),
      ).to.deep.equal(
        prepareDocForCompare(expectedClassDoc(input, context), {
          omit: CLASS_COMPUTED_FIELDS,
        }),
      )
    })
  })
}

/**
 * The three per-meeting arrays have to stay the same length as each other and
 * as `meetingTimes`, or the feedback form's `classNumber - 1` indexing walks
 * off the end of one of them.
 */
function assertGeneratedSchedule(options: {
  regenerated: boolean
  classId?: string
}) {
  cy.getFirebaseAuthToken().then((authToken: string) => {
    cy.getFirestoreDoc(
      authToken,
      classesCollection,
      options.classId ?? SEEDED_CLASS_ID,
    ).then((data: any) => {
      const count = data.meetingTimes.length
      expect(count, 'meeting times').to.be.greaterThan(0)
      expect(data.feedbackCompleted).to.have.length(count)
      expect(data.classStatuses).to.have.length(count)
      if (options.regenerated) {
        expect(data.feedbackCompleted).to.deep.equal(
          new Array(count).fill(false),
        )
        expect(data.classStatuses).to.deep.equal(
          new Array(count).fill('ClassInFuture'),
        )
      }
    })
  })
}

function saveClassDetails() {
  cy.get('button[type="submit"]').click()
  cy.waitForNotification('Class details saved!')
}

/**
 * Puts the seeded class into exactly the state a completed "add a
 * co-instructor" save leaves behind: the uid on the class document, which is
 * both what authorizes their writes and what lists the class on their
 * dashboard. It is made the only class naming them, removing the one Test
 * Case 13g left behind, so what their dashboard shows is this class alone.
 *
 * Written straight through the Admin SDK rather than by driving the owner's
 * form, because that flow is already what Test Cases 13h-13j cover - these
 * tests are about what the co-instructor can then *do*, and paying for a
 * second sign-in and form round-trip in each of them would only add ways for
 * them to fail for reasons that have nothing to do with what they assert.
 */
function grantCoInstructorAccess() {
  cy.task('deleteFirestoreDoc', `${classesCollection}/${CREATED_CLASS_ID}`)
  cy.task('mergeFirestoreDoc', {
    docPath: `${classesCollection}/${SEEDED_CLASS_ID}`,
    data: { otherInstructorUids: [COHOST_UID] },
  })
}

/**
 * Signs the co-instructor in on a dashboard that renders `ClassSchedule`.
 *
 * That card is gated on the instructor orientation date having passed, so
 * every test that touches the schedule, the feedback form, the roster or a sub
 * request has to move the clock first - and has to do it before the visit, or
 * the page has already decided not to render it.
 */
function signInAsCoInstructorAfterOrientation() {
  const frozenNow = new Date(
    new Date(semesterDates.instructorOrientation).getTime() +
      2 * 24 * 60 * 60 * 1000,
  )
  cy.clock(frozenNow.getTime(), ['Date'])
  cy.signedInSession('instructor', { email: COHOST_EMAIL })
}

/**
 * Opens the class's student list, checks the seeded roster is in it, and
 * closes it again.
 *
 * Doubles as the wait for `getStudentList` to have resolved, which anything
 * touching the roster needs: "Send Reminder" loops over that same array and,
 * while it is still empty, sends nothing at all - no request, and so no toast
 * either, which on screen is indistinguishable from a click that never landed.
 */
function assertRosterVisible() {
  cy.contains('button', 'View Student List').click()
  cy.get('[role="dialog"]').within(() => {
    cy.contains(SEEDED_STUDENT_NAME).should('be.visible')
    cy.contains(SEEDED_STUDENT_EMAIL).should('be.visible')
    cy.contains('button', 'Close').click()
  })
  cy.get('[role="dialog"]').should('not.exist')
}

describe('Section C & E: Instructor Applications & Community Service', () => {
  it('Test Case 8: Instructor Application Submission', () => {
    const input: ApplicationInput = {
      phoneNumber: '5559876543',
      dateOfBirth: '2005-10-10',
      gender: 'Female',
      race: ['White'],
      school: 'Harvard University',
      graduationYear: 2028,
      courses: [coursesJson[0].name, coursesJson[1].name],
      preferences: 'Prefer CS courses',
      timeSlots: 'Weekends',
      notAvailable: 'None',
      programInPerson: true,
      reason: 'School',
      taughtBefore: false,
      academicBackground: 'Some programming experience',
      teachingScenario: 'Try interactive games',
      why: 'Want to teach kids',
      entireProgram: true,
      timeCommitment: true,
      submitting: true,
    }

    const email = signUpInstructor()

    cy.visit('/apply')
    cy.get('h1').should('contain', 'Apply')
    cy.get('input[name="personal.phoneNumber"]')
      .should('be.visible')
      .and('not.be.disabled')

    fillApplicationForm(input)

    cy.contains('button', 'Submit').click()

    // Assert successful submission toast
    cy.waitForNotification('Your application has been submitted!')
    cy.verifyEmailSent(email, 'Next steps for your gbSTEM application')

    assertApplicationDoc(email, input, { submitted: true })

    // Reload the page
    cy.visit('/apply')

    // Verify submitted status is displayed
    cy.get('body').should('contain', 'Application submitted and in review!')

    // Verify read-only form has the submitted values
    cy.get('input[name="personal.phoneNumber"]')
      .should('be.disabled')
      .should('have.value', input.phoneNumber)
    cy.get('input[name="personal.dateOfBirth"]')
      .should('be.disabled')
      .should('have.value', input.dateOfBirth)
    cy.get('input[name="academic.school"]')
      .should('be.disabled')
      .should('have.value', input.school)
    cy.get('input[name="academic.graduationYear"]')
      .should('be.disabled')
      .should('have.value', String(input.graduationYear))
    cy.get('input[name="program.preferences"]')
      .should('be.disabled')
      .should('have.value', input.preferences)
    cy.get('input[name="program.timeSlots"]')
      .should('be.disabled')
      .should('have.value', input.timeSlots)
    cy.get('textarea[name="essay.academicBackground"]')
      .should('be.disabled')
      .should('have.value', input.academicBackground)
  })

  it('Test Case 8a: Draft Application - Every Field Reaches Firestore', () => {
    const input: ApplicationInput = {
      phoneNumber: '5550001111',
      dateOfBirth: '2004-02-29',
      gender: 'Non-binary',
      race: ['Korean', 'Middle Eastern'],
      school: 'Draft College',
      graduationYear: 2029,
      courses: [coursesJson[2].name],
      preferences: 'Prefer math courses',
      timeSlots: 'Weekday evenings',
      notAvailable: 'Away in October',
      programInPerson: true,
      reason: 'Friend/family',
      taughtBefore: false,
      academicBackground: 'Two years of tutoring',
      teachingScenario: 'Break the problem down',
      why: 'Enjoy explaining things',
      entireProgram: true,
      timeCommitment: false,
      submitting: false,
    }

    const email = signUpInstructor()

    cy.visit('/apply')
    cy.get('h1').should('contain', 'Apply')
    cy.get('input[name="personal.phoneNumber"]', { timeout: 10000 })
      .should('be.visible')
      .and('not.be.disabled')

    fillApplicationForm(input)
    saveApplicationDraft()

    // The draft save goes through `handleSave`/`$form`, a different path from
    // the submit handler's validated `formVal.data` - so it needs its own check.
    assertApplicationDoc(email, input, { submitted: false })
  })

  it('Test Case 8b: Draft Application - Every Field Can Be Modified', () => {
    const initial: ApplicationInput = {
      phoneNumber: '5552223333',
      dateOfBirth: '2006-06-06',
      gender: 'Male',
      race: ['Chinese'],
      school: 'Before University',
      graduationYear: 2027,
      courses: [coursesJson[0].name],
      preferences: 'Before preferences',
      timeSlots: 'Before timeslots',
      notAvailable: 'Before conflicts',
      programInPerson: true,
      reason: 'School',
      taughtBefore: false,
      academicBackground: 'Before background',
      teachingScenario: 'Before scenario',
      why: 'Before why',
      entireProgram: true,
      timeCommitment: true,
      submitting: false,
    }
    // Every single field differs from `initial`, including every boolean, so a
    // field that silently fails to write shows up as a stale value rather than
    // coincidentally matching.
    const modified: ApplicationInput = {
      phoneNumber: '5554445555',
      dateOfBirth: '2007-07-07',
      gender: 'Female',
      race: ['Japanese', 'White'],
      school: 'After University',
      graduationYear: 2030,
      courses: [coursesJson[1].name, coursesJson[2].name],
      preferences: 'After preferences',
      timeSlots: 'After timeslots',
      notAvailable: 'After conflicts',
      programInPerson: false,
      reason: 'Google search',
      taughtBefore: false,
      academicBackground: 'After background',
      teachingScenario: 'After scenario',
      why: 'After why',
      entireProgram: false,
      timeCommitment: false,
      submitting: true,
    }

    const email = signUpInstructor()

    cy.visit('/apply')
    cy.get('h1').should('contain', 'Apply')
    cy.get('input[name="personal.phoneNumber"]', { timeout: 10000 })
      .should('be.visible')
      .and('not.be.disabled')

    fillApplicationForm(initial)
    saveApplicationDraft()
    assertApplicationDoc(email, initial, { submitted: false })

    // Reload before editing: this is where the saved document is read back
    // through `toApplyFormValues` and pushed into the form, and where a field
    // missing from that mapper would come back empty and then be written back
    // over the stored value.
    cy.visit('/apply')
    cy.get('input[name="personal.phoneNumber"]', { timeout: 10000 })
      .should('not.be.disabled')
      .and('have.value', initial.phoneNumber)

    fillApplicationForm(modified)
    saveApplicationDraft()
    assertApplicationDoc(email, modified, { submitted: false })

    // Checking `taughtBefore` unmounts the two new-applicant essay questions.
    // They should keep the answers already stored rather than being blanked -
    // a returning instructor toggling this must not wipe what they wrote.
    cy.get('input[name="essay.taughtBefore"]').check({ force: true })
    saveApplicationDraft()
    assertApplicationDoc(
      email,
      { ...modified, taughtBefore: true },
      { submitted: false },
    )
  })

  it('Test Case 8c: Instructor Application Status - Accepted', () => {
    cy.signedInSession('instructor')

    cy.get('body').should('contain', 'Your Classes')
    cy.get('a').contains('Community Service Hours Tracker').should('be.visible')

    cy.visit('/apply')
    cy.get('body').should('contain', 'Application submitted and in review!')
    cy.get('input[name="personal.phoneNumber"]').should('be.disabled')
  })

  it('Test Case 8d: Instructor Application Status - Rejected', () => {
    cy.signedInSession('instructor', {
      email: 'instructor-rejected@gbstem.org',
    })

    cy.get('body').contains(
      /we were not able to accept you as an instructor for gbSTEM/,
    )
    cy.get('a').contains('Community Service Hours Tracker').should('not.exist')

    cy.visit('/apply')
    cy.get('body').should('contain', 'Application submitted and in review!')
    // The page is server-rendered, so the text above is there before the
    // Sign out button works.
    cy.get('form[data-hydrated]').should('exist')
    cy.signOutViaUi()
  })

  it('Test Case 8f: Instructor Apply Page Makes No Parent-Only Reads', () => {
    // Child registrations belong to a parent, and firestore.rules refuses them
    // to everyone else. /apply used to read them for any signed-in user, so
    // every instructor visit made a permission-denied read and showed a red
    // "Could not load your existing accounts" toast. The page now branches on
    // the Auth role claim and never makes that read for an instructor.
    const consoleErrors: string[] = []
    cy.on('window:before:load', (win) => {
      const original = win.console.error.bind(win.console)
      win.console.error = (...args: unknown[]) => {
        consoleErrors.push(args.map(String).join(' '))
        original(...args)
      }
    })

    cy.signedInSession('instructor', { initialPage: '/apply' })
    // The application loads from the same user store update the registration
    // read used to start from, so by the time it renders that read would have
    // been made - and refused moments later, which the wait allows for.
    cy.get('body').should('contain', 'Application submitted and in review!')
    // eslint-disable-next-line cypress/no-unnecessary-waiting
    cy.wait(1000)

    cy.contains('Could not load your existing accounts').should('not.exist')
    cy.wrap(consoleErrors).should((errors) => {
      expect(
        errors.filter((error) =>
          /permission-denied|insufficient permissions/i.test(error),
        ),
        'permission-denied errors',
      ).to.deep.equal([])
    })
  })

  it('Test Case 8e: Instructor Interview - Painting Availability, Then Booking A Time', () => {
    // A retry starts from nothing painted.
    cy.task(
      'deleteFirestoreDoc',
      `${interviewAvailabilityCollection}/instructor-interview-uid`,
    )
    cy.signedInSession('instructor', {
      email: 'instructor-interview@gbstem.org',
    })

    cy.get('body').should('contain', 'Available Interview Times')
    // Times are the browser's own, so the page names its zone.
    cy.contains(
      /Times shown in your local time \([^)]+\)\. Interviews usually take\s+about 15 minutes\./,
    )
    // The seeded slot's time, offered as a time: no interviewer is named.
    openCell().should('exist')
    cy.get('body').should('not.contain', 'Demo Admin')

    // Scenario 1: none of the open times work, so paint when they're free -
    // the open time itself and an hour off it, the same day.
    cy.contains('button', 'None of these work for me').click()
    cy.contains('h2', 'When are you free?')
    openCell()
      .invoke('attr', 'data-cell')
      .then((key) => {
        const { day, minute } = parseCellKey(key as string)
        const other = `${day}:${minute >= 9 * 60 ? minute - 60 : minute + 60}`
        cy.get(`[data-cell="${key}"]`).click()
        cy.get(`[data-cell="${other}"]`).click()
      })
    cy.get('[data-testid="painted-count"]').should(
      'contain.text',
      '2 times painted',
    )
    // One of them is open already: they're nudged to book it instead.
    cy.get('[data-testid="offered-nudge"]').should('exist')
    cy.contains('button', 'Save my availability').click()
    cy.waitForNotification("Thanks! We've let our interviewers know")
    cy.verifyEmailSent('admin@gbstem.org', 'Interview Availability From')
    // One document for the applicant, of instants, written by
    // /api/availability - firestore.rules gives applicants no write access.
    cy.task(
      'readFirestoreDoc',
      `${interviewAvailabilityCollection}/instructor-interview-uid`,
    ).then((availability: any) => {
      expect(availability, 'the saved availability').to.not.equal(null)
      expect(availability.uid).to.equal('instructor-interview-uid')
      expect(availability.times).to.have.length(2)
    })
    cy.get('[data-testid="saved-availability"]')
      .invoke('text')
      .should('match', /free at 2\s+times/)

    // Scenario 2: book the open time after all.
    cy.intercept('POST', '/api/interview').as('bookInterview')
    cy.visit('/dashboard')
    openCell().click()
    cy.contains('button', /^Book /)
      .invoke('text')
      .then((label) => {
        const expectedDate = label.replace(/^Book\s+/, '').trim()
        cy.contains('button', /^Book /).click()
        cy.waitForNotification('Thank you for signing up for an interview!')
        cy.verifyEmailSent(
          'instructor-interview@gbstem.org',
          'your interview with',
        )

        // Both halves of what bookInterviewTime writes in one transaction:
        // the slot, claimed for this applicant from their profile, and their
        // application, flagged so admin stops listing them as needing an
        // interview.
        cy.wait('@bookInterview')
          .its('response.body.interview')
          .then((booked: any) => {
            cy.task(
              'readFirestoreDoc',
              `${interviewCollection}/${booked.id}`,
            ).then((slot: any) => {
              expect(slot, 'the booked slot').to.not.equal(null)
              expect(slot.interviewSlotStatus).to.equal('pending')
              expect(slot.intervieweeId).to.equal('instructor-interview-uid')
              expect(slot.intervieweeFirstName).to.equal('Interview')
              expect(slot.intervieweeLastName).to.equal('Instructor')
              expect(slot.meetingLink).to.equal(booked.meetingLink)
              expect(slot.interviewerName).to.equal(booked.interviewerName)
              expect(adminTimestampMs(slot.date), 'the slot time').to.equal(
                new Date(booked.date).getTime(),
              )
            })
          })
        cy.task(
          'readFirestoreDoc',
          `${applicationsCollection}/instructor-interview-uid`,
        ).then((application: any) => {
          expect(application.meta.interview, 'meta.interview').to.equal(true)
        })

        cy.get('body')
          .contains(/Your interview will be on/)
          .invoke('text')
          .then((text) => {
            const match = text.match(/Your interview will be on (.*?) with/)
            expect(match ? match[1].trim() : '').to.equal(expectedDate)
          })
      })
    cy.signOutViaUi()
  })

  it('Test Case 8h: Instructor Interview - Rescheduling, Then Cancelling', () => {
    // Booked on the seeded slot, as Test Case 8e leaves them; a second
    // open slot gives them somewhere to move to.
    const SECOND = 'cypress-8f-second-slot'
    const secondAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    secondAt.setHours(14, 0, 0, 0)
    cy.task('mergeFirestoreDoc', {
      docPath: `${interviewCollection}/slot-1`,
      data: {
        interviewSlotStatus: 'pending',
        intervieweeId: 'instructor-interview-uid',
        intervieweeFirstName: 'Interview',
        intervieweeLastName: 'Instructor',
      },
    })
    cy.task('mergeFirestoreDoc', {
      docPath: `${applicationsCollection}/instructor-interview-uid`,
      data: { meta: { interview: true } },
    })
    cy.task('readFirestoreDoc', `${interviewCollection}/slot-1`).then(
      (slot: any) =>
        cy.task('setInterviewSlot', {
          id: SECOND,
          date: secondAt.toISOString(),
          interviewerUid: slot.interviewerUid,
        }),
    )
    cy.signedInSession('instructor', {
      email: 'instructor-interview@gbstem.org',
    })

    // Reschedule: the booking stands until the new time is confirmed.
    cy.contains('button', 'Reschedule').click()
    cy.contains('h2', 'Choose a new interview time')
    cy.get('body').then(($body) => {
      // The second slot may be a week further on.
      if (
        !$body.find(`[data-cell="${cellKeyOf(secondAt)}"]:contains("Open")`)
          .length
      ) {
        cy.contains('button', 'Next week →').click()
      }
    })
    cy.get(`[data-cell="${cellKeyOf(secondAt)}"]`).click()
    cy.contains('button', /^Move my interview to/).click()
    cy.waitForNotification('Thank you for signing up for an interview!')
    // To the interviewer, copying the applicant.
    cy.verifyEmailSent('demo@gbstem.org', 'has rescheduled their interview', {
      cc: ['instructor-interview@gbstem.org'],
    })
    // One transaction: the old slot open again, the new one theirs.
    cy.task('readFirestoreDoc', `${interviewCollection}/slot-1`).then(
      (slot: any) => {
        expect(slot.interviewSlotStatus).to.equal('available')
        expect(slot.intervieweeId).to.equal('')
      },
    )
    cy.task('readFirestoreDoc', `${interviewCollection}/${SECOND}`).then(
      (slot: any) => {
        expect(slot.interviewSlotStatus).to.equal('pending')
        expect(slot.intervieweeId).to.equal('instructor-interview-uid')
      },
    )

    // Cancel: the slot opens again and they're free to book another.
    cy.on('window:confirm', () => true)
    cy.contains('button', 'Cancel my interview').click()
    cy.waitForNotification('Your interview has been canceled.')
    // To the interviewer, copying the applicant.
    cy.verifyEmailSent('demo@gbstem.org', 'has canceled their interview', {
      cc: ['instructor-interview@gbstem.org'],
    })
    cy.task('readFirestoreDoc', `${interviewCollection}/${SECOND}`).then(
      (slot: any) => {
        expect(slot.interviewSlotStatus).to.equal('available')
        expect(slot.intervieweeId).to.equal('')
      },
    )
    cy.task(
      'readFirestoreDoc',
      `${applicationsCollection}/instructor-interview-uid`,
    ).then((application: any) => {
      expect(application.meta.interview, 'meta.interview').to.equal(false)
    })
    cy.contains('h2', 'Available Interview Times')

    cy.task('deleteFirestoreDoc', `${interviewCollection}/${SECOND}`)
    cy.signOutViaUi()
  })

  it('Test Case 8g: A Decided Applicant Can Neither Request Nor Book An Interview', () => {
    // The dashboard offers neither once a decision is in, so this goes
    // straight to the routes: their refusal is the guarantee, not the UI.
    // The rejected applicant's interview is cleared first, as if it had been
    // marked missed, so the decision is the only thing in the way.
    const applicationPath = `${applicationsCollection}/instructor-rejected-uid`
    cy.task('mergeFirestoreDoc', {
      docPath: applicationPath,
      data: { meta: { interview: false, decisionType: 'rejected' } },
    })
    cy.signedInSession('instructor', {
      email: 'instructor-rejected@gbstem.org',
    })

    cy.request({
      method: 'PUT',
      url: '/api/availability',
      body: { times: [new Date('2030-01-15T15:00:00.000Z').toISOString()] },
      failOnStatusCode: false,
    }).then((res) => {
      expect(res.status, '/api/availability').to.equal(409)
      expect(res.body.message).to.equal(
        'A decision has already been made on your application.',
      )
    })
    cy.task(
      'checkFirestoreDocExists',
      `${interviewAvailabilityCollection}/instructor-rejected-uid`,
    ).should('eq', false)

    // The seeded slot's own time, so only the decision is in the way.
    cy.task('readFirestoreDoc', `${interviewCollection}/slot-1`).then(
      (slot: any) => {
        cy.request({
          method: 'POST',
          url: '/api/interview',
          body: { date: new Date(adminTimestampMs(slot.date)).toISOString() },
          failOnStatusCode: false,
        }).then((res) => {
          expect(res.status, '/api/interview').to.equal(409)
          expect(res.body.message).to.equal(
            'A decision has already been made on your application.',
          )
        })
      },
    )
    cy.task('readFirestoreDoc', applicationPath).then((application: any) => {
      expect(application.meta.interview, 'meta.interview').to.equal(false)
    })

    cy.task('mergeFirestoreDoc', {
      docPath: applicationPath,
      data: { meta: { interview: true } },
    })
  })

  it('Test Case 10b: Instructor Submit Attendance Feedback', () => {
    // Set system clock to 1 day after instructor orientation date so ClassSchedule is rendered
    const orientationDate = new Date(semesterDates.instructorOrientation)
    const postOrientationDate = new Date(
      orientationDate.getTime() + 24 * 60 * 60 * 1000,
    )
    cy.clock(postOrientationDate.getTime(), ['Date'])

    const expectedAttendance: Record<string, { present: boolean }> = {}

    cy.signedInSession('instructor')
    cy.intercept('POST', '/api/instructorFeedback').as('instructorFeedback')

    cy.contains('button', 'Submit Feedback').click()
    cy.get('[role="dialog"]').within(() => {
      cy.contains(/class feedback form/i).should('be.visible')
      cy.get('input[name="classDate"]').should('not.be.disabled')
      cy.fillInput('input[name="classDate"]', '2026-06-12')
      cy.fillInput('input[name="classNumber"]', '1')
      cy.fillInput(
        'input[name="feedback"]',
        'Class went really well! Students were highly interactive.',
      )
      // Build the expected attendance map from the roster the form actually
      // rendered - the keys are resolved student names, not uids.
      cy.get('input[name^="attendanceList."]').each(($el, index) => {
        const student = ($el.attr('name') || '')
          .replace(/^attendanceList\./, '')
          .replace(/\.present$/, '')
        expectedAttendance[student] = { present: index === 0 }
      })
      cy.get('input[name^="attendanceList."]').first().check({ force: true })
      cy.contains('button', 'Submit').click({ force: true })
    })
    cy.waitForNotification('Class Feedback saved!')
    cy.get('[role="dialog"]').should('not.exist')

    // /api/instructorFeedback names the document it writes on the server, and
    // returns that id in its response.
    cy.wait('@instructorFeedback')
      .its('response.body.feedbackId')
      .as('feedbackId')

    cy.getFirebaseAuthToken().then((authToken: string) => {
      cy.get<string>('@feedbackId').then((feedbackId) => {
        cy.getFirestoreDoc(
          authToken,
          instructorFeedbackCollection,
          feedbackId,
        ).then((data: any) => {
          expect(data, 'instructor feedback document').to.not.equal(null)
          expect(prepareDocForCompare(data)).to.deep.equal({
            semester: currentSemester,
            date: '2026-06-12',
            feedback:
              'Class went really well! Students were highly interactive.',
            attendanceList: expectedAttendance,
            classNumber: 1,
            // Both read server-side rather than taken from the form: the
            // class's course, and the name on the caller's own profile.
            courseName: 'Python 1',
            instructorName: 'Demo Instructor',
          })
        })
      })

      // The same call also advances the class's two per-meeting arrays. They're
      // indexed by `classNumber - 1`, so a mistake here corrupts a different
      // week's status rather than erroring.
      cy.getFirestoreDoc(authToken, classesCollection, SEEDED_CLASS_ID).then(
        (klass: any) => {
          expect(klass.feedbackCompleted[0], 'week 1 feedback done').to.equal(
            true,
          )
          expect(klass.classStatuses[0], 'week 1 status').to.equal(
            'EverythingComplete',
          )
          expect(klass.feedbackCompleted[1], 'week 2 untouched').to.equal(false)
          // The schedule view brings every session's status up to date with
          // the server's real clock - cy.clock above moves only the
          // browser's - so week 2 reads "not held" once its date has really
          // passed. Either way it is what the clock alone makes it: week 1's
          // feedback must not have marked it complete.
          const week2 = sessionTime(klass.meetingTimes[1])
          const now = Date.now()
          const expectedWeek2 =
            week2 < now
              ? 'ClassNotHeld'
              : week2 - now < 30 * 60 * 1000
                ? 'ClassUpcomingSoon'
                : 'ClassInFuture'
          expect(klass.classStatuses[1], 'week 2 untouched').to.equal(
            expectedWeek2,
          )
        },
      )
    })
  })

  it('Test Case 11: Instructor Community Service Hours', () => {
    cy.signedInSession('instructor', { initialPage: '/community-service' })

    // The hours the page shows, which the server computed...
    cy.contains('h2', 'total hours')
      .invoke('text')
      .then((text) => /equaling ([\d.]+) total hours/.exec(text)?.[1])
      .as('totalHours')
      .should('be.a', 'string')

    // Click confirm hours button and verify email notification toast
    cy.contains('button', 'Get Hours Confirmation Email')
      .should('not.be.disabled')
      .click()
    cy.waitForNotification('Email sent successfully!')
    // ...are the hours the email attests to.
    cy.get<string>('@totalHours').then((totalHours) => {
      cy.verifyEmailSent(
        'instructor@gbstem.org',
        'gbSTEM Community Service Hours Confirmation',
      )
        .its('html')
        .should('contain', `completed ${totalHours} hours`)
    })

    // The email is an attestation from gbSTEM, so a request naming its own
    // figures gets the same computed ones.
    cy.clearTestEmails()
    cy.request('POST', '/api/communityService', {
      firstName: 'Forged',
      hours: 777,
      season: 'spring',
      year: 1987,
      course: 'Not A Course',
      presidents: 'Somebody Else',
    })
    cy.get<string>('@totalHours').then((totalHours) => {
      cy.verifyEmailSent(
        'instructor@gbstem.org',
        'gbSTEM Community Service Hours Confirmation',
      )
        .its('html')
        .should('contain', `completed ${totalHours} hours`)
        .and('not.contain', 'Forged')
        .and('not.contain', '777')
        .and('not.contain', 'Not A Course')
        .and('not.contain', 'Somebody Else')
    })
  })

  it('Test Case 13: Class Details - Every Field Reaches Firestore', () => {
    // A maths course taught online is what makes `classDay2`/`classTime2`
    // render at all, so this is the only combination that reaches every field.
    const input: ClassDetailsInput = {
      course: 'Mathematics 1a',
      gradeRecommendation: '3-5',
      classDay1: 'Tuesday',
      classTime1: '15:30',
      classDay2: 'Thursday',
      classTime2: '16:45',
      classCap: 8,
      coInstructorEmails: ['cohost@gbstem.org'],
      online: true,
    }

    cy.signedInSession('instructor')
    cy.captureConfirms().as('confirms')

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })

    // Only one class details form is mounted at a time, so these selectors
    // don't need the card scoping the `Edit` lookup above required.
    cy.get('select[name="course"]')
      .should('not.be.disabled')
      .and('not.have.value', '')
    fillClassDetailsForm(input)
    saveClassDetails()

    // The days and times differ from the seeded class, so the schedule has to
    // be rebuilt - and because the seeded class already has one, that costs an
    // explicit confirmation rather than happening silently.
    cy.get('@confirms').should('have.length', 1)
    cy.get('@confirms').its(0).should('contain', 'class schedule')
    cy.get('@confirms').its(0).should('contain', 'already enrolled')
    assertClassDoc(input, { meetingLink: SEEDED_MEETING_LINK })
    assertGeneratedSchedule({ regenerated: true })
  })

  it('Test Case 13b: Class Details - Every Field Can Be Modified', () => {
    const initial: ClassDetailsInput = {
      course: 'Mathematics 1a',
      gradeRecommendation: '3-5',
      classDay1: 'Tuesday',
      classTime1: '15:30',
      classDay2: 'Thursday',
      classTime2: '16:45',
      classCap: 8,
      coInstructorEmails: ['cohost@gbstem.org'],
      online: true,
    }
    // Every field differs, including both booleans. `online` going false also
    // hides `classDay2`/`classTime2`, which must then keep their stored values
    // rather than being blanked.
    const modified: ClassDetailsInput = {
      ...initial,
      course: 'Mathematics 2a',
      gradeRecommendation: '6-8',
      classDay1: 'Wednesday',
      classTime1: '17:15',
      classCap: 12,
      coInstructorEmails: [],
      online: false,
    }

    cy.signedInSession('instructor')
    cy.captureConfirms().as('confirms')

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })

    // Only one class details form is mounted at a time, so these selectors
    // don't need the card scoping the `Edit` lookup above required.
    cy.get('select[name="course"]')
      .should('not.be.disabled')
      .and('not.have.value', '')
    fillClassDetailsForm(initial)
    saveClassDetails()
    assertClassDoc(initial, { meetingLink: SEEDED_MEETING_LINK })

    // ClassDetailsForm calls `location.reload()` 2s after a successful save, so
    // wait it out rather than racing it - starting the next edit mid-reload
    // tears the document out from under whatever command is running. The wait
    // is pinned to that literal timer, not guesswork.
    // eslint-disable-next-line cypress/no-unnecessary-waiting
    cy.wait(3000)

    // Re-entering edit mode reads the stored document back through
    // `toFormValues`, which is where a field missing from that mapper would
    // come back empty and then be written straight back over the stored value.
    cy.contains('h2', 'Class Details', { timeout: 10000 })
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('input[name="classCap"]').should(
      'have.value',
      String(initial.classCap),
    )
    // Counted around the second save rather than in total: whether the first
    // save prompts depends on the days the previous test happened to leave on
    // the class, but the second save moves classDay1/classTime1 outright and
    // must always prompt.
    let promptsBeforeSecondSave = 0
    cy.get('@confirms').then((seen: any) => {
      promptsBeforeSecondSave = seen.length
    })

    fillClassDetailsForm(modified)
    saveClassDetails()

    assertClassDoc(modified, { meetingLink: SEEDED_MEETING_LINK })
    cy.get('@confirms').then((seen: any) => {
      expect(
        seen.length - promptsBeforeSecondSave,
        'schedule rebuild prompts for the second save',
      ).to.equal(1)
    })
    assertGeneratedSchedule({ regenerated: true })
  })

  it('Test Case 13c: Class Details - Editing Other Fields Leaves The Schedule Alone', () => {
    // The regression this guards: the schedule used to be rebuilt whenever a
    // checkbox happened to be ticked, so an instructor raising their class cap
    // could wipe the meeting dates students were already enrolled against.
    cy.intercept('POST', '/api/classSchedule', (req) => {
      if (req.body.action === 'refreshStatuses') req.alias = 'refreshStatuses'
    })
    cy.signedInSession('instructor')
    cy.captureConfirms(false).as('confirms')

    // The schedule view brings session statuses up to date with the
    // server's clock as the page loads. Read the class only after that, or
    // `before` can predate a status the refresh then changes on its own.
    cy.wait('@refreshStatuses')
    let before: any
    readClassDoc().then((data: any) => {
      expect(data, 'class document').to.not.equal(null)
      before = data
    })

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('select[name="course"]')
      .should('not.be.disabled')
      .and('not.have.value', '')

    // Deliberately leaves every day and time input untouched, so the form
    // saves them back exactly as loaded.
    cy.fillInput('input[name="classCap"]', '19')
    cy.fillInput('input[name="gradeRecommendation"]', '9-12')
    cy.get('input[name="confirmation"]').check({ force: true })
    saveClassDetails()

    cy.get('@confirms').should('have.length', 0)
    readClassDoc().then((after: any) => {
      expect(after.classCap, 'class cap').to.equal(19)
      expect(after.gradeRecommendation).to.equal('9-12')
      // Not just the same length - the same dates and the same per-session
      // progress, which a needless rebuild would have reset.
      expect(after.meetingTimes).to.deep.equal(before.meetingTimes)
      expect(after.feedbackCompleted).to.deep.equal(before.feedbackCompleted)
      expect(after.classStatuses).to.deep.equal(before.classStatuses)
    })
  })

  it('Test Case 13d: Class Details - Declining The Rebuild Saves Nothing', () => {
    // Saving the new days without rebuilding would leave `meetingTimes`
    // describing days the class no longer meets on, so declining has to abort
    // the whole save rather than write a half-updated class.
    cy.signedInSession('instructor')
    cy.captureConfirms(false).as('confirms')

    let before: any
    readClassDoc().then((data: any) => {
      expect(data, 'class document').to.not.equal(null)
      before = data
    })

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('select[name="course"]')
      .should('not.be.disabled')
      .and('not.have.value', '')

    cy.then(() => {
      const otherDay = before.classDay1 === 'Monday' ? 'Wednesday' : 'Monday'
      cy.get('select[name="classDay1"]').select(otherDay)
      cy.fillInput('input[name="classCap"]', '21')
    })
    cy.get('input[name="confirmation"]').check({ force: true })

    cy.get('button[type="submit"]').click()
    cy.waitForNotification('Nothing was saved', 'bg-gray-200')

    cy.get('@confirms').should('have.length', 1)
    // The class cap was edited too, so this also pins that declining aborts
    // the entire write rather than just skipping the schedule.
    readClassDoc().then((after: any) => {
      expect(after).to.deep.equal(before)
    })
  })

  it('Test Case 13e: Class Details - Confirmation Gates Submission', () => {
    // The acknowledgement used to be a field named `submitting` that was
    // stored, read by nothing, and required by nothing - ticking it or not
    // made no difference to anything. It is a Zod gate now, so leaving it
    // alone has to stop the save outright and say why.
    cy.signedInSession('instructor')
    cy.captureConfirms().as('confirms')

    let before: any
    readClassDoc().then((data: any) => {
      expect(data, 'class document').to.not.equal(null)
      before = data
    })

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('select[name="course"]')
      .should('not.be.disabled')
      .and('not.have.value', '')

    // Re-entering edit mode must never restore a previous tick, or the gate
    // would only ever bite on an instructor's very first save.
    cy.get('input[name="confirmation"]').should('not.be.checked')

    cy.fillInput('input[name="classCap"]', '23')
    cy.get('button[type="submit"]').click()

    cy.contains(
      'Please confirm you understand the impact of this form submission',
    ).should('be.visible')
    // The save never got far enough to consider the schedule.
    cy.get('@confirms').should('have.length', 0)
    readClassDoc().then((after: any) => {
      expect(after).to.deep.equal(before)
    })

    // ...and ticking it lets the same edit through.
    cy.get('input[name="confirmation"]').check({ force: true })
    saveClassDetails()
    readClassDoc().then((after: any) => {
      expect(after.classCap, 'class cap').to.equal(23)
    })
  })

  it('Test Case 13f: Class Details - Own Class Stays Writable After An Email Change', () => {
    // Reproduces the class-ownership analogue of the interview-slot production
    // bug (see admin's interviews.cy.ts "Section H"). A class left over from
    // before the migration still carries the address its owner had then, now
    // stale. /api/classDetails has to allow the save on the uid alone, and
    // must not write the address back - so this exercises the server's
    // authorization, not just the form.
    cy.task('mergeFirestoreDoc', {
      docPath: `${classesCollection}/${SEEDED_CLASS_ID}`,
      data: {
        instructorEmail: 'old-instructor@gbstem.org',
        instructorUid: 'instructor-demo-uid',
      },
    })

    cy.signedInSession('instructor')

    // Visible and editable without unchecking anything - there's no ownership
    // filter on this page, but the class must still load and open for edit.
    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('select[name="course"]')
      .should('not.be.disabled')
      .and('not.have.value', '')

    cy.fillInput('input[name="classCap"]', '19')
    cy.get('input[name="confirmation"]').check({ force: true })
    saveClassDetails()

    // The write must have actually landed, not just the success toast.
    readClassDoc().then((after: any) => {
      expect(after.classCap, 'class cap').to.equal(19)
      // The save leaves the stale address exactly as it found it rather than
      // refreshing it: nothing writes an address to a class any more, and
      // --strip-emails is what finally removes this one.
      expect(after.instructorEmail).to.equal('old-instructor@gbstem.org')
    })
  })

  it('Test Case 13g: Class Details - Create New Class', () => {
    // A new class has no document to authorize against, so /api/classDetails
    // authorizes on its id: exactly `${uid}-${n}` under the caller's own uid.
    // The seeded class isn't keyed that way, so nextClassDocId starts
    // this instructor's numbering at 1.
    const newClassId = CREATED_CLASS_ID
    // `online: false` so the save doesn't also try to create a real meeting
    // link - out of scope for what this test is checking.
    const input: ClassDetailsInput = {
      course: 'Python 2',
      gradeRecommendation: '6-8',
      classDay1: 'Monday',
      classTime1: '10:00',
      classDay2: '',
      classTime2: '',
      classCap: 5,
      coInstructorEmails: ['cohost@gbstem.org'],
      online: false,
    }

    // A retry has to create it again rather than find it already there.
    cy.task('deleteFirestoreDoc', `${classesCollection}/${newClassId}`)

    cy.signedInSession('instructor')

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.contains('button', '+ Create New Class').click()
    cy.contains('p', 'Creating new class...').should('be.visible')

    fillClassDetailsForm(input)
    cy.get('input[name="confirmation"]').check({ force: true })
    saveClassDetails()

    // The create path builds the whole document from nothing - an empty
    // roster and progress, a generated schedule, the co-instructor's uid -
    // where every other class details test edits the seeded class, so it is
    // checked whole. A new class records its owner by uid alone: no address.
    assertClassDoc(input, {
      meetingLink: '',
      students: [],
      classId: newClassId,
    })
    assertGeneratedSchedule({ regenerated: true, classId: newClassId })
    cy.task('readFirestoreDoc', `${classesCollection}/${newClassId}`).then(
      (data: any) => {
        expect(data.completedClassDates, 'nothing held yet').to.deep.equal([])
      },
    )
  })

  it('Test Case 13h: Class Details - Only Accepted Instructors Can Be Added', () => {
    // The business rule this whole field exists to enforce: "no one should be
    // teaching if they haven't been interviewed and accepted". Before this,
    // the co-instructor field was free text, so any address at all could be
    // typed in and would be honoured by firestore.rules's isInstructorOfClass.
    //
    // All three of these must be refused with the *same* message: telling
    // them apart would turn the box into a probe for whether an address has a
    // gbSTEM account and how that person's application went.
    const refused = [
      // An instructor account, but rejected rather than accepted.
      'instructor-rejected@gbstem.org',
      // An instructor account still awaiting a decision.
      'instructor-interview@gbstem.org',
      // No gbSTEM account at all.
      'stranger@example.com',
    ]

    cy.signedInSession('instructor')

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('select[name="course"]').should('not.be.disabled')

    refused.forEach((email) => {
      cy.fillInput('input[name="coInstructorEmail"]', email)
      cy.get('input[name="coInstructorEmail"]')
        .parent()
        .contains('button', 'Add')
        .click()
      cy.contains('No accepted gbSTEM instructor').should('be.visible')
      cy.get(`[data-co-instructor="${email}"]`).should('not.exist')
    })

    // An accepted instructor, by contrast, goes straight in.
    cy.fillInput('input[name="coInstructorEmail"]', 'cohost@gbstem.org')
    cy.get('input[name="coInstructorEmail"]')
      .parent()
      .contains('button', 'Add')
      .click()
    cy.get('[data-co-instructor="cohost@gbstem.org"]').should('exist')

    cy.get('input[name="confirmation"]').check({ force: true })
    saveClassDetails()

    // Only the accepted one was ever a candidate for the document.
    readClassDoc().then((data: any) => {
      expect(data.otherInstructorUids).to.deep.equal(['instructor-cohost-uid'])
      expect(data).to.not.have.property('otherInstructorEmails')
    })
  })

  it('Test Case 13i: Class Details - Removing A Co-Instructor Revokes Their Access', () => {
    // Taking a uid off `otherInstructorUids` is the whole revocation: the
    // same field gates their writes and lists the class on their dashboard.
    cy.signedInSession('instructor')

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('select[name="course"]').should('not.be.disabled')

    setCoInstructors(['cohost@gbstem.org'])
    cy.get('input[name="confirmation"]').check({ force: true })
    saveClassDetails()

    readClassDoc().then((data: any) => {
      expect(data.otherInstructorUids, 'granted').to.deep.equal([COHOST_UID])
    })

    // Now take them off again.
    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('select[name="course"]').should('not.be.disabled')

    setCoInstructors([])
    cy.get('input[name="confirmation"]').check({ force: true })
    saveClassDetails()

    readClassDoc().then((data: any) => {
      expect(data.otherInstructorUids, 'revoked').to.deep.equal([])
    })
  })

  it('Test Case 13j: Class Details - A Co-Instructor Saving Does Not Take Ownership', () => {
    // Being added to a class is what puts it on your dashboard, so a
    // co-instructor can open this form and save. The form used to stamp the
    // signed-in user as the class's instructor on every save, which made them
    // the owner - and left the real owner matching none of
    // isInstructorOfClass()'s clauses, since an owner is never in
    // `otherInstructorUids`. They lost write access to their own class, and
    // silently: a rules rejection still resolves the promise the form awaits.
    cy.signedInSession('instructor')

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('select[name="course"]').should('not.be.disabled')
    setCoInstructors(['cohost@gbstem.org'])
    cy.get('input[name="confirmation"]').check({ force: true })
    saveClassDetails()

    // Now the co-instructor edits the same class.
    cy.signedInSession('instructor', { email: 'cohost@gbstem.org' })

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('select[name="course"]')
      .should('not.be.disabled')
      .and('not.have.value', '')
    cy.fillInput('input[name="classCap"]', '17')
    cy.get('input[name="confirmation"]').check({ force: true })
    saveClassDetails()

    readClassDoc().then((after: any) => {
      // The co-instructor's edit has to have actually landed - otherwise this
      // would pass just as well if their save had been rejected outright,
      // which is a different bug and not the one under test.
      expect(after.classCap, 'the co-instructor could still edit').to.equal(17)
      // ...but the class is still Demo Instructor's. Ownership is the uid;
      // no save writes an address, so there is none to check here.
      expect(after.instructorUid).to.equal('instructor-demo-uid')
      expect(after.instructorFirstName).to.equal('Demo')
      expect(after.otherInstructorUids).to.deep.equal(['instructor-cohost-uid'])
    })
  })

  it('Test Case 14: Edit Schedule and Add Class', () => {
    // Set system clock to 1 day after instructor orientation date so ClassSchedule is rendered
    const orientationDate = new Date(semesterDates.instructorOrientation)
    const postOrientationDate = new Date(
      orientationDate.getTime() + 24 * 60 * 60 * 1000,
    )
    cy.clock(postOrientationDate.getTime(), ['Date'])

    cy.signedInSession('instructor')

    let earliestBefore: number
    readClassDoc().then((before: any) => {
      earliestBefore = Math.min(...before.meetingTimes.map(sessionTime))
    })

    // Edit Schedule & Delete Class Session
    cy.contains('button', 'Edit Schedule').click()
    cy.get('input[type="datetime-local"]').first().should('be.visible')
    cy.contains('button', 'Delete').first().click()
    cy.contains('button', 'Save Changes').click()

    // Handle notify parents modal
    cy.get('[role="dialog"]').should('contain', "notify your student's parents")
    cy.contains('button', 'Close').click()
    cy.get('[role="dialog"]').should('not.exist')

    // Add Class Session
    cy.contains('button', 'Add Class to Schedule').click()
    cy.get('[role="dialog"]').within(() => {
      cy.fillInput('input[type="datetime-local"]', '2026-06-20T11:00')
      cy.contains('button', 'Add Class').click({ force: true })
    })
    cy.waitForNotification('Meeting times updated!')

    // Close the warning dialog to notify parents.
    cy.get('[role="dialog"]').should('contain', "notify your student's parents")
    cy.contains('button', 'Close').click()
    cy.get('[role="dialog"]').should('not.exist')

    // Verify it worked
    cy.get('body').should('contain', 'June 20')

    // ...in the class document, which /api/classSchedule writes now that
    // firestore.rules gives instructors no write access to classes. The
    // per-session arrays are worked out server-side and must stay in step
    // with the times, or feedback lands on the wrong week.
    readClassDoc().then((after: any) => {
      const times: number[] = after.meetingTimes.map(sessionTime)
      const added = times.indexOf(new Date('2026-06-20T11:00').getTime())
      expect(added, 'the added session').to.be.greaterThan(-1)
      expect(times, 'the deleted session').to.not.include(earliestBefore)
      expect(times, 'sorted').to.deep.equal([...times].sort((x, y) => x - y))
      expect(after.feedbackCompleted).to.have.length(times.length)
      expect(after.classStatuses).to.have.length(times.length)
      expect(after.feedbackCompleted[added], 'a new session').to.equal(false)
    })
  })

  it("Test Case 14b: Joining Today's Class Records It As Held", () => {
    // "Join Class" marks today's session held on the class before opening the
    // meeting. That used to be a browser write; it goes through
    // /api/classSchedule now, which decides which session is today on
    // gbSTEM's calendar. The real clock, not a frozen one: the server can't
    // see Cypress's.
    const HELD = ['FeedbackIncomplete', 'EverythingComplete']
    const bostonDay = (time: number) =>
      new Date(time).toLocaleDateString('en-CA', {
        timeZone: 'America/New_York',
      })
    const today = bostonDay(Date.now())
    cy.intercept('POST', '/api/classSchedule', (req) => {
      if (req.body.action === 'holdSession') req.alias = 'holdSession'
    })
    cy.signedInSession('instructor')

    // A session a couple of minutes from now, so there is one today however
    // earlier tests left the schedule. Added through the UI, which is the
    // only way to store a real timestamp.
    const soon = new Date(Date.now() + 2 * 60 * 1000)
    const pad = (n: number) => String(n).padStart(2, '0')
    const soonLocal = `${soon.getFullYear()}-${pad(soon.getMonth() + 1)}-${pad(soon.getDate())}T${pad(soon.getHours())}:${pad(soon.getMinutes())}`
    cy.contains('button', 'Add Class to Schedule', { timeout: 15000 }).click()
    cy.get('[role="dialog"]').within(() => {
      cy.fillInput('input[type="datetime-local"]', soonLocal)
      cy.contains('button', 'Add Class').click({ force: true })
    })
    cy.waitForNotification('Meeting times updated!')
    cy.contains('button', 'Close').click()
    // Closing reloads the page.
    cy.contains('button', 'Join Class', { timeout: 15000 }).should('be.visible')

    // Only `completedClassDates` is compared exactly: the status refresh every
    // page load makes can still be landing, but it never touches that field.
    let before: any
    readClassDoc().then((data: any) => {
      before = data
    })

    cy.captureConfirms().as('confirms')
    cy.window().then((win) => {
      cy.stub(win, 'open').as('windowOpen')
    })
    cy.contains('button', 'Join Class').click()
    cy.get('@confirms')
      .its(0)
      .should('contain', 'confirm you are holding class now')
    cy.wait('@holdSession')
      .its('request.body')
      .should('deep.equal', { action: 'holdSession', classId: SEEDED_CLASS_ID })
    cy.get('@windowOpen').should('have.been.calledWith', SEEDED_MEETING_LINK)

    readClassDoc().then((after: any) => {
      expect(
        after.completedClassDates.length,
        'the day stamped as held',
      ).to.equal((before.completedClassDates ?? []).length + 1)
      // Which of today's sessions depends on what earlier tests left, so
      // this asks that one of today's, and only today's, became held.
      const newlyHeldDays = after.classStatuses
        .map((status: string, i: number) => ({ status, i }))
        .filter(
          ({ status, i }: { status: string; i: number }) =>
            HELD.includes(status) && !HELD.includes(before.classStatuses[i]),
        )
        .map(({ i }: { i: number }) =>
          bostonDay(sessionTime(after.meetingTimes[i])),
        )
      expect(newlyHeldDays, "today's session newly held").to.deep.equal([today])
    })
  })
})

/**
 * What a co-instructor can actually do once they've been added.
 *
 * Test Cases 13h-13j cover the adding and removing itself. Everything here is
 * about the other side of that: being on `otherInstructorUids` is what
 * authorizes their writes and what puts the class on their dashboard - so a
 * co-instructor reaches
 * the same schedule, roster, feedback form and sub-request flow the owner does,
 * against a class whose document names somebody else as its instructor.
 *
 * The asymmetries are deliberate and are pinned here rather than left to be
 * rediscovered: a co-instructor never becomes the class's instructor of record
 * (13j), and the things the class document speaks for - who a sub request is
 * filed against, whose name signs a reminder - stay the owner's.
 */
describe('Section G: Co-Instructor Access To A Shared Class', () => {
  it('Test Case 13k: Co-Instructor - The Shared Class, Its Roster And Its Feedback Form', () => {
    const feedback = 'Co-taught this session; the group project landed well.'
    grantCoInstructorAccess()
    signInAsCoInstructorAfterOrientation()
    cy.intercept('POST', '/api/instructorFeedback').as('instructorFeedback')

    // The co-instructor owns no class at all, so the only thing that can put
    // one on this page is their uid on its `otherInstructorUids`. "Your Classes" itself is gated on an accepted decision, which is
    // also what let them be added in the first place.
    cy.contains('h2', 'Your Classes').should('be.visible')
    cy.contains('Next Upcoming Class:').should('be.visible')

    // The roster is the sharpest read to check: registrations carry student
    // and parent contact details, and firestore.rules only opens them to
    // staff. Someone teaching the class is expected to have it.
    assertRosterVisible()

    // Filing the weekly feedback is the write that matters most here: it
    // updates the *class* document (`feedbackCompleted`/`classStatuses`)
    // through /api/instructorFeedback, a different path from the merge-write
    // Test Case 13j exercises, and one only the otherInstructorUids clause of
    // the server's isInstructorOfClass can allow for somebody who doesn't own
    // the class.
    readClassDoc().then((klass: any) => {
      const pending = klass.feedbackCompleted.findIndex(
        (done: boolean) => !done,
      )
      expect(pending, 'a session still awaiting feedback').to.be.greaterThan(-1)
      const sessionNumber = pending + 1
      const expectedAttendance: Record<string, { present: boolean }> = {}

      cy.contains('button', 'Submit Feedback').click()
      cy.get('[role="dialog"]').within(() => {
        cy.contains(/class feedback form/i).should('be.visible')
        cy.fillInput('input[name="classDate"]', '2026-10-02')
        cy.fillInput('input[name="classNumber"]', String(sessionNumber))
        cy.fillInput('input[name="feedback"]', feedback)
        cy.get('input[name^="attendanceList."]').each(($el, index) => {
          const student = ($el.attr('name') || '')
            .replace(/^attendanceList\./, '')
            .replace(/\.present$/, '')
          expectedAttendance[student] = { present: index === 0 }
        })
        cy.get('input[name^="attendanceList."]').first().check({ force: true })
        cy.contains('button', 'Submit').click({ force: true })
      })
      cy.waitForNotification('Class Feedback saved!')

      cy.wait('@instructorFeedback')
        .its('response.body.feedbackId')
        .then((feedbackId: string) => {
          cy.getFirebaseAuthToken().then((authToken: string) => {
            cy.getFirestoreDoc(
              authToken,
              instructorFeedbackCollection,
              feedbackId,
            ).then((data: any) => {
              expect(data, 'instructor feedback document').to.not.equal(null)
              expect(prepareDocForCompare(data)).to.deep.equal({
                semester: currentSemester,
                date: '2026-10-02',
                feedback,
                attendanceList: expectedAttendance,
                classNumber: sessionNumber,
                courseName: klass.course,
                // The person who taught and reflected, not the class's
                // instructor of record - the reflection is read by curriculum
                // developers, so it has to name whoever actually wrote it.
                instructorName: 'Cohost Instructor',
              })
            })
          })
        })
      cy.getFirebaseAuthToken().then((authToken: string) => {
        cy.getFirestoreDoc(authToken, classesCollection, SEEDED_CLASS_ID).then(
          (after: any) => {
            expect(
              after.feedbackCompleted[pending],
              'session marked complete',
            ).to.equal(true)
            expect(after.classStatuses[pending], 'session status').to.equal(
              'EverythingComplete',
            )
            // ...and the class is still the owner's, exactly as in 13j.
            expect(after.instructorUid).to.equal(OWNER_UID)
          },
        )
      })
    })
  })

  it('Test Case 13l: Co-Instructor - The Shared Class Counts Toward Their Service Hours', () => {
    // Community service hours are what instructors actually take away from
    // gbSTEM, and they're counted from `fetchInstructorClasses` - the same
    // list the dashboard uses - so a co-instructor is credited for the
    // sessions of a class they were added to rather than having to be its
    // owner. Nothing outside this test covers that. The seed also has them
    // co-teaching the Scratch class, so its held sessions count too.
    grantCoInstructorAccess()

    const held = (klass: any) =>
      klass.classStatuses.filter(
        (status: string) =>
          status === 'EverythingComplete' || status === 'FeedbackIncomplete',
      ).length
    let heldSessions = 0
    readClassDoc().then((klass: any) => {
      expect(
        held(klass),
        'a held session to be credited for (see Test Case 13k)',
      ).to.be.greaterThan(0)
      heldSessions += held(klass)
    })
    cy.task(
      'readFirestoreDoc',
      `${classesCollection}/${SCRATCH_CLASS_ID}`,
    ).then((klass: any) => {
      expect(klass.otherInstructorUids).to.include(COHOST_UID)
      heldSessions += held(klass)
    })

    cy.then(() => {
      cy.signedInSession('instructor', {
        email: COHOST_EMAIL,
        initialPage: '/community-service',
      })

      cy.contains('h2', `You have completed ${heldSessions} classes`).should(
        'be.visible',
      )
      cy.contains(`equaling ${heldSessions * 1.25} total hours`).should(
        'be.visible',
      )

      cy.contains('button', 'Get Hours Confirmation Email')
        .should('not.be.disabled')
        .click()
      cy.waitForNotification('Email sent successfully!')
      // Addressed to the co-instructor from their own session, not to the
      // class's stored instructorEmail.
      cy.verifyEmailSent(
        COHOST_EMAIL,
        'gbSTEM Community Service Hours Confirmation',
      )
    })
  })

  it('Test Case 13m: Co-Instructor - Can Edit The Shared Class Schedule', () => {
    // Moving and cancelling sessions is the other half of running a class, and
    // it goes through `updateMeetingTimes` rather than the class details form,
    // so it needs its own proof that the write is allowed.
    grantCoInstructorAccess()
    signInAsCoInstructorAfterOrientation()

    let before: any
    readClassDoc().then((data: any) => {
      expect(data, 'class document').to.not.equal(null)
      before = data
    })

    cy.contains('button', 'Edit Schedule').click()
    cy.get('input[type="datetime-local"]').first().should('be.visible')
    // The *last* session deliberately: an earlier one may already be marked
    // complete, and `computeMeetingTimeChanges` splices the per-session arrays
    // by index, so removing it would take that progress (and the hours Test
    // Case 13l counts) with it.
    cy.contains('button', 'Delete').last().click()
    cy.contains('button', 'Save Changes').click()

    // This toast is the proof the write actually landed: `updateMeetingTimes`
    // only announces itself in the promise's success branch, so a rules
    // rejection would leave the edited schedule on screen and never get here.
    cy.waitForNotification('Meeting times updated!')

    cy.get('[role="dialog"]').should('contain', "notify your student's parents")
    cy.contains('button', 'Close').click()

    readClassDoc().then((after: any) => {
      expect(after.meetingTimes, 'one session removed').to.have.length(
        before.meetingTimes.length - 1,
      )
      // The three per-session arrays have to stay the same length as each
      // other, or the feedback form's `classNumber - 1` indexing walks off one.
      expect(after.feedbackCompleted).to.have.length(after.meetingTimes.length)
      expect(after.classStatuses).to.have.length(after.meetingTimes.length)
      expect(after.instructorUid, 'still the owner’s class').to.equal(OWNER_UID)
    })
  })

  it('Test Case 13n: Co-Instructor - A Sub Request Is Filed For The Class And Credited To Them', () => {
    // Two things have to be true at once. The request is built from the
    // *class document*, so it goes on naming the class's instructor of record
    // whoever asks - a substitute is covering the class, and replies belong
    // with the person accountable for it. But it also records who asked, so
    // that a co-instructor is copied when a substitute signs up (see
    // /api/substitute) and can find the request they filed: a request id is
    // `${ownerUid}-${n}---${m}`, which contains the owner's uid and nobody
    // else's, so before this their own request was invisible to them.
    const notes = 'Sub needed: covering loops and lists, slides are in Drive.'
    grantCoInstructorAccess()
    signInAsCoInstructorAfterOrientation()
    ensureRequestableSessions(1)

    cy.contains('button', 'Request Sub').first().click()
    cy.get('[role="dialog"]').should('contain', 'Submit A Sub Request')
    cy.get('[role="dialog"]').find('input[type="text"]').type(notes)
    cy.get('[role="dialog"]')
      .find('input[type="number"]')
      .invoke('val')
      .then((raw) => {
        // The document id is `${classId}---${classNumber}`, so the number the
        // dialog prefilled from the session that was clicked is what makes it
        // findable.
        const classNumber = Number(raw)
        cy.contains('button', 'Confirm Request').click({ force: true })
        cy.waitForNotification('Sub request sent!')

        cy.getFirebaseAuthToken().then((authToken: string) => {
          cy.getFirestoreDoc(
            authToken,
            substituteRequestsCollection,
            subRequestDocId(SEEDED_CLASS_ID, classNumber),
          ).then((request: any) => {
            expect(request, 'sub request document').to.not.equal(null)
            expect(request.notes).to.equal(notes)
            expect(request.originalInstructorUid).to.equal(OWNER_UID)
            expect(
              request,
              'no address stored on the request',
            ).to.not.have.property('originalInstructorEmail')
            expect(request.requestedByUid, 'who asked').to.equal(COHOST_UID)

            // ...and it is theirs to manage: "Your Sub Requests" is keyed off
            // the same field, so the co-instructor can see it, edit it or
            // cancel it rather than having to ask the owner to.
            cy.contains('h2', 'Your Sub Requests', { timeout: 10000 })
              .parent()
              .should('contain', `${request.course} class #${classNumber}`)
          })
        })
      })
  })

  it('Test Case 13o: Co-Instructor - Reminders Copy The Rest Of The Teaching Staff', () => {
    // The cc list is every instructor on the class except whoever is sending,
    // so a reminder always tells the other people teaching it what the
    // students were told. It used to be the class's `otherInstructorUids`
    // alone - the owner's colleagues - which is right when the owner sends and
    // backwards when a co-instructor does: they cc'd themselves and copied the
    // primary on nothing.
    //
    // The sign-off is a separate question and deliberately still the class's
    // instructor of record: that is the name the class is listed under and the
    // one parents will recognise, whichever of its instructors pressed send.
    grantCoInstructorAccess()
    signInAsCoInstructorAfterOrientation()
    cy.captureConfirms().as('confirms')
    assertRosterVisible()

    cy.contains('button', 'Send Reminder').click()
    cy.waitForNotification('Reminder emails were sent!')
    cy.get('@confirms')
      .its(0)
      .should('contain', 'Send class reminder to all students?')

    // Reminders go out to the class roster, copying the primary
    // (resolved from the class's `instructorUid` to whatever address that
    // account holds now) and not the co-instructor who sent it.
    cy.verifyEmailSent(SEEDED_STUDENT_EMAIL, 'gbSTEM Class Reminder', {
      to: [SEEDED_STUDENT_EMAIL],
      cc: [OWNER_EMAIL],
      notCc: [COHOST_EMAIL],
    }).then((reminder: any) => {
      // Signed off with the class's instructor of record ("Demo"), not the
      // co-instructor who pressed the button.
      expect(reminder.html).to.contain('Demo')
      expect(reminder.html).to.not.contain('Cohost')
    })
  })

  it('Test Case 13p: Co-Instructor - Removing Themselves Gives The Class Up Entirely', () => {
    // The self-service counterpart to Test Case 13i. The mappings used to be
    // reconciled against *the signed-in user* as the class owner, which meant
    // a co-instructor removing themselves gave up their write access and then
    // had their own dashboard mapping added straight back - leaving them
    // looking at a class every save on which would be refused. Ownership for
    // that reconciliation comes from the class document now.
    grantCoInstructorAccess()
    cy.signedInSession('instructor', { email: COHOST_EMAIL })

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('select[name="course"]')
      .should('not.be.disabled')
      .and('not.have.value', '')

    cy.get(`[data-co-instructor="${COHOST_EMAIL}"]`)
      .contains('button', 'Remove')
      .click()
    cy.get(`[data-co-instructor="${COHOST_EMAIL}"]`).should('not.exist')
    cy.get('input[name="confirmation"]').check({ force: true })
    saveClassDetails()

    readClassDoc().then((after: any) => {
      expect(after.otherInstructorUids, 'write access given up').to.deep.equal(
        [],
      )
      // Leaving must not disturb whose class it is.
      expect(after.instructorUid).to.equal(OWNER_UID)
    })
  })

  it('Test Case 13q: Co-Instructor - A Revoked Co-Instructor’s Save Is Refused', () => {
    // Test Case 13i asserts the removal is written down; this asserts it is
    // *enforced*, by the server rather than by the UI. The state is a stale
    // tab: the co-instructor opened the form while still on the class, and
    // the owner took them off before they saved.
    grantCoInstructorAccess()
    cy.signedInSession('instructor', { email: COHOST_EMAIL })

    cy.contains('h2', 'Class Details')
      .closest('.rounded-xl')
      .within(() => {
        cy.contains('button', 'Edit class details').click()
      })
    cy.get('select[name="course"]')
      .should('not.be.disabled')
      .and('not.have.value', '')

    cy.task('mergeFirestoreDoc', {
      docPath: `${classesCollection}/${SEEDED_CLASS_ID}`,
      data: { otherInstructorUids: [] },
    })
    let before: any
    readClassDoc().then((data: any) => {
      expect(data, 'class document').to.not.equal(null)
      before = data
    })

    cy.fillInput('input[name="classCap"]', '29')
    cy.get('input[name="confirmation"]').check({ force: true })
    cy.get('button[type="submit"]').click()

    // The rejection has to be surfaced rather than swallowed: a save that
    // silently does nothing is how the ownership bug in 13j went unnoticed for
    // so long.
    cy.waitForNotification('not an instructor of that class', 'bg-red-200')
    readClassDoc().then((after: any) => {
      expect(after, 'nothing was written').to.deep.equal(before)
    })
  })
  it('Test Case 13r: Co-Instructor - Can Cancel The Request They Filed', () => {
    // The sharpest case for the document id, because a co-instructor's uid
    // appears nowhere in the class's id: cancelling used to delete
    // `${cohostUid}---${n}`, a document that has never existed, and report
    // success while the request stood. They could not withdraw a request for
    // cover they no longer needed - only the class's owner could.
    grantCoInstructorAccess()
    signInAsCoInstructorAfterOrientation()
    cy.captureConfirms().as('confirms')
    ensureRequestableSessions(1)

    fileSubRequest('Filed by the co-instructor, cancelling shortly.').then(
      (classNumber) => {
        const docPath = `${substituteRequestsCollection}/${subRequestDocId(SEEDED_CLASS_ID, classNumber)}`
        expectDocExists(docPath, true, 'the co-instructor’s request')

        subRequestRow(classNumber).within(() => {
          cy.get('button').last().click()
        })
        cy.waitForNotification('Sub request deleted!')

        expectDocExists(docPath, false, 'the request after cancelling it')
        expectDocExists(
          `${substituteRequestsCollection}/${subRequestDocId(COHOST_UID, classNumber)}`,
          false,
          'a phantom request keyed by the co-instructor’s uid',
        )
      },
    )
  })
})

/** The first open time on the interview calendar on show. */
function openCell(): Cypress.Chainable<JQuery<HTMLElement>> {
  return cy.contains('[data-cell]', 'Open').first()
}

/** `date`'s cell on the interview calendar, in the browser's own zone. */
function cellKeyOf(date: Date): string {
  return `${date.getDay()}:${date.getHours() * 60 + date.getMinutes()}`
}
