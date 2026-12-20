import { useMemo, useState } from 'react'
import type { Campaign, Contact, EmailTemplate, UserRole } from '../../types'
import { store, buildCampaignRecipientsCsv } from '../../lib/store'
import { hasPermission } from '../../lib/rbac'
import {
  renderTemplateString,
  validateCampaignPreApproval,
  getDefaultUnsubscribeUrl,
  sanitizePreviewHtml,
} from '../../lib/templateEngine'
import { ModalShell } from '../ui/ModalShell'
import type { ToastType } from '../ui/Toast'
import {
  Send,
  CheckCircle,
  AlertCircle,
  Clock,
  ShieldCheck,
  Ban,
  Mail,
  Zap,
  Search,
  RotateCcw,
  Edit2,
  Lock,
  Download,
} from 'lucide-react'

interface CampaignDetailModalProps {
  campaign: Campaign
  template?: EmailTemplate
  contacts: Contact[]
  userRole: UserRole
  onClose: () => void
  onUpdated: () => void
  onEditCampaign?: (campaign: Campaign) => void
  onToast?: (type: ToastType, text: string) => void
}

const DEFAULT_PREVIEW_SAMPLE = {
  first_name: 'Educator',
  last_name: '',
  organization: 'School / District',
  job_role: 'Educator',
}

const WORKFLOW_STEPS: { key: Campaign['status']; label: string }[] = [
  { key: 'draft', label: 'Draft' },
  { key: 'pending_approval', label: 'Pending Approval' },
  { key: 'approved', label: 'Approved' },
  { key: 'sending', label: 'Sending' },
  { key: 'completed', label: 'Completed' },
]

function getStepIndex(status: Campaign['status']): number {
  const idx = WORKFLOW_STEPS.findIndex((s) => s.key === status)
  return idx === -1 ? 0 : idx
}

