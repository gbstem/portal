// Implements TEST_PLAN.md: security response headers. cypress/support/e2e.ts also fails any test
// in the suite that triggers a Content-Security-Policy violation.

describe('Security headers', () => {
  it('sends the policy and the other headers on a page', () => {
    cy.request('/signin').then(({ headers, body }) => {
      const policy = String(headers['content-security-policy'])
      expect(policy).to.contain("default-src 'none'")
      expect(policy).to.contain("frame-ancestors 'none'")
      // Only portal adds this, in vite.config.js.
      expect(policy).to.contain('https://firebasestorage.googleapis.com')
      const nonce = /'nonce-([^']+)'/.exec(policy)![1]
      const scripts = String(body).match(/<script\b[^>]*>/g)!
      for (const script of scripts) {
        expect(script).to.contain(`nonce="${nonce}"`)
      }
      expect(headers['permissions-policy']).to.contain('camera=()')
      expect(headers['referrer-policy']).to.equal(
        'strict-origin-when-cross-origin',
      )
      expect(headers['x-content-type-options']).to.equal('nosniff')
    })
  })

  it('blocks an injected inline event handler', () => {
    // Chrome can report the blocked handler more than once, and at any time after this.
    cy.expectCspViolation(/^script-src-attr /)
    cy.visit('/signin')
    cy.waitForHydration()
    cy.window().then((win) => {
      const img = win.document.createElement('img')
      img.setAttribute('onerror', 'window.__injected = true')
      img.src = '/does-not-exist.png'
      win.document.body.appendChild(img)
    })
    cy.cspViolations().should((violations) => {
      expect(violations.join()).to.contain('script-src-attr')
    })
    cy.window().should('not.have.property', '__injected')
  })
})
