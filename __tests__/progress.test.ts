import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import progress from '../src/lib/client/progress'
import nProgress from 'nprogress'

vi.mock('nprogress', () => ({
  default: {
    configure: vi.fn(),
    start: vi.fn(),
    done: vi.fn(),
  },
}))

describe('progress', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('configures and starts progress bar after delay', () => {
    progress.start()
    expect(nProgress.configure).toHaveBeenCalledWith({ showSpinner: false })

    // progress bar should not start immediately
    expect(nProgress.start).not.toHaveBeenCalled()

    // fast-forward time
    vi.advanceTimersByTime(120)
    expect(nProgress.start).toHaveBeenCalled()
  })

  it('completes the progress bar and clears timeout', () => {
    progress.start()
    progress.done()

    expect(nProgress.done).toHaveBeenCalled()

    // fast-forward time, nProgress.start should not be called since timeout was cleared
    vi.advanceTimersByTime(120)
    expect(nProgress.start).not.toHaveBeenCalled()
  })
})
