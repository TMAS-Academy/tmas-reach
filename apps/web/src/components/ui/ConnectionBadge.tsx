import { useCallback, useEffect, useState } from 'react'
import { apiClient, type ApiClient, type HealthCheckResult } from '../../lib/apiClient'
import { Cloud, HardDrive, RefreshCw, WifiOff } from 'lucide-react'

interface ConnectionBadgeProps {
  client?: ApiClient
  onRefresh?: () => void
}

export function ConnectionBadge({ client = apiClient, onRefresh }: ConnectionBadgeProps) {
  const configured = client.isConfigured()
  const [status, setStatus] = useState<'checking' | 'connected' | 'local' | 'fallback'>(
    configured ? 'checking' : 'local'
  )
  const [detail, setDetail] = useState<string>(
    configured
      ? 'Checking API health...'
      : 'Local browser mode (set VITE_API_BASE_URL for live API)'
  )

  const probe = useCallback(async () => {
    if (!client.isConfigured()) {
      setStatus('local')
      setDetail('Local browser mode (set VITE_API_BASE_URL for live API)')
      return
    }
    setStatus('checking')
    const res: HealthCheckResult = await client.checkHealth()
    if (res.ok) {
      setStatus('connected')
      setDetail(
        `API connected (${client.getBaseUrl()})${res.latencyMs !== undefined ? ` · ${res.latencyMs}ms` : ''}`
      )
      onRefresh?.()
    } else {
      setStatus('fallback')
      setDetail(`API offline (${res.error || 'unreachable'}) · using local storage`)
    }
  }, [client, onRefresh])

  useEffect(() => {
    if (!configured) return
    let active = true
    void client.checkHealth().then((res) => {
      if (!active) return
      if (res.ok) {
        setStatus('connected')
        setDetail(
          `API connected (${client.getBaseUrl()})${res.latencyMs !== undefined ? ` · ${res.latencyMs}ms` : ''}`
        )
      } else {
        setStatus('fallback')
        setDetail(`API offline (${res.error || 'unreachable'}) · using local storage`)
      }
    })
    return () => {
      active = false
    }
  }, [client, configured])

  const badgeBase =
    'inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors'

  if (status === 'local') {
    return (
      <span
        title={detail}
        className={`${badgeBase} border-slate-200 bg-slate-100/80 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400`}
      >
        <HardDrive className="h-3 w-3 shrink-0 text-slate-500 dark:text-slate-400" />
        <span className="hidden sm:inline">Local mode</span>
      </span>
    )
  }

  if (status === 'connected') {
    return (
      <button
        type="button"
        onClick={() => void probe()}
        title={`${detail} · Click to re-check`}
        className={`${badgeBase} border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70`}
      >
        <Cloud className="h-3 w-3 shrink-0" />
        <span className="hidden sm:inline">API online</span>
      </button>
    )
  }

  if (status === 'checking') {
    return (
      <span
        title={detail}
        className={`${badgeBase} border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400`}
      >
        <RefreshCw className="h-3 w-3 shrink-0 animate-spin" />
        <span className="hidden sm:inline">Checking</span>
      </span>
    )
  }

  return (
    <button
      type="button"
      onClick={() => void probe()}
      title={`${detail} · Click to retry`}
      className={`${badgeBase} border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70`}
    >
      <WifiOff className="h-3 w-3 shrink-0" />
      <span className="hidden sm:inline">Local fallback</span>
    </button>
  )
}
