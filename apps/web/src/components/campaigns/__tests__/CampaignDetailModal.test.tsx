import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { store, buildCampaignRecipientsCsv } from '../../../lib/store'
import { hasPermission } from '../../../lib/rbac'
import { CampaignDetailModal } from '../CampaignDetailModal'
import type { Campaign, Contact, EmailTemplate } from '../../../types'

function seedScenario() {
  localStorage.clear()
  store.resetToDefault()

  store.addContact({
    email: 'active@school.edu',
    first_name: 'Active',
    organization: 'North High',
    status: 'active',
  })
  store.addContact({
    email: 'bounced@school.edu',
    first_name: 'Bounced',
    organization: 'South High',
    status: 'bounced',
  })
  store.addContact({
    email: 'optout@school.edu',
    first_name: 'Opted Out',
    organization: 'West High',
    status: 'unsubscribed',
  })

  const contacts = store.getContacts()
  const active = contacts.find((c) => c.email === 'active@school.edu')!
  const bounced = contacts.find((c) => c.email === 'bounced@school.edu')!
  const optout = contacts.find((c) => c.email === 'optout@school.edu')!

  const template = store.addTemplate({
    name: 'Retry Template',
    subject_template: 'Hello {{first_name}}',
    body_html: '<p>Hello</p><a href="{{unsubscribe_url}}">Unsubscribe</a>',
    body_text: 'Hello {{unsubscribe_url}}',
  })

  const campaign = store.addCampaign({
    name: 'Retry Failed Campaign',
    template_id: template.id,
    batch_size: 10,
    created_by: 'usr-1',
  })

  store.enqueueRecipient({
    id: 'rcp-active-failed',
    campaign_id: campaign.id,
    contact_id: active.id,
    delivery_status: 'failed',
    error_message: 'Provider timeout, retry later',
    sent_at: '2026-10-01T12:00:00Z',
    retry_count: 3,
  })
  store.enqueueRecipient({
    id: 'rcp-bounced-contact-failed',
    campaign_id: campaign.id,
    contact_id: bounced.id,
    delivery_status: 'failed',
    error_message: 'Temporary provider error',
    retry_count: 3,
  })
  store.enqueueRecipient({
    id: 'rcp-optout-contact-failed',
    campaign_id: campaign.id,
    contact_id: optout.id,
    delivery_status: 'failed',
    error_message: 'Temporary provider error',
    retry_count: 3,
  })
  store.enqueueRecipient({
    id: 'rcp-bounced',
    campaign_id: campaign.id,
    contact_id: active.id,
    delivery_status: 'bounced',
  })
  store.enqueueRecipient({
    id: 'rcp-complained',
    campaign_id: campaign.id,
    contact_id: active.id,
    delivery_status: 'complained',
  })
  store.enqueueRecipient({
    id: 'rcp-unsubscribed',
    campaign_id: campaign.id,
    contact_id: active.id,
    delivery_status: 'unsubscribed',
  })
  store.enqueueRecipient({
    id: 'rcp-delivered',
    campaign_id: campaign.id,
    contact_id: active.id,
    delivery_status: 'delivered',
    sent_at: '2026-10-01T11:00:00Z',
  })

  return { campaign, template, contacts: store.getContacts(), active, bounced, optout }
}

function renderModal(campaign: Campaign, template: EmailTemplate, contacts: Contact[], userRole: 'marketing_lead' | 'marketing_intern' | 'administrator', onUpdated = vi.fn(), onToast = vi.fn()) {
  return render(
    <CampaignDetailModal
      campaign={campaign}
      template={template}
      contacts={contacts}
      userRole={userRole}
      onClose={() => {}}
      onUpdated={onUpdated}
      onToast={onToast}
    />
  )
}

