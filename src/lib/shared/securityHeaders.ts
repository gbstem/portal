import type { sveltekit } from '@sveltejs/kit/vite'

type CspDirectives = NonNullable<
  NonNullable<NonNullable<Parameters<typeof sveltekit>[0]>['csp']>['directives']
>

/**
 * Security response headers. SvelteKit builds the Content-Security-Policy from `cspDirectives`
 * (vite.config.js), adding a fresh nonce for its own scripts to every page it renders;
 * hooks.server.ts sets the other headers.
 *
 * - default-src 'none' denies anything not listed below (frames, media, objects, workers…).
 * - Only nonced scripts run; 'strict-dynamic' lets them load SvelteKit's other chunks. An
 *   injected <script>, inline event handler or javascript: URL is blocked.
 * - style-src allows inline styles on purpose: locking them down would be hard for student
 *   maintainers to keep working.
 * - connect-src lists the Firebase services the browser talks to, plus the local emulators in
 *   development.
 * - Adding a third-party script, font, image, frame or API means listing it here, or the browser
 *   blocks it and logs why in its console.
 */
export function cspDirectives(isDev: boolean) {
  const emulators = [
    'http://127.0.0.1:8080',
    'http://127.0.0.1:9099',
    'http://127.0.0.1:9199',
  ] as const
  return {
    'default-src': ['none'],
    'script-src': ['self', 'strict-dynamic'],
    'style-src': ['self', 'unsafe-inline'],
    'img-src': ['self', 'data:'],
    'font-src': ['self'],
    'connect-src': [
      'self',
      'https://identitytoolkit.googleapis.com',
      'https://securetoken.googleapis.com',
      'https://firestore.googleapis.com',
      ...(isDev ? emulators : []),
    ],
    'base-uri': ['none'],
    'form-action': ['self'],
    'frame-ancestors': ['none'],
  } satisfies CspDirectives
}

/**
 * Browser features denied to the page and to any frame (`=()`), except where our own pages use
 * one (`=(self)`). The list is every feature Chrome 158 knows about
 * (document.featurePolicy.features()), leaving out client hints (ch-*), aria-notify and
 * focus-without-user-activation, which are harmless or help accessibility and autofocus.
 * Firefox and Safari ignore most of this header.
 */
export const PERMISSIONS_POLICY = [
  // Sensors, capture and location
  'camera=()',
  'microphone=()',
  'geolocation=()',
  'display-capture=()',
  'captured-surface-control=()',
  'speaker-selection=()',
  'accelerometer=()',
  'gyroscope=()',
  'magnetometer=()',
  'compute-pressure=()',
  'idle-detection=()',
  // Local network probing (local-network-access is the name Chrome used before the split)
  'local-network=()',
  'loopback-network=()',
  'local-network-access=()',
  // Hardware
  'usb=()',
  'serial=()',
  'hid=()',
  'midi=()',
  'gamepad=()',
  'xr-spatial-tracking=()',
  'screen-wake-lock=()',
  'window-management=()',
  'local-fonts=()',
  'keyboard-map=()',
  // Credentials and payments
  'payment=()',
  'otp-credentials=()',
  'identity-credentials-get=()',
  'digital-credentials-get=()',
  'digital-credentials-create=()',
  'publickey-credentials-get=()',
  'publickey-credentials-create=()',
  'storage-access=()',
  // Media and playback
  'fullscreen=()',
  'autoplay=()',
  'picture-in-picture=()',
  'encrypted-media=()',
  'media-playback-while-not-visible=()',
  'on-device-speech-recognition=()',
  // Clipboard API. The copy buttons need to write.
  'clipboard-read=()',
  'clipboard-write=(self)',
  // Built-in AI
  'language-model=()',
  'language-detector=()',
  'summarizer=()',
  'translator=()',
  // Ads and tracking
  'browsing-topics=()',
  'interest-cohort=()',
  'private-state-token-issuance=()',
  'private-state-token-redemption=()',
  // Legacy or background behaviour nothing here relies on. Don't add unload=(): Cypress relies on
  // the unload event and hangs without it.
  'sync-xhr=()',
  'deferred-fetch=()',
  'deferred-fetch-minimal=()',
  'web-app-installation=()',
  'cross-origin-isolated=()',
].join(', ')

export function setSecurityHeaders(headers: Headers) {
  headers.set('Permissions-Policy', PERMISSIONS_POLICY)
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  headers.set('X-Content-Type-Options', 'nosniff')
}
