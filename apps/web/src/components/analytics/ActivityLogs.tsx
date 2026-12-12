import { useMemo, useState } from 'react'
import type { ActivityLog } from '../../types'
import { History, Shield, Database, Mail, User, Search, Download, X } from 'lucide-react'

interface ActivityLogsProps {
  logs: ActivityLog[]
}

const PAGE_SIZE = 15

function escapeCsvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`
}

function formatMetadataEntries(metadata?: Record<string, unknown>): [string, string][] {
  if (!metadata) return []
  return Object.entries(metadata)
    .filter(([, val]) => val !== undefined && val !== null && val !== '')
    .map(([key, val]) => [
      key.replace(/_/g, ' '),
      typeof val === 'object' ? JSON.stringify(val) : String(val),
    ])
}

export function ActivityLogs({ logs }: ActivityLogsProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [entityFilter, setEntityFilter] = useState('all')
  const [currentPage, setCurrentPage] = useState(1)

  const entityTypes = useMemo(() => {
    const set = new Set<string>()
    logs.forEach((l) => {
      if (l.entity_type) set.add(l.entity_type)
    })
    return Array.from(set).sort()
  }, [logs])

  const filteredLogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    return logs.filter((log) => {
      if (entityFilter !== 'all' && log.entity_type !== entityFilter) return false
      if (!q) return true
      const metaText = log.metadata ? JSON.stringify(log.metadata).toLowerCase() : ''
      return (
        log.actor_name.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.entity_type.toLowerCase().includes(q) ||
        metaText.includes(q)
      )
    })
  }, [logs, searchTerm, entityFilter])

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE))
  const safePage = Math.min(currentPage, totalPages)
  const paginatedLogs = filteredLogs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const hasFilters = searchTerm.trim() !== '' || entityFilter !== 'all'

  const handleExportCsv = () => {
    const headers = 'timestamp,actor,action,entity_type,entity_id,metadata'
    const rows = filteredLogs.map((log) =>
      [
        log.created_at,
        log.actor_name,
        log.action,
        log.entity_type,
        log.entity_id || '',
        log.metadata ? JSON.stringify(log.metadata) : '',
      ]
        .map(escapeCsvCell)
        .join(',')
    )
    const blob = new Blob([[headers, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'tmas_activity_logs.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const getActionIcon = (action: string) => {
    if (action.includes('campaign') || action.includes('batch')) {
      return <Mail className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
    }
    if (action.includes('csv') || action.includes('contact') || action.includes('survey')) {
      return <Database className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
    }
    if (action.includes('role') || action.includes('user')) {
      return <User className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
    }
    return <Shield className="h-3.5 w-3.5 text-slate-500" />
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-400/15 text-amber-700 dark:text-amber-400">
            <History className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              Activity Log
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Audit trail of contact imports, campaign approvals, dispatches, and role updates.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filteredLogs.length === 0}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:self-auto"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export Logs CSV</span>
          {filteredLogs.length > 0 && (
            <span className="ml-0.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-slate-700 dark:text-slate-300">
              {filteredLogs.length}
            </span>
          )}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200/90 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value)
                setCurrentPage(1)
              }}
              placeholder="Search actor, action, or details..."
              aria-label="Search activity logs"
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8.5 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('')
                  setCurrentPage(1)
                }}
                aria-label="Clear log search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by entity type"
            value={entityFilter}
            onChange={(e) => {
              setEntityFilter(e.target.value)
              setCurrentPage(1)
            }}
            className={`h-9 rounded-lg border px-3 text-xs font-medium focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 ${
              entityFilter !== 'all'
                ? 'border-amber-400/70 bg-amber-50/70 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-200'
                : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            <option value="all">All Entities</option>
            {entityTypes.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('')
                setEntityFilter('all')
                setCurrentPage(1)
              }}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" /> Reset
            </button>
          )}
        </div>

        <div className="text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
          {hasFilters
            ? `${filteredLogs.length} of ${logs.length} entries`
            : `${logs.length} ${logs.length === 1 ? 'entry' : 'entries'}`}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Entity</th>
                <th className="px-4 py-2.5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                    <div className="mx-auto mb-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                      <History className="h-4.5 w-4.5" />
                    </div>
                    <p className="font-medium text-slate-700 dark:text-slate-300">
                      {logs.length === 0
                        ? 'No activity logged yet.'
                        : 'No activity entries match your filters.'}
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedLogs.map((log) => {
                  const entries = formatMetadataEntries(log.metadata)
                  return (
                    <tr
                      key={log.id}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                        {log.actor_name}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200">
                          {getActionIcon(log.action)}
                          <span>{log.action}</span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span className="inline-flex items-center rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {log.entity_type}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        {entries.length === 0 ? (
                          <span className="text-slate-400 dark:text-slate-500">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {entries.map(([k, v]) => (
                              <span
                                key={k}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-800/70"
                              >
                                <span className="font-medium text-slate-500 dark:text-slate-400">
                                  {k}:
                                </span>
                                <span
                                  className="max-w-[200px] truncate font-mono text-slate-800 dark:text-slate-200"
                                  title={v}
                                >
                                  {v}
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {filteredLogs.length > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/40 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
            <div className="tabular-nums">
              Showing {(safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filteredLogs.length)} of {filteredLogs.length} entries
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Previous
              </button>
              <span className="px-2 font-mono text-[11px] tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