describe('CampaignDetailModal recipient CSV export and failed retry', () => {
  beforeEach(() => {
    seedScenario()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    const urlRecord = URL as unknown as Record<string, unknown>
    delete urlRecord.createObjectURL
    delete urlRecord.revokeObjectURL
  })

  it('builds RFC-4180 CSV with email, status, sent_at, and error_message', () => {
    const contacts = store.getContacts()
    const campaign = store.getCampaigns()[0]
    const recipients = store.getRecipientsForCampaign(campaign.id)
    const csv = buildCampaignRecipientsCsv(recipients, contacts)
    const lines = csv.split('\n')
    expect(lines[0]).toBe('email,status,sent_at,error_message')
    expect(lines).toContain(
      'active@school.edu,failed,2026-10-01T12:00:00Z,"Provider timeout, retry later"'
    )
    expect(lines).toContain('active@school.edu,delivered,2026-10-01T11:00:00Z,')
    expect(lines).toContain('bounced@school.edu,failed,,Temporary provider error')
  })

  it('enforces campaigns:retry_failed RBAC for Lead and Admin only', () => {
    expect(hasPermission('marketing_intern', 'campaigns:retry_failed')).toBe(false)
    expect(hasPermission('marketing_lead', 'campaigns:retry_failed')).toBe(true)
    expect(hasPermission('administrator', 'campaigns:retry_failed')).toBe(true)
  })

  it('store retry re-queues only failed recipients for active contacts', () => {
    const campaign = store.getCampaigns()[0]
    const res = store.retryFailedCampaignRecipients(campaign.id)
    expect(res.success).toBe(true)
    expect(res.retriedCount).toBe(1)
    expect(res.skippedSuppressedCount).toBe(2)

    const byId = new Map(
      store.getRecipientsForCampaign(campaign.id).map((r) => [r.id, r])
    )
    expect(byId.get('rcp-active-failed')?.delivery_status).toBe('queued')
    expect(byId.get('rcp-active-failed')?.error_message).toBeUndefined()
    expect(byId.get('rcp-active-failed')?.sent_at).toBeUndefined()
    expect(byId.get('rcp-active-failed')?.retry_count).toBe(0)
    // Suppression invariants
    expect(byId.get('rcp-bounced-contact-failed')?.delivery_status).toBe('failed')
    expect(byId.get('rcp-optout-contact-failed')?.delivery_status).toBe('failed')
    expect(byId.get('rcp-bounced')?.delivery_status).toBe('bounced')
    expect(byId.get('rcp-complained')?.delivery_status).toBe('complained')
    expect(byId.get('rcp-unsubscribed')?.delivery_status).toBe('unsubscribed')
    expect(byId.get('rcp-delivered')?.delivery_status).toBe('delivered')
  })

  it('exports recipients CSV from the modal for a Lead', async () => {
    const campaign = store.getCampaigns()[0]
    const template = store.getTemplates().find((t) => t.id === campaign.template_id)!
    let capturedText = ''
    const createObjectURL = vi.fn((blob: Blob) => {
      void blob.text().then((text) => {
        capturedText = text
      })
      return 'blob:mock-recipients'
    })
    const revokeObjectURL = vi.fn()
    const urlRecord = URL as unknown as Record<string, unknown>
    urlRecord.createObjectURL = createObjectURL
    urlRecord.revokeObjectURL = revokeObjectURL
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const onToast = vi.fn()
    const { getByRole } = renderModal(
      campaign,
      template,
      store.getContacts(),
      'marketing_lead',
      vi.fn(),
      onToast
    )

    fireEvent.click(getByRole('button', { name: /Export Recipients CSV/i }))

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-recipients')
    expect(anchorClick).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => {
      expect(capturedText).toContain('email,status,sent_at,error_message')
    })
    expect(capturedText).toContain('active@school.edu,failed')
    expect(onToast).toHaveBeenCalledWith('success', expect.stringContaining('Exported'))
  })

  it('allows a Lead to retry failed deliveries from the modal', () => {
    const campaign = store.getCampaigns()[0]
    const template = store.getTemplates().find((t) => t.id === campaign.template_id)!
    const onUpdated = vi.fn()
    const onToast = vi.fn()
    const { getByRole } = renderModal(
      campaign,
      template,
      store.getContacts(),
      'marketing_lead',
      onUpdated,
      onToast
    )

    fireEvent.click(getByRole('button', { name: /Retry Failed/i }))

    expect(onUpdated).toHaveBeenCalled()
    expect(onToast).toHaveBeenCalledWith('success', expect.stringContaining('Re-queued 1'))
    const updated = store
      .getRecipientsForCampaign(campaign.id)
      .find((r) => r.id === 'rcp-active-failed')!
    expect(updated.delivery_status).toBe('queued')
  })

  it('hides the retry action from Interns but keeps CSV export available', () => {
    const campaign = store.getCampaigns()[0]
    const template = store.getTemplates().find((t) => t.id === campaign.template_id)!
    const { getByRole, getByText, queryByRole } = renderModal(
      campaign,
      template,
      store.getContacts(),
      'marketing_intern'
    )

    expect(queryByRole('button', { name: /Retry Failed/i })).toBeNull()
    expect(getByText(/Retry Failed Requires Lead \/ Admin/i)).toBeTruthy()
    expect(getByRole('button', { name: /Export Recipients CSV/i })).toBeTruthy()
  })
})
