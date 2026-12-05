import { z } from 'zod'

// Zod compiles object parsers with `new Function` when it can, probing for
// that on the first parse. Our Content-Security-Policy forbids eval, so the
// probe alone is reported as a violation (and fails every Cypress test that
// parses anything). Jitless skips both the probe and the compiling. This file
// loads before any page, so it is set before the first parse.
z.config({ jitless: true })
