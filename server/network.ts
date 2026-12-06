import { networkInterfaces } from 'node:os'

const VIRTUAL_ADAPTER = /vEthernet|virtual|vmware|vbox|docker|wsl|hyper-v|tailscale|zerotier|loopback/i

/**
 * Best guess at this machine's local-network IPv4 address (what phones on the same Wi-Fi can reach).
 * Override with the LAN_HOST env variable if it picks the wrong adapter.
 */
export function getLanAddress(): string | null {
  if (process.env.LAN_HOST) return process.env.LAN_HOST
  const candidates: { name: string; address: string }[] = []
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    for (const a of addresses ?? []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) {
        candidates.push({ name, address: a.address })
      }
    }
  }
  const score = ({ name, address }: { name: string; address: string }) =>
    (VIRTUAL_ADAPTER.test(name) ? 0 : 10) +
    (address.startsWith('192.168.') ? 3 : address.startsWith('10.') ? 2 : address.startsWith('172.') ? 1 : 0)
  candidates.sort((a, b) => score(b) - score(a))
  return candidates[0]?.address ?? null
}

/** Address of the tunnel the server opened itself (see server/tunnel.ts), used when PUBLIC_URL isn't set. */
let tunnelUrl: string | null = null

export function setTunnelUrl(url: string | null) {
  tunnelUrl = url
}

/** The address players on other networks should use: PUBLIC_URL, else the tunnel, without a trailing slash. */
export function getPublicUrl(): string | null {
  const raw = process.env.PUBLIC_URL?.trim() || tunnelUrl
  if (!raw) return null
  try {
    const url = new URL(raw)
    return url.origin + url.pathname.replace(/\/+$/, '')
  } catch {
    console.warn(`[server] Ignoring invalid PUBLIC_URL: ${raw}`)
    return null
  }
}
