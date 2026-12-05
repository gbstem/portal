// Import commands.js using ES2015 syntax:
import './commands'

import installLogsCollector from 'cypress-terminal-report/src/installLogsCollector'
installLogsCollector()

Cypress.on('uncaught:exception', (err) => {
  // Ignore connection drops/failures from Firebase/Firestore emulator
  if (
    err.name === 'FirebaseError' ||
    err.message.includes('Connection failed') ||
    err.message.includes('FirebaseError') ||
    err.message.includes('FIRESTORE') ||
    err.message.includes('Null value error') ||
    err.message.includes('client is offline') ||
    err.message.includes('Failed to fetch')
  ) {
    return false
  }
  // Let other uncaught exceptions fail the test
})

before(() => {
  // Ensure we're testing against an emulator, not the live site.
  const firestoreHost = Cypress.expose('FIRESTORE_EMULATOR_HOST')
  if (!firestoreHost) {
    throw new Error(
      'Cypress tests use an emulator, but FIRESTORE_EMULATOR_HOST is not defined in your environment',
    )
  }

  // Restore the emulator database to the seed state to ensure tests are
  // deterministic. This assumes the admin repository is checked out in a
  // parallel directory - see the `seed` task in cypress.config.ts.
  cy.task('seed', undefined, { timeout: 120000 })
  cy.clearTestEmails()
})

// Every test fails if the Content-Security-Policy blocks anything a page tries to load or run.
// A test that provokes a violation on purpose calls cy.expectCspViolation. Specs must not import
// this file: each is bundled separately, so they would get their own copy of these lists.
const cspViolations: string[] = []
const expectedCspViolations: RegExp[] = []

Cypress.Commands.add('expectCspViolation', (pattern: RegExp) => {
  cy.then(() => expectedCspViolations.push(pattern))
})

Cypress.Commands.add('cspViolations', () =>
  cy.wrap(cspViolations, { log: false }),
)

Cypress.on('window:before:load', (win) => {
  win.document.addEventListener('securitypolicyviolation', (e) => {
    cspViolations.push(
      `${e.effectiveDirective} blocked ${e.blockedURI || 'inline'} on ${e.documentURI}`,
    )
  })
})

beforeEach(() => {
  cspViolations.length = 0
  expectedCspViolations.length = 0
})

afterEach(() => {
  cy.wrap(null, { log: false }).then(() => {
    const unexpected = cspViolations.filter(
      (v) => !expectedCspViolations.some((p) => p.test(v)),
    )
    expect(unexpected, 'Content-Security-Policy violations').to.deep.equal([])
  })
})
