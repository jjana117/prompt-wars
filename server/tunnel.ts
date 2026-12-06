// Opens a free Cloudflare Quick Tunnel (no account needed), so phones on any network can reach this computer.
// The cloudflared tool is downloaded automatically the first time.

import { Resolver } from 'node:dns/promises'
import { existsSync } from 'node:fs'
import { bin, install, Tunnel } from 'cloudflared'

const CONNECT_TIMEOUT_MS = 60_000

export interface OpenTunnel {
  /** Public HTTPS address, e.g. https://random-words.trycloudflare.com */
  readonly url: string
  readonly stop: () => void
}

/** Starts a tunnel to the given local port and resolves once it accepts connections. */
export async function openTunnel(port: number): Promise<OpenTunnel> {
  if (!existsSync(bin)) {
    console.log('[tunnel] Downloading the Cloudflare tunnel tool (only needed the first time)…')
    await install(bin)
  }

  console.log('[tunnel] Opening a tunnel so players on any network can join (takes a few seconds)…')
  const tunnel = Tunnel.quick(`http://localhost:${port}`)
  const stop = () => tunnel.stop()
  // Don't leave cloudflared running when the server stops: Ctrl+C (SIGINT), closing the window (SIGHUP), or a stop request.
  process.once('exit', stop)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => {
      stop()
      process.exit(0)
    })
  }

  try {
    // cloudflared prints the address first, then reports when the connection to Cloudflare is up.
    const url = await new Promise<string>((resolve, reject) => {
      let address: string | undefined
      let connected = false
      const fail = (error: Error) => {
        clearTimeout(timer)
        reject(error)
      }
      const timer = setTimeout(() => fail(new Error('the tunnel did not connect within a minute')), CONNECT_TIMEOUT_MS)
      const finish = () => {
        if (!address || !connected) return
        clearTimeout(timer)
        resolve(address)
      }
      tunnel.once('url', (value) => {
        address = value
        finish()
      })
      tunnel.once('connected', () => {
        connected = true
        finish()
      })
      tunnel.once('error', fail)
      tunnel.once('exit', (code) => fail(new Error(`cloudflared stopped (exit code ${code})`)))
    })
    await waitUntilReachable(url)
    return { url, stop }
  } catch (error) {
    stop()
    throw error
  }
}

/**
 * A new tunnel address takes a few seconds to appear in DNS. Asking the computer's own resolver too early makes it
 * remember "no such address" for minutes (so the browser shows an error), so first ask public DNS servers directly,
 * and only then check that the game answers through the tunnel.
 */
async function waitUntilReachable(url: string) {
  const { hostname } = new URL(url)
  const publicDns = new Resolver()
  publicDns.setServers(['1.1.1.1', '8.8.8.8'])
  const deadline = Date.now() + CONNECT_TIMEOUT_MS
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

  while (!(await publicDns.resolve4(hostname).then(() => true, () => false))) {
    if (Date.now() > deadline) throw new Error('the tunnel address never appeared in DNS')
    await sleep(1000)
  }
  while (!(await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(5000) }).then((res) => res.ok, () => false))) {
    if (Date.now() > deadline) throw new Error('the game does not answer through the tunnel')
    await sleep(1000)
  }
}
