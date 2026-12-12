import { useState, useMemo } from 'react'
import type { Contact } from '../../types'
import { parseCsvContent } from '../../lib/csvParser'
import { store } from '../../lib/store'
import { ModalShell } from '../ui/ModalShell'
import { Upload, AlertTriangle, CheckCircle, ShieldAlert, FileText, Download } from 'lucide-react'

interface CsvImportModalProps {
  existingContacts: Contact[]
  onClose: () => void
  onImported: (count: number) => void
}

const SAMPLE_CSV = `email,first_name,last_name,organization,district,job_role,audience_tag
math.lead@school.edu,Elena,Rodriguez,Regional High School,County School District,Math Department Chair,high_school
director@stemdistrict.k12.org,David,Chen,,Metro ISD,STEM Coordinator,district_admin
faculty@academy.org,Priya,Patel,Community Prep Academy,East District,Science Educator,educators`

export function CsvImportModal({ existingContacts, onClose, onImported }: CsvImportModalProps) {
  const [csvText, setCsvText] = useState('')
  const [updateEmptyFields, setUpdateEmptyFields] = useState(false)

  const analysis = useMemo(() => {
    if (!csvText.trim()) return null
    return parseCsvContent(csvText, existingContacts, updateEmptyFields)
  }, [csvText, existingContacts, updateEmptyFields])

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (event) => {
      const text = event.target?.result as string
      setCsvText(text || '')
    }
    reader.readAsText(file)
  }

  const handleImport = () => {
    if (!analysis || analysis.validRows.length === 0) return
    const count = store.importContacts(analysis.validRows, updateEmptyFields)
    onImported(count)
  }

  const downloadErrorReport = () => {
    if (!analysis || analysis.invalidRows.length === 0) return
    const content = analysis.invalidRows
      .map((r) => `Row ${r.rowNumber}: ${r.reason} | Raw Line: "${r.rawLine}"`)
      .join('\n')
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'csv_import_errors.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <ModalShell
      onClose={onClose}
      title="Import Contacts from CSV"
      subtitle="Upload or paste a spreadsheet. Required header: email."
      size="lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!analysis || analysis.validRows.length === 0}
            onClick={handleImport}
            className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 transition-colors tabular-nums"
          >
            Import {analysis?.validRows.length ? `${analysis.validRows.length} Contacts` : 'Contacts'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              1. Source CSV
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
                <Upload className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                Upload .CSV
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => setCsvText(SAMPLE_CSV)}
                className="inline-flex h-7 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
              >
                Load Sample
              </button>
              {csvText && (
                <button
                  type="button"
                  onClick={() => setCsvText('')}
                  className="inline-flex h-7 items-center rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="csv-textarea" className="sr-only">
              CSV Content
            </label>
            <textarea
              id="csv-textarea"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="email,first_name,last_name,organization,district,job_role,audience_tag"
              className="w-full rounded-lg border border-slate-300 bg-white p-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-600 dark:text-slate-300">Mapped columns:</span>
            <code className="rounded border border-amber-300/70 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              email *
            </code>
            {[
              'first_name',
              'last_name',
              'organization / school',
              'district',
              'job_role',
              'audience_tag',
            ].map((col) => (
              <code
                key={col}
                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {col}
              </code>
            ))}
          </div>
        </div>

        <label
          htmlFor="updateEmpty"
          className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700"
        >
          <input
            type="checkbox"
            id="updateEmpty"
            checked={updateEmptyFields}
            onChange={(e) => setUpdateEmptyFields(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-amber-500 focus-visible:ring-2 focus-visible:ring-amber-400/70"
          />
          <div className="text-xs">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              2. Merge new details into existing active contacts
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Updates blank or changed fields on active records. Opted-out, bounced, and suppressed contacts are untouched.
            </div>
          </div>
        </label>

        {analysis && (
          <div className="space-y-3.5 pt-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              3. Validation Summary
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                {
                  label: 'Ready to Import',
                  value: analysis.validRows.length,
                  icon: <CheckCircle className="h-3.5 w-3.5" />,
                  box: 'border-emerald-200 bg-emerald-50/80 dark:border-emerald-900/70 dark:bg-emerald-950/35',
                  text: 'text-emerald-700 dark:text-emerald-400',
                  num: 'text-emerald-900 dark:text-emerald-200',
                },
                {
                  label: 'Duplicates Skipped',
                  value: analysis.skippedDuplicates.length,
                  icon: <FileText className="h-3.5 w-3.5" />,
                  box: 'border-amber-200 bg-amber-50/80 dark:border-amber-900/70 dark:bg-amber-950/35',
                  text: 'text-amber-800 dark:text-amber-400',
                  num: 'text-amber-950 dark:text-amber-200',
                },
                {
                  label: 'Protected / Suppressed',
                  value: analysis.suppressedExistingEmails.length,
                  icon: <ShieldAlert className="h-3.5 w-3.5" />,
                  box: 'border-purple-200 bg-purple-50/80 dark:border-purple-900/70 dark:bg-purple-950/35',
                  text: 'text-purple-700 dark:text-purple-400',
                  num: 'text-purple-900 dark:text-purple-200',
                },
                {
                  label: 'Invalid Rows',
                  value: analysis.invalidRows.length,
                  icon: <AlertTriangle className="h-3.5 w-3.5" />,
                  box: 'border-rose-200 bg-rose-50/80 dark:border-rose-900/70 dark:bg-rose-950/35',
                  text: 'text-rose-700 dark:text-rose-400',
                  num: 'text-rose-900 dark:text-rose-200',
                },
              ].map((stat) => (
                <div key={stat.label} className={`rounded-xl border p-3 text-left ${stat.box}`}>
                  <div className={`flex items-center gap-1.5 text-[11px] font-semibold ${stat.text}`}>
                    {stat.icon}
                    <span className="truncate">{stat.label}</span>
                  </div>
                  <div className={`mt-1 text-xl font-bold tabular-nums ${stat.num}`}>
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            {analysis.updatedContacts && analysis.updatedContacts.length > 0 && (
              <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/90 p-3 text-xs text-blue-900 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-blue-200">
                <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <div>
                  <span className="font-semibold">Existing active updates:</span>{' '}
                  <span className="tabular-nums">{analysis.updatedContacts.length}</span> active
                  contact{analysis.updatedContacts.length === 1 ? '' : 's'} will receive new profile
                  fields from this CSV.
                </div>
              </div>
            )}

            {analysis.suppressedExistingEmails.length > 0 && (
              <div className="flex items-start gap-2.5 rounded-xl border border-purple-200 bg-purple-50/90 p-3 text-xs text-purple-950 dark:border-purple-800/70 dark:bg-purple-950/40 dark:text-purple-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-purple-600 dark:text-purple-400" />
                <div>
                  <div className="font-semibold">
                    Opted-out and bounced contacts protected
                  </div>
                  <p className="mt-0.5 text-[11px] text-purple-900/90 dark:text-purple-300">
                    <span className="font-semibold tabular-nums">
                      {analysis.suppressedExistingEmails.length}
                    </span>{' '}
                    matching record{analysis.suppressedExistingEmails.length === 1 ? ' is' : 's are'}{' '}
                    unsubscribed, hard-bounced, or suppressed and cannot be reactivated by CSV
                    import.
                  </p>
                </div>
              </div>
            )}

            {analysis.invalidRows.length > 0 && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/90 p-3 text-xs text-rose-950 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-200">
                <div className="flex items-center justify-between gap-2 pb-1.5 font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                    Skipped Rows ({analysis.invalidRows.length})
                  </span>
                  <button
                    type="button"
                    onClick={downloadErrorReport}
                    className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50 shadow-2xs dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3 w-3" /> Download Errors
                  </button>
                </div>
                <ul className="space-y-1 pl-5 font-mono text-[11px] list-disc">
                  {analysis.invalidRows.slice(0, 5).map((err, idx) => (
                    <li key={idx}>
                      Row {err.rowNumber}: {err.reason}
                    </li>
                  ))}
                  {analysis.invalidRows.length > 5 && (
                    <li className="font-sans text-rose-700 dark:text-rose-300">
                      +{analysis.invalidRows.length - 5} more rows (download report for full list)
                    </li>
                  )}
                </ul>
              </div>
            )}

            {analysis.validRows.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Import Preview
                  </h4>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    {analysis.validRows.length} valid
                  </span>
                </div>
                <div className="max-h-44 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                      <tr>
                        <th className="px-2.5 py-2">Email</th>
                        <th className="px-2.5 py-2">Name</th>
                        <th className="px-2.5 py-2">School</th>
                        <th className="px-2.5 py-2">District</th>
                        <th className="px-2.5 py-2">Tag</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {analysis.validRows.map((row, idx) => {
                        const fullName = `${row.first_name || ''} ${row.last_name || ''}`.trim()
                        return (
                          <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-900 dark:text-slate-100">
                              {row.email}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-700 dark:text-slate-300">
                              {fullName || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-700 dark:text-slate-300">
                              {row.organization || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-500 dark:text-slate-400">
                              {row.district || '—'}
                            </td>
                            <td className="px-2.5 py-1.5">
                              {row.audience_tag ? (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                  {row.audience_tag}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </ModalShell>
  )
}
