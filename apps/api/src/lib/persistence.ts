import { contactsDb, type ContactRecord, type ContactStatus } from '../routes/contacts.js'
import {
  campaignsDb,
  campaignRecipientsDb,
  templatesDb,
  type CampaignRecord,
  type CampaignRecipientRecord,
  type CampaignStatus,
  type EmailTemplateRecord,
} from '../routes/campaigns.js'
import { surveysDb, type SurveyRecord } from '../routes/surveys.js'
import { activityLogsDb, type ActivityLogRecord } from '../routes/logs.js'
import { usersDb, type UserRecord } from '../routes/auth.js'
import type { UserRole } from '../middleware/rbac.js'

export type StorageMode = 'postgres' | 'sqlite' | 'memory'

export interface PersistenceSnapshot {
  users: UserRecord[]
  contacts: ContactRecord[]
  templates: EmailTemplateRecord[]
  campaigns: CampaignRecord[]
  recipients: CampaignRecipientRecord[]
  surveys: SurveyRecord[]
  activityLogs: ActivityLogRecord[]
}

export type SnapshotRow = Record<string, unknown>

export interface SnapshotRows {
  users?: SnapshotRow[]
  contacts?: SnapshotRow[]
  templates?: SnapshotRow[]
  campaigns?: SnapshotRow[]
  recipients?: SnapshotRow[]
  surveys?: SnapshotRow[]
  activityLogs?: SnapshotRow[]
}

/**
 * Shared persistence contract implemented by the SQLite store (default,
 * synchronous via node:sqlite) and the PostgreSQL store (optional, async
 * via DATABASE_URL). Mutation methods may return a promise on async stores;
 * callers should await the result, which is a no-op for the SQLite store.
 * Webhook deduplication stays synchronous on both stores: the PostgreSQL
 * store serves it from an in-memory set hydrated at startup.
 */
export interface PersistenceStore {
  readonly storageMode: StorageMode
  loadSnapshot(): PersistenceSnapshot | Promise<PersistenceSnapshot>
  saveSnapshot(snapshot: PersistenceSnapshot): void | Promise<void>
  hydrateInMemoryStores(): void | Promise<void>
  syncFromInMemoryStores(): void | Promise<void>
  hasProcessedWebhook(eventId: string): boolean
  recordProcessedWebhook(eventId: string, eventType: string, processedAt?: string): boolean
  close(): void | Promise<void>
}

export function resolveStorageMode(input: {
  databaseUrl?: string | null
  sqliteDbPath?: string | null
}): StorageMode {
  if (input.databaseUrl && input.databaseUrl.trim() !== '') return 'postgres'
  if (
    input.sqliteDbPath &&
    input.sqliteDbPath.trim() !== '' &&
    input.sqliteDbPath.trim() !== ':memory:'
  ) {
    return 'sqlite'
  }
  return 'memory'
}

/** Summarise a DATABASE_URL for logs/readiness without leaking credentials. */
export function summarizeDatabaseUrl(rawUrl: string | undefined | null): string {
  const value = (rawUrl || '').trim()
  if (!value) return 'DATABASE_URL is unset'
  try {
    const parsed = new URL(value)
    const dbName = parsed.pathname.replace(/^\//, '')
    const port = parsed.port ? `:${parsed.port}` : ''
    return `${parsed.protocol}//${parsed.hostname}${port}${dbName ? `/${dbName}` : ''}`
  } catch {
    return 'configured DATABASE_URL'
  }
}

function cellString(value: unknown, fallback = ''): string {
  if (value === null || value === undefined) return fallback
  if (value instanceof Date) return value.toISOString()
  return String(value)
}

function cellOptionalString(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined
  return cellString(value)
}

function parseJsonCell(value: unknown, fallback: unknown): unknown {
  if (value === null || value === undefined) return fallback
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return fallback
    }
  }
  return value
}

/**
 * Map raw table rows (SQLite column names or PostgreSQL migration column
 * names) onto the shared snapshot shape. PostgreSQL drivers may hand back
 * Date objects for TIMESTAMPTZ columns and parsed objects/arrays for JSONB
 * columns; SQLite always returns strings, so both shapes are normalised here
 * to keep adapter parity exact.
 */
