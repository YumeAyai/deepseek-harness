/** Real owner and Host processes: even a blocked Host loses its lifetime pipe on owner death. */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { describe, expect, it, onTestFinished } from 'vitest'

const GUARD = new URL('../src/parent-lifetime.ts', import.meta.url).href
const WORKER = new URL('../src/parent-lifetime-worker.ts', import.meta.url).href
const GRACE_MS = 250

const OWNER = `
import { spawn } from 'node:child_process'
const host = spawn(process.execPath, [process.argv[2]], {
  stdio: ['ignore', 'inherit', 'inherit', 'ipc', 'pipe'],
})
host.on('message', message => process.send(message))
host.on('exit', code => process.exit(code ?? 1))
process.on('message', message => host.send(message))
`

function launch(mode: 'blocked' | 'graceful' | 'healthy') {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-parent-lifetime-'))
  const marker = join(dir, 'graceful')
  const blocked = join(dir, 'blocking')
  const host = `
import { startParentLifetimeGuard } from ${JSON.stringify(GUARD)}
import { writeFileSync } from 'node:fs'
await startParentLifetimeGuard(new URL(${JSON.stringify(WORKER)}), ${GRACE_MS})
const mode = ${JSON.stringify(mode)}
if (mode === 'graceful') process.once('disconnect', () => {
  writeFileSync(${JSON.stringify(marker)}, 'clean')
  process.exit(0)
})
process.on('message', message => {
  if (message === 'ping') process.send('pong')
  if (message === 'stop') process.exit(0)
})
process.send({ pid: process.pid }, () => {
  if (mode === 'blocked') {
    writeFileSync(${JSON.stringify(blocked)}, 'blocking')
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)
  }
})
`
  const ownerPath = join(dir, 'owner.mjs')
  const hostPath = join(dir, 'host.mjs')
  writeFileSync(ownerPath, OWNER)
  writeFileSync(hostPath, host)
  const owner = spawn(process.execPath, [ownerPath, hostPath], {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  let closed = false
  let hostPid: number | undefined
  // The fixture Host inherits stdout/stderr from the owner. The owner's close
  // event thus also requires the Host to close its inherited output handles.
  const close = once(owner, 'close').then((result) => { closed = true; return result })
  const armed = Promise.race([once(owner, 'message').then(([message]: unknown[]) => {
    if (typeof message !== 'object' || message === null || !('pid' in message) || typeof message.pid !== 'number') {
      throw new Error('Test Host did not report a PID')
    }
    hostPid = message.pid
  }), close.then(() => { throw new Error('Owner closed before Host armed') })])
  owner.stdout?.resume()
  owner.stderr?.resume()
  onTestFinished(async () => {
    if (!closed) {
      // Only kill the owned test child while its inherited output handles remain open.
      if (hostPid !== undefined) {
        try { process.kill(hostPid, 'SIGKILL') } catch { /* already exited */ }
      }
      if (owner.exitCode === null && owner.signalCode === null) owner.kill('SIGKILL')
      await close
    }
    rmSync(dir, { recursive: true, force: true })
  })
  return { owner, armed, close, marker, blocked }
}

describe.skipIf(process.platform !== 'linux' && process.platform !== 'darwin')('Desktop parent lifetime pipe', () => {
  it('terminates a blocked Host after its owner is force-killed', async () => {
    const { owner, armed, close, blocked } = launch('blocked')
    await armed
    await expect.poll(() => existsSync(blocked)).toBe(true)
    expect(owner.kill('SIGKILL')).toBe(true)
    expect(await close).toEqual([null, 'SIGKILL'])
  }, 10_000)

  it('allows existing cooperative disconnect cleanup before the deadline', async () => {
    const { owner, armed, close, marker } = launch('graceful')
    await armed
    expect(owner.kill('SIGKILL')).toBe(true)
    await close
    expect(existsSync(marker)).toBe(true)
  }, 10_000)

  it('does not terminate a live owner and Host after the grace period', async () => {
    const { owner, armed, close } = launch('healthy')
    await armed
    await delay(GRACE_MS * 2)
    const reply = once(owner, 'message')
    owner.send('ping')
    expect((await reply)[0]).toBe('pong')
    owner.send('stop')
    expect(await close).toEqual([0, null])
  }, 10_000)
})
