declare namespace Cypress {
  interface Chainable<_Subject = any> {
    loadSignupPage(): Chainable<any>
    signedInSession(
      role: 'admin' | 'instructor' | 'reviewer' | 'student',
      options?: {
        email?: string
        initialPage?: string
      },
    ): Chainable<any>
    signOutViaUi(): Chainable<any>
    expectCspViolation(pattern: RegExp): Chainable<void>
    cspViolations(): Chainable<string[]>
    fillInput(selector: string, text: string): Chainable<any>
    selectComboboxOption(
      selector: string,
      text: string,
      options?: Partial<Cypress.Timeoutable>,
    ): Chainable<any>
    waitForHydration(): Chainable<any>
    waitForFormHydration(selector?: string): Chainable<any>
    parseCopiedEmails(clipboardText: string): Chainable<string[]>
    getLatestOobLink(
      email: string,
      requestType: 'VERIFY_EMAIL' | 'PASSWORD_RESET',
    ): Chainable<string>
    getChangeEmailLink(newEmail: string): Chainable<string>
    clearTestEmails(): Chainable<any>
    verifyEmailSent(
      email: string,
      subjectSubstring: string,
      expected?: {
        to?: string[]
        cc?: string[]
        notCc?: string[]
        from?: string
        replyTo?: string
      },
    ): Chainable<any>
    waitForNotification(
      text: string,
      colorClass?: string,
      timeoutMs?: number,
    ): Chainable<any>
    getFirebaseAuthToken(): Chainable<string>
    getFirestoreUserId(authToken: string, email: string): Chainable<string>
    getFirestoreDoc(
      authToken: string,
      collection: string,
      docId: string,
    ): Chainable<any>
    setFirestoreDoc(
      authToken: string,
      collection: string,
      docId: string,
      data: any,
    ): Chainable<any>
    captureConfirms(answer?: boolean): Chainable<string[]>
  }
}
