import { useEffect, useState } from 'react'
import type { ServerConfig } from '../../shared/protocol.ts'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

export const isLocalhost = (url: string) => LOCAL_HOSTS.has(new URL(url).hostname)

/**
 * Base URL other players should open. Priority:
 * 1. PUBLIC_URL from the server (tunnel / deployment) – works from any network
 * 2. If this page was opened via localhost: the server's LAN IP – works on the same Wi-Fi
 * 3. Whatever address this page was opened with
 */
function resolveBaseUrl(config: ServerConfig | null): string {
  if (config?.publicUrl) return config.publicUrl
  if (config?.lanAddress && isLocalhost(location.href)) {
    return `${location.protocol}//${config.lanAddress}${location.port ? `:${location.port}` : ''}`
  }
  return location.origin
}

export function useJoinUrl(roomCode: string): string {
  const [config, setConfig] = useState<ServerConfig | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('/api/config')
      .then((res) => res.json() as Promise<ServerConfig>)
      .then((c) => {
        if (!cancelled) setConfig(c)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  return `${resolveBaseUrl(config)}/?room=${encodeURIComponent(roomCode)}`
}
