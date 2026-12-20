import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadConfig } from '../lib/config.js'
import {
  SqliteStore,
  closePersistence,
  getActiveStore,
  getStorageMode,
  initPersistenceAsync,
  syncPersistence,
} from '../lib/sqliteStore.js'
import {
  PostgresStore,
  createPostgresStore,
  type PgPoolLike,
  type PgQueryResult,
} from '../lib/postgresStore.js'
import { resolveStorageMode, summarizeDatabaseUrl, type PersistenceSnapshot } from '../lib/persistence.js'
import { usersDb } from '../routes/auth.js'
import { contactsDb } from '../routes/contacts.js'
import { campaignsDb, campaignRecipientsDb, templatesDb } from '../routes/campaigns.js'
import { surveysDb } from '../routes/surveys.js'
import { activityLogsDb } from '../routes/logs.js'
import { evaluateReadiness } from '../routes/system.js'

const tempDirs: string[] = []

function makeTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmas-reach-pg-parity-'))
  tempDirs.push(dir)
  return path.join(dir, 'reach.sqlite')
}

function keyFor(table: string, row: Record<string, unknown>): string {
  if (table === 'processed_webhooks') return String(row.event_id)
  if (table === 'campaign_recipients') return `${row.campaign_id}::${row.contact_id}`
  return String(row.id)
}

/**
 * Minimal in-memory executor that understands exactly the SQL shapes the
 * PostgreSQL adapter emits (BEGIN/COMMIT, CREATE, SELECT *, DELETE, and
 * INSERT ... VALUES ($1, ...)). It lets the parity tests run without a live
 * PostgreSQL server while still exercising placeholder style, column lists,
 * conflict handling, and row mapping.
 */
class FakePgExecutor implements PgPoolLike {
  public readonly tables = new Map<string, Map<string, Record<string, unknown>>>()
  public readonly queries: string[] = []
  public ended = false

  private table(name: string): Map<string, Record<string, unknown>> {
    let existing = this.tables.get(name)
    if (!existing) {
      existing = new Map()
      this.tables.set(name, existing)
    }
    return existing
  }

  async query(text: string, params: unknown[] = []): Promise<PgQueryResult> {
    const sql = text.replace(/\s+/g, ' ').trim()
    this.queries.push(sql)

    if (/^(BEGIN|COMMIT|ROLLBACK)\b/i.test(sql)) return { rows: [], rowCount: 0 }
    if (/^CREATE (TABLE|INDEX|UNIQUE INDEX)/i.test(sql)) return { rows: [], rowCount: 0 }

    let match = sql.match(/^SELECT event_id FROM processed_webhooks(?: WHERE event_id = \$1)?/i)
    if (match) {
      const all = [...this.table('processed_webhooks').values()]
      const rows = params[0] ? all.filter((r) => r.event_id === params[0]) : all
      return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length }
    }

    match = sql.match(/^SELECT \* FROM (\w+)/i)
    if (match) {
      let rows = [...this.table(match[1]).values()]
      if (/LIMIT 2000/i.test(sql)) rows = rows.slice(0, 2000)
      return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length }
    }

    match = sql.match(/^DELETE FROM (\w+)/i)
    if (match) {
      this.table(match[1]).clear()
      return { rows: [], rowCount: 0 }
    }

    match = sql.match(/^INSERT INTO (\w+) \(([^)]+)\) VALUES \(([^)]+)\)/i)
    if (match) {
      const tableName = match[1]
      const columns = match[2].split(',').map((c) => c.trim())
      const placeholders = match[3].split(',').map((c) => c.trim())
      for (const placeholder of placeholders) {
        if (!/^\$\d+$/.test(placeholder)) {
          throw new Error(`Fake executor expected $n placeholders, got: ${placeholder}`)
        }
      }
      const row: Record<string, unknown> = {}
      columns.forEach((column, index) => {
        row[column] = params[index]
      })
      const key = keyFor(tableName, row)
      const table = this.table(tableName)
      if (table.has(key)) {
        if (/ON CONFLICT.*DO NOTHING/i.test(sql)) return { rows: [], rowCount: 0 }
        if (/ON CONFLICT.*DO UPDATE/i.test(sql)) {
          table.set(key, { ...table.get(key), ...row })
          return { rows: [], rowCount: 1 }
        }
        throw new Error(`duplicate key in fake table ${tableName}: ${key}`)
      }
      table.set(key, row)
      return { rows: [], rowCount: 1 }
    }

    throw new Error(`Unsupported SQL in fake executor: ${sql}`)
  }

  async connect() {
    return {
      query: (text: string, params?: unknown[]) => this.query(text, params),
      release: () => undefined,
    }
  }

  async end(): Promise<void> {
    this.ended = true
  }
}

