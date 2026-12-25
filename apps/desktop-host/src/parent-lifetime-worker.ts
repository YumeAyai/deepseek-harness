/** Private POSIX parent-lifetime worker: pipe EOF does not require Host JavaScript to run. */
import { Socket } from 'node:net'
import { parentPort, workerData } from 'node:worker_threads'

const { graceMs } = workerData as { graceMs: number }
// Desktop Main holds the peer end for this exact child lifetime.
const pipe = new Socket({ fd: 4, readable: true, writable: false })
let ownerLost = false
const onOwnerLost = (): void => {
  if (ownerLost) return
  ownerLost = true
  // Existing IPC-disconnect handling has first chance at cooperative shutdown.
  // Signal only our own process; never infer another process's ownership from a PID or lock file.
  setTimeout(() => { process.kill(process.pid, 'SIGKILL') }, graceMs)
}
pipe.once('end', onOwnerLost)
pipe.once('error', onOwnerLost)
pipe.once('close', onOwnerLost)
pipe.resume()
parentPort?.postMessage('armed')
