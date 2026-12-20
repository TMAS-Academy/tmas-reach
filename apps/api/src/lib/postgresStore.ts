import {
  captureInMemorySnapshot,
  hydrateInMemoryStoresFromSnapshot,
  snapshotFromRows,
  summarizeDatabaseUrl,
  type PersistenceSnapshot,
  type PersistenceStore,
  type StorageMode,
} from './persistence.js'

export interface PgQueryResult<R extends Record<string, unknown> = Record<string, unknown>> {
  rows: R[]
  rowCount?: number | null
}

export interface PgExecutor {
  query(text: string, params?: unknown[]): Promise<PgQueryResult>
  end?: () => Promise<void> | void
}

export interface PgClientLike extends PgExecutor {
  release(): void
}

export interface PgPoolLike extends PgExecutor {
  connect(): Promise<PgClientLike>
}

export interface PostgresStoreOptions {
  databaseUrl?: string
  /** Set when this store created the pool and should end it on close(). */
  ownsExecutor?: boolean
  /** Called when a queued snapshot write fails; the error is also kept for getLastSyncError(). */
  onSyncError?: (error: Error) => void
}

/**
 * Fallback schema used when the adapter runs against an empty database.
 * Column names follow db/migrations/001_initial_schema.sql and
 * 002_auth_and_delivery_metadata.sql (plus the recipient delivery columns
 * added by 003_app_storage_alignment.sql); identifier columns are TEXT
 * because the API generates prefixed ids such as `usr_<uuid>`.
 */
export const POSTGRES_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'marketing_intern',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  password_hash TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  first_name TEXT,
  last_name TEXT,
  organization TEXT,
  district TEXT,
  job_role TEXT,
  audience_tag TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  unsubscribe_token TEXT UNIQUE NOT NULL,
  notes TEXT,
  last_contacted_at TIMESTAMPTZ,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contacts_email ON contacts(email);
