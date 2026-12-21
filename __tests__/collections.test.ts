import { describe, it, expect } from 'vitest'
import coursesFile from '../src/lib/data/courses.json'
import * as optionLists from '../src/lib/data/index'
import { gbstemMidnight } from '../src/lib/shared/gbstemTime'
import {
  applicationsCollection,
  classesCollection,
  currentSemester,
  decisionsCollection,
  emptySemesterDates,
  instructorFeedbackCollection,
  interviewCollection,
  maxChildrenPerAccount,
  registrationsCollection,
  semesterCollectionPath,
  semesterDates,
  studentFeedbackCollection,
  substituteRequestsCollection,
  interviewAvailabilityCollection,
  withSemester,
} from '../src/lib/data/collections'
import { isAllowedMeetingLink } from '../src/lib/helpers/meetingLink'

describe('collections.ts', () => {
  // Guards the assumption the rest of this file's assertions are built on: that
  // currentSemester is a `{Spring,Fall}{2-digit year}` id (e.g. "Spring26"), not some other
  // format. Assertions below are parameterized off currentSemester (rather than hardcoding
  // e.g. "Spring26") so they don't need editing every time a new semester rolls in — this
  // check is what keeps that parameterization honest instead of silently matching anything.
  it('currentSemester matches the expected (Spring|Fall)\\d\\d format', () => {
    expect(currentSemester).toMatch(/^(Spring|Fall)\d\d$/)
  })

  it('exports semester-scoped subcollection paths for the current semester', () => {
    expect(applicationsCollection).toBe(
      `semesters/${currentSemester}/applications`,
    )
    expect(classesCollection).toBe(`semesters/${currentSemester}/classes`)
    expect(decisionsCollection).toBe(`semesters/${currentSemester}/decisions`)
    expect(instructorFeedbackCollection).toBe(
      `semesters/${currentSemester}/instructorFeedback`,
    )
    expect(interviewCollection).toBe(
      `semesters/${currentSemester}/instructorInterviewTimes`,
    )
    expect(registrationsCollection).toBe(
      `semesters/${currentSemester}/registrations`,
    )
    expect(studentFeedbackCollection).toBe(
      `semesters/${currentSemester}/classFeedback`,
    )
    expect(interviewAvailabilityCollection).toBe(
      `semesters/${currentSemester}/interviewAvailability`,
    )
    expect(substituteRequestsCollection).toBe(
      `semesters/${currentSemester}/subRequests`,
    )
  })

  it('leaves constants unchanged', () => {
    expect(maxChildrenPerAccount).toBe(5)
  })

  // semesterDates.json is hand-edited each semester rollover (copied from the admin repo's
  // copy - no more Firestore document, see admin/README.md's "Adding a New Semester"), so
  // it's worth validating its shape here rather than only discovering a typo/wrong-year/
  // out-of-sync-with-admin mistake at runtime.
  describe('semesterDates', () => {
    const expectedYear = currentSemester.match(/\d\d$/)?.[0] as string

    it('has exactly the expected fields', () => {
      expect(Object.keys(semesterDates).sort()).toEqual(
        [
          'classesEnd',
          'classesStart',
          'instructorOrientation',
          'instructorOrientationLink',
          'instructorOrientationTime',
          'interviewsEnd',
          'interviewsStart',
          'newInstructorAppsDue',
          'newInstructorAppsOpen',
          'parentOrientation',
          'registrationsDue',
          'registrationsOpen',
          'returningInstructorAppsDue',
          'returningInstructorAppsOpen',
          'studentOrientation',
        ].sort(),
      )
    })

    // Object.entries() on a plain (non-index-signature) object type falls back to a
    // less-precise overload that types values as `unknown` - cast once here rather than at
    // every destructured usage below.
    const semesterDateEntries = (
      Object.entries(semesterDates) as Array<[string, string]>
    ).filter(
      ([field]) =>
        field !== 'instructorOrientationLink' &&
        field !== 'instructorOrientationTime',
    )

    it.each(semesterDateEntries)(
      '%s is a valid MM/DD/YY date whose year matches currentSemester',
      (_field, value) => {
        expect(value).toMatch(/^\d{2}\/\d{2}\/\d{2}$/)
        expect(new Date(value).toString()).not.toBe('Invalid Date')
        expect(value.slice(-2)).toBe(expectedYear)
      },
    )

    // The interview window replaced reading instructorOrientation as the
    // last day to interview; a window that ends before it starts would
    // offer applicants no slot at all.
    it('interviewsStart is on or before interviewsEnd', () => {
      expect(
        gbstemMidnight(semesterDates.interviewsStart).getTime(),
      ).toBeLessThanOrEqual(
        gbstemMidnight(semesterDates.interviewsEnd).getTime(),
      )
    })

    it('instructorOrientationLink is an allowed meeting link', () => {
      expect(semesterDates.instructorOrientationLink).toMatch(/^https:\/\//)
      expect(
        () => new URL(semesterDates.instructorOrientationLink),
      ).not.toThrow()
      expect(
        isAllowedMeetingLink(semesterDates.instructorOrientationLink),
      ).toBe(true)
    })

    // Bare `HH:mm`, like `classTimes` elsewhere in this codebase - no zone of
    // its own. `formatDateInGbstemTime` combines it with `instructorOrientation`
    // and anchors the result to `GBSTEM_TIME_ZONE`.
    it('instructorOrientationTime is a valid 24-hour HH:mm time', () => {
      expect(semesterDates.instructorOrientationTime).toMatch(
        /^([01]\d|2[0-3]):[0-5]\d$/,
      )
    })
  })

  // Guards the bug this is meant to prevent: ApplyForm.svelte and
  // RegistrationForm.svelte used to hand-maintain their own copy of this
  // field list as a literal default, which drifted out of step with
  // semesterDates.json until Cypress caught it - not a unit test or a type error.
  // Both forms now default to this export instead, so a key mismatch here
  // is a key mismatch in every place that matters.
  describe('emptySemesterDates', () => {
    it('has exactly the same fields as semesterDates', () => {
      expect(Object.keys(emptySemesterDates).sort()).toEqual(
        Object.keys(semesterDates).sort(),
      )
    })

    it('blanks every field to an empty string', () => {
      expect(Object.values(emptySemesterDates)).toEqual(
        Object.keys(emptySemesterDates).map(() => ''),
      )
    })
  })

  describe('semesterCollectionPath', () => {
    it('builds a semesters/{semesterId}/{name} path', () => {
      expect(semesterCollectionPath('Fall25', 'registrations')).toBe(
        'semesters/Fall25/registrations',
      )
    })
  })

  describe('withSemester', () => {
    it('stamps the current semester', () => {
      expect(withSemester({ foo: 'bar' })).toEqual({
        foo: 'bar',
        semester: currentSemester,
      })
    })

    it('does not mutate the original object', () => {
      const original = { foo: 'bar' }
      withSemester(original)
      expect(original).toEqual({ foo: 'bar' })
    })
  })
})

// The forms render these lists in keyed {#each} blocks by `name`, and store
// the name as the chosen value, so a repeated name crashes the form
// (each_key_duplicate) and makes two choices indistinguishable.
describe('option lists have unique names', () => {
  const lists: Record<string, { name: string }[]> = optionLists
  const duplicates = (names: string[]) =>
    names.filter((name, i) => names.indexOf(name) !== i)

  it.each(Object.keys(lists))('%s', (key) => {
    expect(duplicates(lists[key].map((item) => item.name))).toEqual([])
  })

  // `coursesJson` is the current half only; the other half becomes current at
  // rollover, so it is checked too.
  it.each(['fall', 'spring'])('courses.json, %s half', (half) => {
    const names = (coursesFile as { name: string; semester: string }[])
      .filter((course) => course.semester === half)
      .map((course) => course.name)
    expect(names.length).toBeGreaterThan(0)
    expect(duplicates(names)).toEqual([])
  })
})
