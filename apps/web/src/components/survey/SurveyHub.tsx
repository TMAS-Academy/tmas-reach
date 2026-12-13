import { useState, useMemo } from 'react'
import type { SurveySubmission } from '../../types/survey'
import { surveySubmissionsToCsv, getBlankCsvTemplate } from '../../lib/surveyEngine'
import { store } from '../../lib/store'
import { EducatorSurveyForm } from './EducatorSurveyForm'
import type { ToastType } from '../ui/Toast'
import {
  Download,
  Plus,
  CheckCircle,
  FileSpreadsheet,
  Clock,
  Archive,
  Filter,
  UserCheck,
  School,
  Search,
  X,
  Link2,
} from 'lucide-react'

interface SurveyHubProps {
  surveys: SurveySubmission[]
  onToast?: (type: ToastType, text: string) => void
}

export function SurveyHub({ surveys, onToast }: SurveyHubProps) {
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [searchTerm, setSearchTerm] = useState('')
  const [isSurveyFormOpen, setIsSurveyFormOpen] = useState(false)

  const handleCopyPublicLink = async () => {
    const url = `${window.location.origin}/survey`
    try {
      await navigator.clipboard.writeText(url)
      onToast?.('success', 'Public survey link copied')
    } catch {
      // A browser can refuse the clipboard without a user gesture or on http.
      onToast?.('error', 'Copy failed. The link is /survey')
    }
  }

  const filteredSurveys = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    return surveys.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false
      if (!q) return true
      return (
        s.email.toLowerCase().includes(q) ||
        `${s.first_name} ${s.last_name}`.toLowerCase().includes(q) ||
        s.organization.toLowerCase().includes(q) ||
        (s.district || '').toLowerCase().includes(q) ||
        s.job_role.toLowerCase().includes(q)
      )
    })
  }, [surveys, statusFilter, searchTerm])

  const stats = useMemo(() => {
    const total = surveys.length
    const pending = surveys.filter((s) => s.status === 'pending_review').length
    const imported = surveys.filter((s) => s.status === 'imported_to_contacts').length
    const totalStudents = surveys.reduce((acc, s) => acc + (s.estimated_students || 0), 0)
    return { total, pending, imported, totalStudents }
  }, [surveys])

  const hasActiveFilters = statusFilter !== 'all' || searchTerm.trim() !== ''

  const handleExportResponsesCsv = () => {
    if (surveys.length === 0) {
      onToast?.('info', 'No survey submissions to export.')
      return
    }

    const csvData = surveySubmissionsToCsv(surveys)
    const blob = new Blob([csvData], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'tmas_survey_responses_intake.csv'
    a.click()
    URL.revokeObjectURL(url)

    onToast?.('success', `Exported ${surveys.length} survey responses to CSV.`)
  }

  const handleDownloadBlankTemplate = () => {
    const templateData = getBlankCsvTemplate()
    const blob = new Blob([templateData], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'tmas_reach_outreach_template.csv'
    a.click()
    URL.revokeObjectURL(url)

    onToast?.('info', 'Downloaded blank outreach CSV template.')
  }

  const handlePromote = (submissionId: string) => {
    const res = store.promoteSurveyToContact(submissionId)
    if (res.success) {
      onToast?.('success', 'Promoted survey response to active outreach contact.')
    } else {
      onToast?.('error', res.error || 'Failed to promote survey response.')
    }
  }

  const handleArchive = (submissionId: string) => {
    store.archiveSurvey(submissionId)
    onToast?.('info', 'Archived survey submission.')
  }

  if (isSurveyFormOpen) {
    return (
      <EducatorSurveyForm
        onCancel={() => setIsSurveyFormOpen(false)}
        onSuccess={() => setIsSurveyFormOpen(false)}
      />
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-400/15 text-amber-700 dark:text-amber-400">
            <School className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Educator Intake Survey
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Review submissions and promote qualified school contacts.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyPublicLink}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
            title="Copy the public survey link"
          >
            <Link2 className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            Copy Public Survey Link
          </button>

          <button
            type="button"
            onClick={handleDownloadBlankTemplate}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
            title="Download blank CSV template"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            Blank CSV Template
          </button>

          <button
            type="button"
            onClick={handleExportResponsesCsv}
            disabled={surveys.length === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 shadow-2xs disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
            title="Export survey submissions to CSV"
          >
            <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => setIsSurveyFormOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-amber-400 px-4 text-xs font-bold text-slate-950 hover:bg-amber-300 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Submit New Survey
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Total Submissions', value: stats.total, labelCls: 'text-slate-500 dark:text-slate-400' },
          { label: 'Pending Review', value: stats.pending, labelCls: 'text-amber-700 dark:text-amber-400' },
          { label: 'In Contacts', value: stats.imported, labelCls: 'text-emerald-700 dark:text-emerald-400' },
          { label: 'Est. Student Reach', value: stats.totalStudents, labelCls: 'text-slate-500 dark:text-slate-400' },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            <span className={`block text-[11px] font-semibold uppercase tracking-wider ${item.labelCls}`}>
              {item.label}
            </span>
            <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-white">
              {item.value}
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search educator, email, school, district..."
              aria-label="Search survey submissions"
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <label htmlFor="survey-status-filter" className="sr-only">
              Filter by status
            </label>
            <select
              id="survey-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-800 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">All Statuses ({surveys.length})</option>
              <option value="pending_review">Pending Review</option>
              <option value="imported_to_contacts">In Contacts</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('')
                setStatusFilter('all')
              }}
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" /> Clear
            </button>
          )}
        </div>

        <span className="text-[11px] font-medium text-slate-500 tabular-nums dark:text-slate-400">
          {filteredSurveys.length} {filteredSurveys.length === 1 ? 'submission' : 'submissions'}
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Educator</th>
                <th className="px-4 py-2.5">School & District</th>
                <th className="px-4 py-2.5">Role & Audience</th>
                <th className="px-4 py-2.5">Programs</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredSurveys.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                    <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800">
                      <FileSpreadsheet className="h-5 w-5 text-slate-400" />
                    </div>
                    <p className="font-semibold text-slate-700 dark:text-slate-200">
                      {surveys.length === 0
                        ? 'No survey submissions yet'
                        : 'No submissions match your filters'}
                    </p>
                    {surveys.length === 0 && (
                      <>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          Submit a response or download the blank CSV template for offline intake.
                        </p>
                        <button
                          type="button"
                          onClick={() => setIsSurveyFormOpen(true)}
                          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 shadow-2xs"
                        >
                          <Plus className="h-3.5 w-3.5" /> Open Survey Form
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                filteredSurveys.map((survey) => {
                  const orgDistrict = [survey.district, survey.estimated_students ? `~${survey.estimated_students} students` : '']
                    .filter(Boolean)
                    .join(' · ')
                  return (
                    <tr key={survey.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 align-middle">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {survey.first_name} {survey.last_name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {survey.email}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 align-middle">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {survey.organization}
                        </div>
                        {orgDistrict && (
                          <div className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                            {orgDistrict}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 align-middle">
                        <div className="text-slate-800 dark:text-slate-200">{survey.job_role}</div>
                        <span className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {survey.audience_tag}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 align-middle">
                        <div
                          className="max-w-xs truncate text-[11px] text-slate-600 dark:text-slate-400"
                          title={survey.programs_of_interest?.join(', ')}
                        >
                          {survey.programs_of_interest?.join(', ') || 'General Outreach'}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 align-middle">
                        {survey.status === 'pending_review' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                            <Clock className="h-3 w-3" /> Pending Review
                          </span>
                        )}
                        {survey.status === 'imported_to_contacts' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                            <CheckCircle className="h-3 w-3" /> In Contacts
                          </span>
                        )}
                        {survey.status === 'archived' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            <Archive className="h-3 w-3" /> Archived
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right align-middle">
                        <div className="inline-flex items-center gap-1.5">
                          {survey.status === 'pending_review' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handlePromote(survey.id)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-amber-400 px-2.5 text-[11px] font-bold text-slate-950 hover:bg-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
                                title="Promote to active outreach contacts"
                              >
                                <UserCheck className="h-3 w-3" /> Add to Contacts
                              </button>
                              <button
                                type="button"
                                onClick={() => handleArchive(survey.id)}
                                aria-label={`Archive submission from ${survey.email}`}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
                                title="Archive submission"
                              >
                                <Archive className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          {survey.status === 'imported_to_contacts' && (
                            <button
                              type="button"
                              onClick={() => handleArchive(survey.id)}
                              aria-label={`Archive submission from ${survey.email}`}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
                              title="Archive submission"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
