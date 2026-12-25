import { expect, it, vi } from 'vitest'
import { startStartupHeartbeat, STARTUP_HEARTBEAT_INTERVAL_MS } from '../src/startup-heartbeat.ts'

it('publishes liveness until the startup owner stops the interval', () => {
  vi.useFakeTimers()
  const send = vi.fn()
  const stop = startStartupHeartbeat(send)
  try {
    vi.advanceTimersByTime(STARTUP_HEARTBEAT_INTERVAL_MS - 1)
    expect(send).not.toHaveBeenCalled()
    vi.advanceTimersByTime(STARTUP_HEARTBEAT_INTERVAL_MS + 1)
    expect(send).toHaveBeenCalledTimes(2)
    stop()
    vi.advanceTimersByTime(STARTUP_HEARTBEAT_INTERVAL_MS * 2)
    expect(send).toHaveBeenCalledTimes(2)
  } finally {
    stop()
    vi.useRealTimers()
  }
})