function sampleSnapshot(): PersistenceSnapshot {
  const now = '2026-01-15T10:00:00.000Z'
  const retryAt = '2026-01-15T11:00:00.000Z'
  return {
    users: [
      {
        id: 'usr_admin_1',
        email: 'admin@outreach.org',
        full_name: 'Admin One',
        role: 'administrator',
        is_active: true,
        password_hash: 'scrypt$hash',
        created_at: now,
        updated_at: now,
      },
    ],
    contacts: [
      {
        id: 'cnt_parity_1',
        email: 'principal@school.edu',
        first_name: 'Ada',
        last_name: 'Lovelace',
        organization: 'Oak Ridge High',
        district: 'North District',
        job_role: 'Principal',
        audience_tag: 'high_school',
        status: 'active',
        unsubscribe_token: 'tok_parity_1',
        notes: 'Met at conference',
        last_contacted_at: undefined,
        created_by: 'usr_admin_1',
        created_at: now,
        updated_at: now,
      },
    ],
    templates: [
      {
        id: 'tmpl_parity_1',
        name: 'Spring STEM',
        subject_template: 'Hello {{first_name}}',
        body_html: '<p>Hello</p>',
        body_text: 'Hello',
        created_by: 'usr_admin_1',
        created_at: now,
        updated_at: now,
      },
    ],
    campaigns: [
      {
        id: 'cmp_parity_1',
        name: 'Fall Outreach',
        template_id: 'tmpl_parity_1',
        target_audience_tag: 'high_school',
        status: 'approved',
        scheduled_at: undefined,
        batch_size: 25,
        created_by: 'usr_admin_1',
        reviewed_by: 'usr_admin_1',
        reviewed_at: now,
        review_notes: 'Looks good',
        created_at: now,
        updated_at: now,
      },
    ],
    recipients: [
      {
        id: 'rcp_parity_1',
        campaign_id: 'cmp_parity_1',
        contact_id: 'cnt_parity_1',
        email: 'principal@school.edu',
        personalized_subject: 'Hello Ada',
        personalized_body: 'Body',
        delivery_status: 'queued',
        provider_message_id: 're_msg_1',
        error_message: undefined,
        retry_count: 2,
        next_retry_at: retryAt,
        sent_at: undefined,
        delivered_at: undefined,
        bounced_at: undefined,
        created_at: now,
      },
    ],
    surveys: [
      {
        id: 'srv_parity_1',
        email: 'teacher@school.edu',
        first_name: 'Grace',
        last_name: 'Hopper',
        organization: 'Oak Ridge High',
        district: 'North District',
        job_role: 'Teacher',
        audience_tag: 'educators',
        grade_levels: ['9-12'],
        estimated_students: 120,
        notes: '',
        consent_outreach: true,
        status: 'pending_review',
        submitted_at: now,
      },
    ],
    activityLogs: [
      {
        id: 'log_parity_1',
        actor_id: 'usr_admin_1',
        actor_name: 'Admin One',
        action: 'campaign.approved',
        entity_type: 'campaign',
        entity_id: 'cmp_parity_1',
        metadata: { batch_size: 25 },
        created_at: now,
      },
    ],
  }
}

function normalizeSnapshot(snapshot: PersistenceSnapshot): unknown {
  const cloned = JSON.parse(JSON.stringify(snapshot)) as Record<string, Array<Record<string, unknown>>>
  for (const key of Object.keys(cloned)) {
    cloned[key].sort((a, b) => String(a.id).localeCompare(String(b.id)))
  }
  return cloned
}

function clearInMemoryStores(): void {
  usersDb.length = 0
  contactsDb.length = 0
  templatesDb.length = 0
  campaignsDb.length = 0
  campaignRecipientsDb.length = 0
  surveysDb.length = 0
  activityLogsDb.length = 0
}

beforeEach(() => {
  closePersistence()
  clearInMemoryStores()
})

