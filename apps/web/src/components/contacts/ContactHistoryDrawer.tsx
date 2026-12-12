import { useMemo } from 'react'
import type { Contact, Campaign, UserRole } from '../../types'
import { store } from '../../lib/store'
import { hasPermission } from '../../lib/rbac'
import { ModalShell } from '../ui/ModalShell'
import { Mail, Clock, Building, Briefcase, Tag, MapPin } from 'lucide-react'

interface ContactHistoryDrawerProps {
  contact: Contact
  campaigns: Campaign[]
  userRole: UserRole
  onClose: () => void
  onStatusChanged: () => void
}

export function ContactHistoryDrawer({
  contact,
  campaigns,
  userRole,
  onClose,
  onStatusChanged,
}: ContactHistoryDrawerProps) {
  const canSuppress = hasPermission(userRole, 'contacts:suppress')

  const outreachHistory = useMemo(() => {
    const list: {
      campaign: Campaign
      deliveryStatus: string
      sentAt?: string
      messageId?: string
    }[] = []

    campaigns.forEach((camp) => {
      const recs = store.getRecipientsForCampaign(camp.id)
      const match = recs.find((r) => r.contact_id === contact.id)
      if (match) {
        list.push({
          campaign: camp,
          deliveryStatus: match.delivery_status,
          sentAt: match.sent_at,
          messageId: match.provider_message_id,
        })
      }
    })

    return list
  }, [contact, campaigns])

  const handleToggleStatus = (newStatus: 'active' | 'suppressed') => {
    if (newStatus === 'suppressed' && !canSuppress) return
    store.setContactStatus(contact.id, newStatus)
    onStatusChanged()
  }

  const statusBadgeClass = (status: Contact['status']) => {
    switch (status) {
      case 'active':
        return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
      case 'unsubscribed':
        return 'bg-amber-100/80 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
      case 'bounced':
        return 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400'
      case 'suppressed':
        return 'bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-400'
    }
  }

  const deliveryBadge = (status: string) => {
    if (status === 'delivered' || status === 'sent') {
      return {
        dot: 'bg-emerald-500 ring-emerald-500/20',
        pill: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400',
      }
    }
    if (status === 'bounced' || status === 'failed') {
      return {
        dot: 'bg-rose-500 ring-rose-500/20',
        pill: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400',
      }
    }
    if (status === 'skipped_suppressed') {
      return {
        dot: 'bg-purple-500 ring-purple-500/20',
        pill: 'bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-400',
      }
    }
    return {
      dot: 'bg-slate-400 ring-slate-400/20',
      pill: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    }
  }

  return (
    <ModalShell
      variant="drawer"
      size="md"
      onClose={onClose}
      title="Contact Profile"
      subtitle={contact.email}
      footer={
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
        >
          Close
        </button>
      }
    >
      <div className="space-y-5">
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex items-start justify-between gap-2">
            <div className="text-base font-bold text-slate-900 dark:text-white">
              {contact.first_name || contact.last_name
                ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim()
                : 'Unnamed contact'}
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${statusBadgeClass(contact.status)}`}
            >
              {contact.status}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <Building className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="truncate">{contact.organization || '—'}</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <Briefcase className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="truncate">{contact.job_role || '—'}</span>
            </div>
          </div>

          {contact.district && (
            <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span>{contact.district}</span>
            </div>
          )}

          {contact.notes && (
            <p className="rounded-lg border border-slate-200/80 bg-white p-2.5 text-xs leading-relaxed text-slate-700 dark:border-slate-700/70 dark:bg-slate-900/70 dark:text-slate-300">
              {contact.notes}
            </p>
          )}

          <div className="flex items-center justify-between border-t border-slate-200/70 pt-2.5 text-xs dark:border-slate-800">
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-400">
              <Tag className="h-3 w-3 text-slate-400" />
              <span>{contact.audience_tag || 'untagged'}</span>
            </div>
            <span className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              Last sent:{' '}
              {contact.last_contacted_at
                ? new Date(contact.last_contacted_at).toLocaleDateString()
                : 'Never'}
            </span>
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Suppression & Opt-Out
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span>Unsubscribe token</span>
            <code className="truncate rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              {contact.unsubscribe_token}
            </code>
          </div>

          {canSuppress && (
            <div className="pt-0.5">
              {contact.status === 'active' ? (
                <button
                  type="button"
                  onClick={() => handleToggleStatus('suppressed')}
                  className="w-full rounded-lg border border-purple-200 bg-purple-50 py-2 text-xs font-semibold text-purple-800 hover:bg-purple-100 dark:border-purple-900/70 dark:bg-purple-950/40 dark:text-purple-300 dark:hover:bg-purple-950/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 transition-colors"
                >
                  Suppress from Future Campaigns
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleToggleStatus('active')}
                  className="w-full rounded-lg border border-emerald-200 bg-emerald-50 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 transition-colors"
                >
                  Restore to Active Outreach
                </button>
              )}
            </div>
          )}
        </div>

        <div>
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Outreach Timeline
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">
              {outreachHistory.length}
            </span>
          </div>

          {outreachHistory.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-5 py-8 text-center dark:border-slate-800 dark:bg-slate-900/30">
              <div className="mx-auto mb-2.5 flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                <Mail className="h-4 w-4" />
              </div>
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                No outreach sent yet
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Campaign deliveries and bounce events will appear here.
              </p>
            </div>
          ) : (
            <ol className="relative space-y-3 pl-5 before:absolute before:bottom-3 before:left-[7px] before:top-3 before:w-px before:bg-slate-200 dark:before:bg-slate-800">
              {outreachHistory.map((item, idx) => {
                const badge = deliveryBadge(item.deliveryStatus)
                return (
                  <li key={`${item.campaign.id}-${idx}`} className="relative">
                    <span
                      aria-hidden="true"
                      className={`absolute -left-5 top-3.5 h-3.5 w-3.5 rounded-full ring-4 ${badge.dot}`}
                    />
                    <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {item.campaign.name}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${badge.pill}`}
                        >
                          {item.deliveryStatus}
                        </span>
                      </div>
                      {item.sentAt && (
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                          <Clock className="h-3 w-3 shrink-0" />
                          <span>{new Date(item.sentAt).toLocaleString()}</span>
                        </div>
                      )}
                      {item.messageId && (
                        <div className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          Message ID: {item.messageId}
                        </div>
                      )}
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      </div>
    </ModalShell>
  )
}