export function snapshotFromRows(rows: SnapshotRows): PersistenceSnapshot {
  const users: UserRecord[] = (rows.users ?? []).map((row) => ({
    id: cellString(row.id),
    email: cellString(row.email),
    full_name: cellString(row.full_name),
    role: cellString(row.role) as UserRole,
    is_active: Boolean(row.is_active),
    password_hash: cellString(row.password_hash),
    created_at: cellString(row.created_at),
    updated_at: cellString(row.updated_at),
  }))

  const contacts: ContactRecord[] = (rows.contacts ?? []).map((row) => ({
    id: cellString(row.id),
    email: cellString(row.email),
    first_name: cellString(row.first_name),
    last_name: cellString(row.last_name),
    organization: cellString(row.organization),
    district: cellString(row.district),
    job_role: cellString(row.job_role),
    audience_tag: cellString(row.audience_tag) || 'educators',
    status: cellString(row.status) as ContactStatus,
    unsubscribe_token: cellString(row.unsubscribe_token),
    notes: cellString(row.notes),
    last_contacted_at: cellOptionalString(row.last_contacted_at),
    created_by: cellString(row.created_by),
    created_at: cellString(row.created_at),
    updated_at: cellString(row.updated_at),
  }))

  const templates: EmailTemplateRecord[] = (rows.templates ?? []).map((row) => ({
    id: cellString(row.id),
    name: cellString(row.name),
    subject_template: cellString(row.subject_template),
    body_html: cellOptionalString(row.body_html),
    body_text: cellOptionalString(row.body_text),
    created_by: cellString(row.created_by),
    created_at: cellString(row.created_at),
    updated_at: cellString(row.updated_at),
  }))

  const campaigns: CampaignRecord[] = (rows.campaigns ?? []).map((row) => ({
    id: cellString(row.id),
    name: cellString(row.name),
    template_id: cellString(row.template_id),
    // SQLite column is scheduled_at; migration 001 names it scheduled_for.
    target_audience_tag: cellString(row.target_audience_tag),
    status: cellString(row.status) as CampaignStatus,
    scheduled_at: cellOptionalString(row.scheduled_at ?? row.scheduled_for),
    batch_size: Number(row.batch_size),
    created_by: cellString(row.created_by),
    reviewed_by: cellOptionalString(row.reviewed_by),
    reviewed_at: cellOptionalString(row.reviewed_at),
    review_notes: cellOptionalString(row.review_notes),
    created_at: cellString(row.created_at),
    updated_at: cellString(row.updated_at),
  }))

  const recipients: CampaignRecipientRecord[] = (rows.recipients ?? []).map((row) => ({
    id: cellString(row.id),
    campaign_id: cellString(row.campaign_id),
    contact_id: cellString(row.contact_id),
    email: cellString(row.email),
    personalized_subject: cellString(row.personalized_subject),
    personalized_body: cellString(row.personalized_body),
    delivery_status: cellString(row.delivery_status) as CampaignRecipientRecord['delivery_status'],
    provider_message_id: cellOptionalString(row.provider_message_id),
    error_message: cellOptionalString(row.error_message),
    retry_count: row.retry_count != null ? Number(row.retry_count) : 0,
    next_retry_at: cellOptionalString(row.next_retry_at),
    sent_at: cellOptionalString(row.sent_at),
    delivered_at: cellOptionalString(row.delivered_at),
    bounced_at: cellOptionalString(row.bounced_at),
    created_at: cellOptionalString(row.created_at),
  }))

  const surveys: SurveyRecord[] = (rows.surveys ?? []).map((row) => {
    // SQLite column is grade_levels_json (TEXT); migration 002 uses a JSONB
    // grade_levels column, which drivers return already parsed.
    const parsedGrades = parseJsonCell(row.grade_levels ?? row.grade_levels_json, [])
    const gradeLevels = Array.isArray(parsedGrades) ? parsedGrades.map(String) : []
    return {
      id: cellString(row.id),
      email: cellString(row.email),
      first_name: cellString(row.first_name),
      last_name: cellString(row.last_name),
      organization: cellString(row.organization),
      district: cellString(row.district),
      job_role: cellString(row.job_role),
      audience_tag: cellString(row.audience_tag),
      grade_levels: gradeLevels,
      estimated_students: row.estimated_students != null ? Number(row.estimated_students) : undefined,
      notes: cellOptionalString(row.notes) ?? '',
      consent_outreach: Boolean(row.consent_outreach),
      status: cellString(row.status) as SurveyRecord['status'],
      submitted_at: cellString(row.submitted_at),
    }
  })

  const activityLogs: ActivityLogRecord[] = (rows.activityLogs ?? []).map((row) => {
    // SQLite column is metadata_json (TEXT); migration 001 uses JSONB metadata.
    const parsedMeta = parseJsonCell(row.metadata ?? row.metadata_json, {})
    const metadata =
      parsedMeta && typeof parsedMeta === 'object' && !Array.isArray(parsedMeta)
        ? (parsedMeta as Record<string, unknown>)
        : {}
    return {
      id: cellString(row.id),
      actor_id: row.actor_id != null ? cellString(row.actor_id) : null,
      actor_name: cellOptionalString(row.actor_name),
      action: cellString(row.action),
      entity_type: cellString(row.entity_type),
      entity_id: row.entity_id != null ? cellString(row.entity_id) : null,
      metadata,
      created_at: cellString(row.created_at),
    }
  })

  return { users, contacts, templates, campaigns, recipients, surveys, activityLogs }
}

/** Deep-copy the current in-memory route stores into a snapshot. */
export function captureInMemorySnapshot(): PersistenceSnapshot {
  return JSON.parse(
    JSON.stringify({
      users: usersDb,
      contacts: contactsDb,
      templates: templatesDb,
      campaigns: campaignsDb,
      recipients: campaignRecipientsDb,
      surveys: surveysDb,
      activityLogs: activityLogsDb,
    })
  ) as PersistenceSnapshot
}

/** Replace the in-memory route stores with a loaded snapshot. */
export function hydrateInMemoryStoresFromSnapshot(snap: PersistenceSnapshot): void {
  usersDb.splice(0, usersDb.length, ...snap.users)
  contactsDb.splice(0, contactsDb.length, ...snap.contacts)
  if (snap.templates.length > 0) {
    templatesDb.splice(0, templatesDb.length, ...snap.templates)
  }
  campaignsDb.splice(0, campaignsDb.length, ...snap.campaigns)
  campaignRecipientsDb.splice(0, campaignRecipientsDb.length, ...snap.recipients)
  surveysDb.splice(0, surveysDb.length, ...snap.surveys)
  activityLogsDb.splice(0, activityLogsDb.length, ...snap.activityLogs)
}