CREATE INDEX IF NOT EXISTS idx_contacts_status ON contacts(status);
CREATE INDEX IF NOT EXISTS idx_contacts_audience ON contacts(audience_tag);
CREATE TABLE IF NOT EXISTS email_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  subject_template TEXT NOT NULL,
  body_html TEXT,
  body_text TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  template_id TEXT NOT NULL,
  target_audience_tag TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  scheduled_for TIMESTAMPTZ,
  batch_size INT NOT NULL DEFAULT 50,
  created_by TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS campaign_recipients (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  personalized_subject TEXT NOT NULL DEFAULT '',
  personalized_body TEXT NOT NULL DEFAULT '',
  delivery_status TEXT NOT NULL DEFAULT 'queued',
  provider_message_id TEXT,
  error_message TEXT,
  retry_count INT NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  bounced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  UNIQUE (campaign_id, contact_id)
);
CREATE INDEX IF NOT EXISTS idx_recipients_campaign_status ON campaign_recipients(campaign_id, delivery_status);
CREATE TABLE IF NOT EXISTS surveys (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  organization TEXT NOT NULL,
  district TEXT,
  job_role TEXT NOT NULL,
  audience_tag TEXT NOT NULL,
  grade_levels JSONB NOT NULL DEFAULT '[]'::JSONB,
  estimated_students INT,
  notes TEXT,
  consent_outreach BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending_review',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_surveys_status ON surveys(status);
CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_name TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at DESC);
CREATE TABLE IF NOT EXISTS processed_webhooks (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`

function placeholders(count: number): string {
  return Array.from({ length: count }, (_, i) => `$${i + 1}`).join(', ')
}

/**
 * PostgreSQL adapter for the shared PersistenceStore contract. It mirrors
 * the SQLite store's full-snapshot replace semantics (delete all rows, then
 * re-insert from the in-memory snapshot) inside a single transaction, using
 * the table and column names from db/migrations/001 + 002 (+ 003).
 */
export class PostgresStore implements PersistenceStore {
  public readonly storageMode: StorageMode = 'postgres'
  /** Alias for storageMode, kept for callers that probe `.mode`. */
  public readonly mode: StorageMode = 'postgres'
  public readonly databaseUrl?: string

  private readonly executor: PgExecutor
  private readonly pool?: PgPoolLike
  private readonly ownsExecutor: boolean
  private readonly onSyncError?: (error: Error) => void
  private readonly processedWebhookIds = new Set<string>()
  private writeQueue: Promise<void> = Promise.resolve()
  private lastSyncError: Error | null = null
  private schemaReady: Promise<void> | null = null
  private closed = false

  constructor(executor: PgPoolLike | PgExecutor, options: PostgresStoreOptions = {}) {
    this.executor = executor
    this.pool = 'connect' in executor ? (executor as PgPoolLike) : undefined
    this.ownsExecutor = options.ownsExecutor ?? false
    this.onSyncError = options.onSyncError
    this.databaseUrl = options.databaseUrl
  }

  /** Credential-free summary of the configured DATABASE_URL, for logs/readiness. */
  public get databaseUrlSummary(): string {
    return summarizeDatabaseUrl(this.databaseUrl)
  }

  public getLastSyncError(): Error | null {
    return this.lastSyncError
  }

  private ensureSchema(): Promise<void> {
    if (!this.schemaReady) {
      this.schemaReady = this.executor.query(POSTGRES_SCHEMA_SQL).then(() => undefined)
      this.schemaReady.catch(() => {
        this.schemaReady = null
      })
    }
    return this.schemaReady
  }

  private async withClient<T>(fn: (client: PgExecutor) => Promise<T>): Promise<T> {
    await this.ensureSchema()
    if (this.pool) {
      const client = await this.pool.connect()
      try {
        return await fn(client)
      } finally {
        client.release()
      }
    }
    return fn(this.executor)
  }

  public async loadSnapshot(): Promise<PersistenceSnapshot> {
    return this.withClient(async (client) => {
      const users = (await client.query('SELECT * FROM users ORDER BY created_at ASC')).rows
      const contacts = (await client.query('SELECT * FROM contacts ORDER BY created_at DESC')).rows
      const templates = (
        await client.query('SELECT * FROM email_templates ORDER BY created_at DESC')
      ).rows
      const campaigns = (await client.query('SELECT * FROM campaigns ORDER BY created_at DESC')).rows
      const recipients = (await client.query('SELECT * FROM campaign_recipients')).rows
      const surveys = (await client.query('SELECT * FROM surveys ORDER BY submitted_at DESC')).rows
      const activityLogs = (
        await client.query('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 2000')
      ).rows
      return snapshotFromRows({ users, contacts, templates, campaigns, recipients, surveys, activityLogs })
    })
  }

  public async hydrateInMemoryStores(): Promise<void> {
    const snapshot = await this.loadSnapshot()
    hydrateInMemoryStoresFromSnapshot(snapshot)
    const webhookRows = await this.withClient((client) =>
      client.query('SELECT event_id FROM processed_webhooks')
    )
    this.processedWebhookIds.clear()
    for (const row of webhookRows.rows) {
      if (row && typeof row === 'object' && 'event_id' in row) {
        this.processedWebhookIds.add(String((row as Record<string, unknown>).event_id))
      }
    }
  }

  public saveSnapshot(snapshot: PersistenceSnapshot): Promise<void> {
    return this.enqueueWrite(() => this.saveSnapshotNow(snapshot))
  }

  public syncFromInMemoryStores(): Promise<void> {
    if (this.closed) return Promise.resolve()
    const snapshot = captureInMemorySnapshot()
    return this.enqueueWrite(() => this.saveSnapshotNow(snapshot))
  }

  /** Wait for queued writes; rejects with the first recorded sync error, if any. */
  public async flushPendingWrites(): Promise<void> {
    await this.writeQueue
    if (this.lastSyncError) throw this.lastSyncError
  }

  private enqueueWrite(task: () => Promise<void>): Promise<void> {
    const run = this.writeQueue.then(async () => {
      try {
        await task()
        this.lastSyncError = null
      } catch (err) {
        this.lastSyncError = err instanceof Error ? err : new Error(String(err))
        try {
          this.onSyncError?.(this.lastSyncError)
        } catch {
          // Preserve the original sync failure.
        }
      }
    })
    this.writeQueue = run
    return run
  }

  private async saveSnapshotNow(snapshot: PersistenceSnapshot): Promise<void> {
    await this.withClient(async (client) => {
      await client.query('BEGIN')
      try {
        // Delete in FK-safe order (children before parents), then insert parents first.
        await client.query('DELETE FROM campaign_recipients')
        await client.query('DELETE FROM campaigns')
        await client.query('DELETE FROM email_templates')
        await client.query('DELETE FROM contacts')
        await client.query('DELETE FROM surveys')
        await client.query('DELETE FROM activity_logs')
        await client.query('DELETE FROM users')

        for (const u of snapshot.users) {
          await client.query(
            `INSERT INTO users (id, email, full_name, role, is_active, password_hash, created_at, updated_at)
             VALUES (${placeholders(8)})`,
            [u.id, u.email, u.full_name, u.role, u.is_active, u.password_hash, u.created_at, u.updated_at]
          )
        }

        for (const c of snapshot.contacts) {
          await client.query(
            `INSERT INTO contacts (
               id, email, first_name, last_name, organization, district, job_role,
               audience_tag, status, unsubscribe_token, notes, last_contacted_at,
               created_by, created_at, updated_at
             ) VALUES (${placeholders(15)})`,
            [
              c.id,
              c.email,
              c.first_name ?? '',
              c.last_name ?? '',
              c.organization ?? '',
              c.district ?? '',
              c.job_role ?? '',
              c.audience_tag ?? 'educators',
              c.status,
              c.unsubscribe_token,
              c.notes ?? '',
              c.last_contacted_at ?? null,
              c.created_by,
              c.created_at,
              c.updated_at,
            ]
          )
        }

        for (const t of snapshot.templates) {
          await client.query(
            `INSERT INTO email_templates (id, name, subject_template, body_html, body_text, created_by, created_at, updated_at)
             VALUES (${placeholders(8)})`,
            [
              t.id,
              t.name,
              t.subject_template,
              t.body_html ?? null,
              t.body_text ?? null,
              t.created_by,
              t.created_at,
              t.updated_at,
            ]
          )
        }

        for (const cmp of snapshot.campaigns) {
          await client.query(
            `INSERT INTO campaigns (
               id, name, template_id, target_audience_tag, status, scheduled_for,
               batch_size, created_by, reviewed_by, reviewed_at, review_notes, created_at, updated_at
             ) VALUES (${placeholders(13)})`,
            [
              cmp.id,
              cmp.name,
              cmp.template_id,
              cmp.target_audience_tag,
              cmp.status,
              cmp.scheduled_at ?? null,
              cmp.batch_size,
              cmp.created_by,
              cmp.reviewed_by ?? null,
              cmp.reviewed_at ?? null,
              cmp.review_notes ?? null,
              cmp.created_at,
              cmp.updated_at,
            ]
          )
        }

        for (const r of snapshot.recipients) {
          await client.query(
            `INSERT INTO campaign_recipients (
               id, campaign_id, contact_id, email, personalized_subject, personalized_body,
               delivery_status, provider_message_id, error_message, retry_count, next_retry_at,
               sent_at, delivered_at, bounced_at, created_at
             ) VALUES (${placeholders(15)})
             ON CONFLICT (campaign_id, contact_id) DO UPDATE SET
               delivery_status = EXCLUDED.delivery_status,
               provider_message_id = EXCLUDED.provider_message_id,
               error_message = EXCLUDED.error_message,
               retry_count = EXCLUDED.retry_count,
               next_retry_at = EXCLUDED.next_retry_at,
               sent_at = EXCLUDED.sent_at,
               delivered_at = EXCLUDED.delivered_at,
               bounced_at = EXCLUDED.bounced_at,
               created_at = EXCLUDED.created_at`,
            [
              r.id,
              r.campaign_id,
              r.contact_id,
              r.email,
              r.personalized_subject,
              r.personalized_body,
              r.delivery_status,
              r.provider_message_id ?? null,
              r.error_message ?? null,
              r.retry_count ?? 0,
              r.next_retry_at ?? null,
              r.sent_at ?? null,
              r.delivered_at ?? null,
              r.bounced_at ?? null,
              r.created_at ?? null,
            ]
          )
        }

        for (const s of snapshot.surveys) {
          await client.query(
            `INSERT INTO surveys (
               id, email, first_name, last_name, organization, district, job_role, audience_tag,
               grade_levels, estimated_students, notes, consent_outreach, status, submitted_at
             ) VALUES (${placeholders(14)})`,
            [
              s.id,
              s.email,
              s.first_name,
              s.last_name,
              s.organization,
              s.district ?? '',
              s.job_role,
              s.audience_tag,
              JSON.stringify(s.grade_levels ?? []),
              s.estimated_students ?? null,
              s.notes ?? '',
              s.consent_outreach,
              s.status,
              s.submitted_at,
            ]
          )
        }

        for (const log of snapshot.activityLogs) {
          await client.query(
            `INSERT INTO activity_logs (id, actor_id, actor_name, action, entity_type, entity_id, metadata, created_at)
             VALUES (${placeholders(8)})`,
            [
              log.id,
              log.actor_id,
              log.actor_name ?? null,
              log.action,
              log.entity_type,
              log.entity_id ?? null,
              JSON.stringify(log.metadata ?? {}),
              log.created_at,
            ]
          )
        }

        await client.query('COMMIT')
      } catch (err) {
        try {
          await client.query('ROLLBACK')
        } catch {
          // Preserve the original failure.
        }
        throw err
      }
    })
  }

  public hasProcessedWebhook(eventId: string): boolean {
    return this.processedWebhookIds.has(eventId)
  }

  public recordProcessedWebhook(eventId: string, eventType: string, processedAt = new Date().toISOString()): boolean {
    if (this.closed || this.processedWebhookIds.has(eventId)) return false
    this.processedWebhookIds.add(eventId)
    void this.enqueueWrite(async () => {
      await this.ensureSchema()
      await this.executor.query(
        `INSERT INTO processed_webhooks (event_id, event_type, processed_at)
         VALUES (${placeholders(3)})
         ON CONFLICT (event_id) DO NOTHING`,
        [eventId, eventType, processedAt]
      )
    })
    return true
  }

  public async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    try {
      await this.flushPendingWrites()
    } catch {
      // Flush errors are retained in getLastSyncError(); close must not hang shutdown.
    }
    if (this.ownsExecutor && typeof this.executor.end === 'function') {
      try {
        await this.executor.end()
      } catch {
        // Ignore pool shutdown errors during close.
      }
    }
  }
}

export async function createPgPool(databaseUrl: string): Promise<PgPoolLike> {
  const pg = (await import('pg')) as unknown as {
    Pool: new (config: { connectionString: string }) => PgPoolLike
  }
  return new pg.Pool({ connectionString: databaseUrl })
}

export async function createPostgresStore(
  databaseUrl: string,
  options: { pool?: PgPoolLike; onSyncError?: (error: Error) => void } = {}
): Promise<PostgresStore> {
  const pool = options.pool ?? (await createPgPool(databaseUrl))
  return new PostgresStore(pool, {
    databaseUrl,
    ownsExecutor: !options.pool,
    onSyncError: options.onSyncError,
  })
}
