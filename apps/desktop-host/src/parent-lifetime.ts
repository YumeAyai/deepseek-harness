/** Process-wide orphan containment, independent of the main Host event loop. */
import { Worker } from 'node:worker_threads'

/** Allow the existing IPC-disconnect handler to shut down gracefully first. */
export const ORPHAN_HOST_GRACE_MS = 10_000

/**
 * Arm the dedicated inherited pipe before loading plugins. Its peer is owned by
 * Desktop Main, not by a process identified through a reusable PID.
 * @param entry - Packaged worker entry (injectable by isolated process tests).
 * @param graceMs - Time reserved for the existing graceful shutdown.
 */
export async function startParentLifetimeGuard(
  entry = new URL('./parent-lifetime-worker.js', import.meta.url),
  graceMs = ORPHAN_HOST_GRACE_MS,
): Promise<void> {
  const worker = new Worker(entry, { workerData: { graceMs } })
  await new Promise<void>((resolve, reject) => {
    let armed = false
    worker.once('message', (message: unknown) => {
      if (message !== 'armed') {
        void worker.terminate()
        reject(new Error('Desktop parent lifetime guard did not arm'))
        return
      }
      armed = true
      worker.unref()
      resolve()
    })
    worker.on('error', (error) => {
      if (!armed) reject(error)
      else console.error('Desktop parent lifetime guard failed', error)
    })
    worker.once('exit', () => {
      if (!armed) reject(new Error('Desktop parent lifetime guard exited before arming'))
    })
  })
}