afterEach(async () => {
  await closePersistence()
  clearInMemoryStores()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('Persistence parity across SQLite and PostgreSQL adapters', () => {
  it('round-trips the same snapshot through both adapters with identical results', async () => {
    const snapshot = sampleSnapshot()

    const sqliteStore = new SqliteStore(makeTempDbPath())
    try {
      sqliteStore.saveSnapshot(snapshot)
      const fromSqlite = normalizeSnapshot(sqliteStore.loadSnapshot())
      expect(fromSqlite).toEqual(normalizeSnapshot(snapshot))

      const fake = new FakePgExecutor()
      const pgStore = new PostgresStore(fake)
      await pgStore.saveSnapshot(snapshot)
      await pgStore.flushPendingWrites()
      const fromPostgres = normalizeSnapshot(await pgStore.loadSnapshot())

      expect(fromPostgres).toEqual(fromSqlite)
      await pgStore.close()
    } finally {
      sqliteStore.close()
    }
  })

  it('emits PostgreSQL placeholder SQL inside a transaction using migration column names', async () => {
    const fake = new FakePgExecutor()
    const pgStore = new PostgresStore(fake)
    await pgStore.saveSnapshot(sampleSnapshot())
    await pgStore.flushPendingWrites()

    expect(fake.queries.some((q) => q === 'BEGIN')).toBe(true)
    expect(fake.queries.some((q) => q === 'COMMIT')).toBe(true)

    const insertUser = fake.queries.find((q) => q.startsWith('INSERT INTO users'))
    expect(insertUser).toContain('$1')
    expect(insertUser).toContain('$8')
    expect(insertUser).not.toContain('?')

    const insertCampaign = fake.queries.find((q) => q.startsWith('INSERT INTO campaigns'))
    expect(insertCampaign).toContain('scheduled_for')

    const insertSurvey = fake.queries.find((q) => q.startsWith('INSERT INTO surveys'))
    expect(insertSurvey).toContain('grade_levels')
    expect(insertSurvey).not.toContain('grade_levels_json')

    const insertLog = fake.queries.find((q) => q.startsWith('INSERT INTO activity_logs'))
    expect(insertLog).toContain('metadata, created_at')
    expect(insertLog).not.toContain('metadata_json')

    const insertRecipient = fake.queries.find((q) => q.startsWith('INSERT INTO campaign_recipients'))
    expect(insertRecipient).toContain('ON CONFLICT (campaign_id, contact_id) DO UPDATE')
    await pgStore.close()
  })

  it('hydrates in-memory stores from PostgreSQL and syncs them back', async () => {
    const snapshot = sampleSnapshot()
    usersDb.push(...snapshot.users)
    contactsDb.push(...snapshot.contacts)
    templatesDb.push(...snapshot.templates)
    campaignsDb.push(...snapshot.campaigns)
    campaignRecipientsDb.push(...snapshot.recipients)
    surveysDb.push(...snapshot.surveys)
    activityLogsDb.push(...snapshot.activityLogs)

    const fake = new FakePgExecutor()
    const pgStore = new PostgresStore(fake)
    await pgStore.syncFromInMemoryStores()
    await pgStore.flushPendingWrites()

    clearInMemoryStores()
    expect(contactsDb).toHaveLength(0)

    await pgStore.hydrateInMemoryStores()
    expect(usersDb).toHaveLength(1)
    expect(contactsDb).toHaveLength(1)
    expect(contactsDb[0].email).toBe('principal@school.edu')
    expect(campaignsDb[0].reviewed_by).toBe('usr_admin_1')
    expect(campaignRecipientsDb[0].retry_count).toBe(2)
    expect(surveysDb[0].grade_levels).toEqual(['9-12'])
    expect(activityLogsDb[0].metadata).toEqual({ batch_size: 25 })
    await pgStore.close()
  })

  it('deduplicates processed webhooks across store instances backed by the same database', async () => {
    const fake = new FakePgExecutor()
    const first = new PostgresStore(fake)
    expect(first.recordProcessedWebhook('evt_pg_1', 'delivered')).toBe(true)
    expect(first.recordProcessedWebhook('evt_pg_1', 'delivered')).toBe(false)
    expect(first.hasProcessedWebhook('evt_pg_1')).toBe(true)
    await first.flushPendingWrites()
    await first.close()

    const reopened = new PostgresStore(fake)
    await reopened.hydrateInMemoryStores()
    expect(reopened.hasProcessedWebhook('evt_pg_1')).toBe(true)
    expect(reopened.recordProcessedWebhook('evt_pg_1', 'delivered')).toBe(false)
    await reopened.close()
  })

  it('works with a plain executor that has no pool connect()', async () => {
    const fake = new FakePgExecutor()
    const pgStore = new PostgresStore({ query: (text, params) => fake.query(text, params) })
    await pgStore.saveSnapshot(sampleSnapshot())
    const loaded = await pgStore.loadSnapshot()
    expect(normalizeSnapshot(loaded)).toEqual(normalizeSnapshot(sampleSnapshot()))
    await pgStore.close()
  })
})

describe('Storage mode selection', () => {
  it('activates the PostgreSQL adapter through initPersistenceAsync when a pool is configured', async () => {
    const fake = new FakePgExecutor()
    const store = await initPersistenceAsync({ pgPool: fake })
    expect(store?.storageMode).toBe('postgres')
    expect(getActiveStore()?.storageMode).toBe('postgres')
    expect(getStorageMode()).toBe('postgres')

    usersDb.push(...sampleSnapshot().users)
    contactsDb.push(...sampleSnapshot().contacts)
    await syncPersistence()

    const loaded = await store!.loadSnapshot()
    expect(loaded.users).toHaveLength(1)
    expect(loaded.contacts[0].email).toBe('principal@school.edu')

    await closePersistence()
    expect(getStorageMode()).toBe('memory')
  })

  it('parses DATABASE_URL in config and reports postgres storage mode without leaking credentials', () => {
    const config = loadConfig({
      DATABASE_URL: 'postgresql://user:secretpass@db.example.com:5432/tmas_reach',
      SQLITE_DB_PATH: '/data/tmas-reach.sqlite',
    })
    expect(config.databaseUrl).toBe('postgresql://user:secretpass@db.example.com:5432/tmas_reach')
    expect(resolveStorageMode(config)).toBe('postgres')
    expect(summarizeDatabaseUrl(config.databaseUrl)).toBe('postgresql://db.example.com:5432/tmas_reach')
    expect(summarizeDatabaseUrl(config.databaseUrl)).not.toContain('secretpass')

    const report = evaluateReadiness(config)
    expect(report.storageMode).toBe('postgres')
    const persistenceCheck = report.checks.find((c) => c.id === 'persistence')
    expect(persistenceCheck?.status).toBe('pass')
    expect(persistenceCheck?.envVar).toBe('DATABASE_URL')
    expect(persistenceCheck?.detail).toContain('db.example.com:5432/tmas_reach')
    expect(persistenceCheck?.detail).not.toContain('secretpass')
  })

  it('reports sqlite and memory storage modes when DATABASE_URL is unset', () => {
    const sqliteReport = evaluateReadiness(loadConfig({ SQLITE_DB_PATH: '/data/tmas-reach.sqlite' }))
    expect(sqliteReport.storageMode).toBe('sqlite')
    expect(sqliteReport.checks.find((c) => c.id === 'persistence')?.status).toBe('pass')

    const memoryConfig = loadConfig({})
    expect(memoryConfig.databaseUrl).toBeUndefined()
    const memoryReport = evaluateReadiness(memoryConfig)
    expect(memoryReport.storageMode).toBe('memory')
    const persistenceCheck = memoryReport.checks.find((c) => c.id === 'persistence')
    expect(persistenceCheck?.status).toBe('fail')
    expect(persistenceCheck?.detail).toContain('DATABASE_URL')
  })
})

// Live-database parity check; runs only when TEST_DATABASE_URL is provided.
describe.skipIf(!process.env.TEST_DATABASE_URL)('PostgreSQL adapter against a live database', () => {
  it('round-trips a snapshot through a real PostgreSQL server', async () => {
    const store = await createPostgresStore(process.env.TEST_DATABASE_URL!)
    try {
      await store.saveSnapshot(sampleSnapshot())
      await store.flushPendingWrites()
      const loaded = normalizeSnapshot(await store.loadSnapshot())
      expect(loaded).toEqual(normalizeSnapshot(sampleSnapshot()))
    } finally {
      await store.close()
    }
  })
})