export function CampaignDetailModal({
  campaign,
  template,
  contacts,
  userRole,
  onClose,
  onUpdated,
  onEditCampaign,
  onToast,
}: CampaignDetailModalProps) {
  const [reviewNotes, setReviewNotes] = useState(campaign.review_notes || '')
  const [actionError, setActionError] = useState<string | null>(null)
  const [recipientFilter, setRecipientFilter] = useState<string>('all')
  const [recipientSearch, setRecipientSearch] = useState('')
  const [sendingTest, setSendingTest] = useState(false)
  const [dispatching, setDispatching] = useState(false)
  const [retryingFailed, setRetryingFailed] = useState(false)

  const canReview = hasPermission(userRole, 'campaigns:review')
  const canDispatch = hasPermission(userRole, 'campaigns:dispatch')
  const canRetryFailed = hasPermission(userRole, 'campaigns:retry_failed')

  const contactById = useMemo(
    () => new Map(contacts.map((c) => [c.id, c])),
    [contacts]
  )

  const activeTargetContacts = useMemo(
    () =>
      contacts.filter(
        (c) =>
          c.status === 'active' &&
          (!campaign.target_audience_tag || c.audience_tag === campaign.target_audience_tag)
      ),
    [contacts, campaign.target_audience_tag]
  )

  const recipients = store.getRecipientsForCampaign(campaign.id)

  const recipientCounts = useMemo(() => {
    let queued = 0
    let delivered = 0
    let bounced = 0
    let failed = 0
    let suppressed = 0
    recipients.forEach((r) => {
      if (r.delivery_status === 'queued') queued++
      else if (r.delivery_status === 'delivered') delivered++
      else if (r.delivery_status === 'bounced') bounced++
      else if (r.delivery_status === 'failed') failed++
      else if (r.delivery_status === 'skipped_suppressed') suppressed++
    })
    const processed = delivered + bounced + failed + suppressed
    const progressPct = recipients.length > 0 ? Math.round((processed / recipients.length) * 100) : 0
    return { queued, delivered, bounced, failed, suppressed, processed, progressPct }
  }, [recipients])

  const failedRecipientCount = recipients.filter((r) => r.delivery_status === 'failed').length

  const filteredRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase()
    return recipients.filter((r) => {
      if (recipientFilter !== 'all' && r.delivery_status !== recipientFilter) return false
      if (!q) return true
      const contact = contactById.get(r.contact_id)
      return (
        (contact?.email || r.contact_id).toLowerCase().includes(q) ||
        (contact?.organization || '').toLowerCase().includes(q) ||
        `${contact?.first_name || ''} ${contact?.last_name || ''}`.toLowerCase().includes(q)
      )
    })
  }, [recipients, recipientFilter, recipientSearch, contactById])

  const validation = useMemo(
    () =>
      template
        ? validateCampaignPreApproval(template, activeTargetContacts.length)
        : { valid: false, errors: ['Associated template not found'] },
    [template, activeTargetContacts.length]
  )

  const handleSimulateBounce = (rcpId: string) => {
    store.simulateRecipientBounce(rcpId)
    onToast?.('info', 'Simulated bounce recorded and contact suppressed.')
    onUpdated()
  }

  const handleTestSend = async () => {
    setActionError(null)
    const currentUser = store.getCurrentUser()
    setSendingTest(true)
    try {
      const res = await store.sendTestEmail(campaign.id, currentUser.email)
      if (!res.success) {
        const errText = res.error || 'Failed to send test email.'
        setActionError(errText)
        onToast?.('error', errText)
        return
      }
      const modeLabel =
        res.providerMode === 'resend'
          ? 'Resend'
          : res.providerMode === 'mock'
            ? 'API mock sender'
            : 'local preview'
      onToast?.('success', `Test email sent to ${res.to} (${modeLabel}).`)
    } finally {
      setSendingTest(false)
    }
  }

  const handleSubmitForApproval = () => {
    setActionError(null)
    const res = store.submitCampaign(campaign.id)
    if (!res.success) {
      setActionError(res.errors.join(' '))
      return
    }
    onToast?.('success', 'Campaign submitted for approval.')
    onUpdated()
  }

  const handleReopenDraft = () => {
    setActionError(null)
    const res = store.reopenCampaign(campaign.id)
    if (!res.success) {
      setActionError(res.error || 'Failed to reopen campaign.')
      return
    }
    onToast?.('info', 'Campaign reopened as draft.')
    onUpdated()
  }

  const handleReview = (decision: 'approved' | 'rejected') => {
    setActionError(null)
    if (decision === 'rejected' && !reviewNotes.trim()) {
      setActionError('Please provide review notes explaining the rejection reason.')
      return
    }
    const res = store.reviewCampaign(campaign.id, decision, reviewNotes.trim())
    if (!res.success) {
      setActionError(res.error || 'Failed to review campaign.')
      return
    }
    onToast?.(
      decision === 'approved' ? 'success' : 'info',
      `Campaign marked as ${decision}.`
    )
    onUpdated()
  }

  const handleDispatchBatch = async () => {
    setActionError(null)
    if (!store.isApiMode()) {
      const res = store.dispatchCampaignBatch(campaign.id)
      if (res.errors.length > 0) {
        setActionError(res.errors.join(' '))
        return
      }
      onToast?.('success', `Dispatched batch of ${res.sentCount} message(s).`)
      onUpdated()
      return
    }

    setDispatching(true)
    try {
      const res = await store.dispatchCampaignBatchAsync(campaign.id)
      if (res.errors.length > 0) {
        setActionError(res.errors.join(' '))
        return
      }
      onToast?.(
        'success',
        `Dispatched ${res.sentCount} message(s)${
          res.skippedSuppressed ? ` (${res.skippedSuppressed} suppressed skipped)` : ''
        }.`
      )
      onUpdated()
    } finally {
      setDispatching(false)
    }
  }

  const handleExportRecipientsCsv = () => {
    const csvContent = buildCampaignRecipientsCsv(recipients, contacts)
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `campaign_${campaign.id}_recipients.csv`
    a.click()
    URL.revokeObjectURL(url)
    onToast?.('success', `Exported ${recipients.length} recipient(s) to CSV.`)
  }

  const handleRetryFailed = async () => {
    setActionError(null)
    if (!store.isApiMode()) {
      const res = store.retryFailedCampaignRecipients(campaign.id)
      if (!res.success) {
        setActionError(res.error || 'Failed to retry failed deliveries.')
        return
      }
      if (res.retriedCount === 0) {
        onToast?.('info', 'No failed recipients were re-queued.')
      } else {
        onToast?.('success', `Re-queued ${res.retriedCount} failed recipient(s).`)
      }
      onUpdated()
      return
    }

    setRetryingFailed(true)
    try {
      const res = await store.retryFailedCampaignRecipientsAsync(campaign.id)
      if (!res.success) {
        setActionError(res.error || 'Failed to retry failed deliveries.')
        return
      }
      if (res.retriedCount === 0) {
        onToast?.('info', 'No failed recipients were re-queued.')
      } else {
        onToast?.('success', `Re-queued ${res.retriedCount} failed recipient(s).`)
      }
      onUpdated()
    } finally {
      setRetryingFailed(false)
    }
  }

  const previewContact = activeTargetContacts[0] || DEFAULT_PREVIEW_SAMPLE

  const renderedSubject = useMemo(
    () =>
      template ? renderTemplateString(template.subject_template, { contact: previewContact }) : '',
    [template, previewContact]
  )
  const renderedBody = useMemo(
    () =>
      template
        ? sanitizePreviewHtml(
            renderTemplateString(template.body_html || template.body_text, {
              contact: previewContact,
              unsubscribeUrl: getDefaultUnsubscribeUrl('sample-token'),
            })
          )
        : '',
    [template, previewContact]
  )

  const currentStepIdx = getStepIndex(campaign.status)

  const statusBadgeStyle =
    campaign.status === 'approved'
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
      : campaign.status === 'pending_approval' || campaign.status === 'sending'
        ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-300'
        : campaign.status === 'rejected'
          ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400'
          : campaign.status === 'completed'
            ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-400'
            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'

  return (
    <ModalShell
      onClose={onClose}
      title={campaign.name}
      subtitle={`Template: ${template?.name || 'Unknown'} · Audience: ${
        campaign.target_audience_tag || 'All Audiences'
      } (${activeTargetContacts.length} active)`}
      titleBadge={
        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${statusBadgeStyle}`}
        >
          {campaign.status.replace('_', ' ')}
        </span>
      }
      size="2xl"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
        >
          Close
        </button>
      }
    >
      <div className="space-y-5">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60">
          <ol aria-label="Campaign workflow progress" className="flex flex-wrap items-center gap-2 text-xs">
            {WORKFLOW_STEPS.map((step, idx) => {
              const isRejected = campaign.status === 'rejected'
              const isCompleted = !isRejected && idx < currentStepIdx
              const isCurrent = !isRejected && idx === currentStepIdx
              return (
                <li
                  key={step.key}
                  aria-current={isCurrent ? 'step' : undefined}
                  className="flex flex-1 min-w-[110px] items-center gap-2"
                >
                  <div
                    className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors ${
                      isCurrent
                        ? 'border-amber-400/70 bg-amber-400/15 font-semibold text-slate-950 dark:border-amber-400/50 dark:bg-amber-400/15 dark:text-amber-200'
                        : isCompleted
                          ? 'border-emerald-200 bg-emerald-50/80 font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-300'
                          : 'border-slate-200/80 bg-white/70 font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400'
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-bold tabular-nums ${
                        isCurrent
                          ? 'bg-amber-400 text-slate-950'
                          : isCompleted
                            ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {isCompleted ? <CheckCircle className="h-3 w-3" /> : idx + 1}
                    </span>
                    <span className="truncate">{step.label}</span>
                  </div>
                  {idx < WORKFLOW_STEPS.length - 1 && (
                    <span
                      className={`hidden h-px w-3 shrink-0 sm:block ${
                        isCompleted ? 'bg-emerald-400 dark:bg-emerald-700' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                </li>
              )
            })}
          </ol>

          {campaign.status === 'rejected' && (
            <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300">
              <Ban className="h-3.5 w-3.5 shrink-0" />
              <span>Rejected — Needs Revision</span>
            </div>
          )}
        </div>

        {actionError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/80">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Rendered Preview
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Sample: {previewContact.first_name || 'Educator'} · {previewContact.organization || 'School'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={sendingTest}
                  onClick={() => void handleTestSend()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 transition-colors"
                >
                  <Mail className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  {sendingTest ? 'Sending Test...' : 'Test Send to Self'}
                </button>
              </div>

              <div className="p-5">
                <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Subject
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                    {renderedSubject}
                  </div>
                </div>

                <div
                  className="prose prose-sm dark:prose-invert mt-4 max-w-none text-slate-800 dark:text-slate-200"
                  dangerouslySetInnerHTML={{ __html: renderedBody }}
                />
              </div>
            </div>

            {recipients.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-3 flex items-center justify-between">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Batch Delivery Progress ({recipientCounts.processed} / {recipients.length})
                  </h4>
                  <span className="font-mono text-xs font-bold text-amber-700 tabular-nums dark:text-amber-400">
                    {recipientCounts.progressPct}%
                  </span>
                </div>

                <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all duration-300"
                    style={{ width: `${recipientCounts.progressPct}%` }}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 text-center text-xs tabular-nums sm:grid-cols-5">
                  <div className="rounded-lg border border-slate-200/70 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-800/60">
                    <div className="font-bold text-slate-900 dark:text-white">{recipientCounts.queued}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Queued</div>
                  </div>
                  <div className="rounded-lg border border-emerald-200/70 bg-emerald-50/80 p-2 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <div className="font-bold">{recipientCounts.delivered}</div>
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400">Delivered</div>
                  </div>
                  <div className="rounded-lg border border-rose-200/70 bg-rose-50/80 p-2 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                    <div className="font-bold">{recipientCounts.bounced}</div>
                    <div className="text-[11px] text-rose-700 dark:text-rose-400">Bounced</div>
                  </div>
                  <div className="rounded-lg border border-purple-200/70 bg-purple-50/80 p-2 text-purple-800 dark:border-purple-900/60 dark:bg-purple-950/40 dark:text-purple-300">
                    <div className="font-bold">{recipientCounts.suppressed}</div>
                    <div className="text-[11px] text-purple-700 dark:text-purple-400">Suppressed</div>
                  </div>
                  <div className="rounded-lg border border-amber-200/70 bg-amber-50/80 p-2 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                    <div className="font-bold">{recipientCounts.failed}</div>
                    <div className="text-[11px] text-amber-700 dark:text-amber-400">Failed</div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportRecipientsCsv}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 transition-colors"
                  >
                    <Download className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    Export Recipients CSV
                  </button>
                  {failedRecipientCount > 0 &&
                    (canRetryFailed ? (
                      <button
                        type="button"
                        disabled={retryingFailed}
                        onClick={() => void handleRetryFailed()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 transition-colors"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {retryingFailed
                          ? 'Retrying Failed...'
                          : `Retry Failed (${failedRecipientCount})`}
                      </button>
                    ) : (
                      <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
                        <Lock className="h-3 w-3 shrink-0" /> Retry Failed Requires Lead / Admin
                      </span>
                    ))}
                </div>

                <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="relative min-w-[180px] flex-1">
                      <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={recipientSearch}
                        onChange={(e) => setRecipientSearch(e.target.value)}
                        placeholder="Filter recipients by email or school..."
                        aria-label="Filter recipients"
                        className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <select
                      aria-label="Filter recipient status"
                      value={recipientFilter}
                      onChange={(e) => setRecipientFilter(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="all">All Statuses</option>
                      <option value="queued">Queued</option>
                      <option value="sent">Sent</option>
                      <option value="delivered">Delivered</option>
                      <option value="bounced">Bounced</option>
                      <option value="complained">Complained</option>
                      <option value="unsubscribed">Unsubscribed</option>
                      <option value="failed">Failed</option>
                      <option value="skipped_suppressed">Suppressed</option>
                    </select>
                  </div>

                  <div className="max-h-52 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="p-2">Recipient</th>
                          <th className="p-2">Status</th>
                          <th className="p-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredRecipients.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="p-3 text-center text-slate-500 dark:text-slate-400">
                              No recipients match filter.
                            </td>
                          </tr>
                        ) : (
                          filteredRecipients.map((rcp) => {
                            const contact = contactById.get(rcp.contact_id)
                            return (
                              <tr
                                key={rcp.id}
                                className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40"
                              >
                                <td className="p-2">
                                  <div className="font-medium text-slate-800 dark:text-slate-200">
                                    {contact?.email || rcp.contact_id}
                                  </div>
                                  {contact?.organization && (
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                      {contact.organization}
                                    </div>
                                  )}
                                </td>
                                <td className="p-2">
                                  <span
                                    className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                      rcp.delivery_status === 'delivered'
                                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                                        : rcp.delivery_status === 'bounced' ||
                                            rcp.delivery_status === 'complained' ||
                                            rcp.delivery_status === 'failed'
                                          ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400'
                                          : rcp.delivery_status === 'queued' ||
                                              rcp.delivery_status === 'sent'
                                            ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                            : 'bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-400'
                                    }`}
                                  >
                                    {rcp.delivery_status}
                                  </span>
                                </td>
                                <td className="p-2 text-right">
                                  {rcp.delivery_status === 'delivered' && (
                                    <button
                                      type="button"
                                      onClick={() => handleSimulateBounce(rcp.id)}
                                      className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                                    >
                                      Simulate Bounce
                                    </button>
                                  )}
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
            )}
          </div>

          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              {(() => {
                const hasUnsub =
                  (template?.body_html || '').includes('{{unsubscribe_url}}') ||
                  (template?.body_text || '').includes('{{unsubscribe_url}}')
                const checks = [
                  { label: 'Subject line defined', ok: Boolean(template?.subject_template?.trim()) },
                  {
                    label: 'Message body defined',
                    ok: Boolean(template?.body_html?.trim() || template?.body_text?.trim()),
                  },
                  { label: 'Includes {{unsubscribe_url}}', ok: hasUnsub },
                  {
                    label: 'Eligible active recipients',
                    ok: activeTargetContacts.length > 0,
                    badge: String(activeTargetContacts.length),
                  },
                ]
                const passedCount = checks.filter((c) => c.ok).length
                return (
                  <>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Pre-Submit Checklist
                      </h4>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                          validation.valid
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400'
                        }`}
                      >
                        {passedCount}/{checks.length} ready
                      </span>
                    </div>
                    <ul className="space-y-2 text-xs">
                      {checks.map((item) => (
                        <li key={item.label} className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 min-w-0">
                            {item.ok ? (
                              <CheckCircle className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                            )}
                            <span className="truncate text-slate-700 dark:text-slate-200">
                              {item.label}
                            </span>
                          </span>
                          {item.badge !== undefined && (
                            <span
                              className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                                item.ok
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                              }`}
                            >
                              {item.badge}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )
              })()}

              {!validation.valid && (
                <ul className="mt-3 list-disc space-y-1 rounded-lg border border-rose-200 bg-rose-50/90 py-2 pl-6 pr-3 text-[11px] text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
                  {validation.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <h4 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Approval & Dispatch Gate
              </h4>

              {campaign.review_notes && (
                <div className="mb-3 rounded-lg border border-slate-200/80 bg-slate-50/80 p-3 text-xs dark:border-slate-700/70 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Reviewer Notes
                    </span>
                    {campaign.reviewed_at && (
                      <span className="font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                        {new Date(campaign.reviewed_at).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-slate-800 dark:text-slate-200">{campaign.review_notes}</p>
                </div>
              )}

              {campaign.status === 'draft' && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={handleSubmitForApproval}
                    disabled={!validation.valid}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-amber-400 px-3.5 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 transition-colors"
                  >
                    <Send className="h-3.5 w-3.5" /> Submit for Approval
                  </button>
                  {onEditCampaign && (
                    <button
                      type="button"
                      onClick={() => onEditCampaign(campaign)}
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Edit2 className="h-3.5 w-3.5" /> Edit Draft Settings
                    </button>
                  )}
                </div>
              )}

              {campaign.status === 'rejected' && (
                <div className="space-y-2.5">
                  <div className="rounded-lg border border-rose-200 bg-rose-50/90 p-2.5 text-xs text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300">
                    Address reviewer notes, update settings or template, and resubmit.
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {onEditCampaign && (
                      <button
                        type="button"
                        onClick={() => onEditCampaign(campaign)}
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Edit2 className="h-3.5 w-3.5" /> Edit Campaign
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleReopenDraft}
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Reopen as Draft
                    </button>
                    <button
                      type="button"
                      onClick={handleSubmitForApproval}
                      disabled={!validation.valid}
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" /> Resubmit for Approval
                    </button>
                  </div>
                </div>
              )}

              {campaign.status === 'pending_approval' && (
                <div className="space-y-3">
                  {canReview ? (
                    <>
                      <div>
                        <label
                          htmlFor="reviewer-notes"
                          className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                        >
                          Reviewer Notes
                        </label>
                        <textarea
                          id="reviewer-notes"
                          rows={3}
                          value={reviewNotes}
                          onChange={(e) => setReviewNotes(e.target.value)}
                          placeholder="Approval note or required edits..."
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleReview('rejected')}
                          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/70"
                        >
                          <Ban className="h-3.5 w-3.5" /> Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReview('approved')}
                          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" /> Approve
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <Clock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>Awaiting Review</span>
                      </div>
                      <p className="text-[11px] opacity-90">
                        Only a Marketing Lead or Administrator can approve or reject.
                      </p>
                      <div className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white/80 px-3 py-1.5 text-[11px] font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
                        <Lock className="h-3 w-3 shrink-0" /> Review Restricted (RBAC)
                      </div>
                    </div>
                  )}
                </div>
              )}

              {(campaign.status === 'approved' || campaign.status === 'sending') && (
                <div className="space-y-2.5">
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200">
                    <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <div>
                      <div className="font-semibold">
                        {campaign.status === 'sending' ? 'Batch Dispatch Active' : 'Approved for Sending'}
                      </div>
                      <div className="mt-0.5 text-[11px] tabular-nums opacity-90">
                        {campaign.status === 'sending'
                          ? `${recipientCounts.queued} queued recipient(s) remaining.`
                          : `Dispatches up to ${campaign.batch_size} contacts per batch.`}
                      </div>
                    </div>
                  </div>
                  {canDispatch ? (
                    <button
                      type="button"
                      disabled={dispatching}
                      onClick={() => void handleDispatchBatch()}
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-amber-400 px-3.5 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-60 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 transition-colors tabular-nums"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      {dispatching ? 'Dispatching Batch...' : `Dispatch Batch (${campaign.batch_size} max)`}
                    </button>
                  ) : (
                    <div className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
                      <Lock className="h-3.5 w-3.5 shrink-0" /> Dispatch Requires Lead / Admin
                    </div>
                  )}
                </div>
              )}

              {campaign.status === 'completed' && (
                <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/80 p-3 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/35 dark:text-blue-200">
                  <CheckCircle className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                  <span>All queued recipients processed. See Analytics for rates.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </ModalShell>
  )
}
