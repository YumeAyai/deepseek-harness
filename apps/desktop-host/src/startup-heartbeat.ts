/** Report event-loop liveness while the Desktop Host is starting. */

export const STARTUP_HEARTBEAT_INTERVAL_MS = 5_000

/**
 * @param send - Publish a heartbeat over the owned parent IPC channel.
 * @returns Stop publishing; startup owns the interval until readiness or failure.
 */
export function startStartupHeartbeat(send: () => void): () => void {
  const timer = setInterval(send, STARTUP_HEARTBEAT_INTERVAL_MS)
  timer.unref()
  return () => { clearInterval(timer) }
}
