-- Migration: 003_app_storage_alignment.sql
-- Description: Aligns the PostgreSQL schema with the values the API writes
--              through the optional PostgreSQL storage adapter:
--              * campaign_recipients gains the email/personalized delivery columns
--                and created_at that the adapter persists (see apps/api/src/lib/postgresStore.ts),
--                matching the SQLite schema in apps/api/src/lib/sqliteStore.ts.
--              * email_templates body columns become nullable, as templates
--                may legitimately have only an HTML or only a text body.
--              * Identifier and token columns become TEXT instead of UUID,
--                because the API generates prefixed ids (usr_<uuid>, cnt_<uuid>,
--                tok_<hex>, ...) that are not bare UUIDs. Foreign keys from
--                migration 001 are dropped and re-added around the type change.
--
-- Apply after 001_initial_schema.sql and 002_auth_and_delivery_metadata.sql
-- on any database the API will use via DATABASE_URL.

BEGIN;

-- 1. RECIPIENT DELIVERY COLUMNS
ALTER TABLE campaign_recipients
    ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS personalized_subject TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS personalized_body TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;

-- 2. OPTIONAL TEMPLATE BODIES
ALTER TABLE email_templates
    ALTER COLUMN body_html DROP NOT NULL,
    ALTER COLUMN body_text DROP NOT NULL;

-- 3. IDENTIFIER COLUMNS: UUID -> TEXT
ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_created_by_fkey;
ALTER TABLE email_templates DROP CONSTRAINT IF EXISTS email_templates_created_by_fkey;
ALTER TABLE campaigns DROP CONSTRAINT IF EXISTS campaigns_template_id_fkey;
ALTER TABLE campaigns DROP CONSTRAINT IF EXISTS campaigns_created_by_fkey;
ALTER TABLE campaigns DROP CONSTRAINT IF EXISTS campaigns_reviewed_by_fkey;
ALTER TABLE campaign_recipients DROP CONSTRAINT IF EXISTS campaign_recipients_campaign_id_fkey;
ALTER TABLE campaign_recipients DROP CONSTRAINT IF EXISTS campaign_recipients_contact_id_fkey;
ALTER TABLE activity_logs DROP CONSTRAINT IF EXISTS activity_logs_actor_id_fkey;

ALTER TABLE users ALTER COLUMN id DROP DEFAULT;
ALTER TABLE contacts ALTER COLUMN id DROP DEFAULT;
ALTER TABLE contacts ALTER COLUMN unsubscribe_token DROP DEFAULT;
ALTER TABLE email_templates ALTER COLUMN id DROP DEFAULT;
ALTER TABLE campaigns ALTER COLUMN id DROP DEFAULT;
ALTER TABLE campaign_recipients ALTER COLUMN id DROP DEFAULT;
ALTER TABLE activity_logs ALTER COLUMN id DROP DEFAULT;
ALTER TABLE surveys ALTER COLUMN id DROP DEFAULT;

ALTER TABLE users ALTER COLUMN id TYPE TEXT USING id::text;
ALTER TABLE contacts ALTER COLUMN id TYPE TEXT USING id::text;
ALTER TABLE contacts ALTER COLUMN unsubscribe_token TYPE TEXT USING unsubscribe_token::text;
ALTER TABLE contacts ALTER COLUMN created_by TYPE TEXT USING created_by::text;
ALTER TABLE email_templates ALTER COLUMN id TYPE TEXT USING id::text;
ALTER TABLE email_templates ALTER COLUMN created_by TYPE TEXT USING created_by::text;
ALTER TABLE campaigns ALTER COLUMN id TYPE TEXT USING id::text;
ALTER TABLE campaigns ALTER COLUMN template_id TYPE TEXT USING template_id::text;
ALTER TABLE campaigns ALTER COLUMN created_by TYPE TEXT USING created_by::text;
ALTER TABLE campaigns ALTER COLUMN reviewed_by TYPE TEXT USING reviewed_by::text;
ALTER TABLE campaign_recipients ALTER COLUMN id TYPE TEXT USING id::text;
ALTER TABLE campaign_recipients ALTER COLUMN campaign_id TYPE TEXT USING campaign_id::text;
ALTER TABLE campaign_recipients ALTER COLUMN contact_id TYPE TEXT USING contact_id::text;
ALTER TABLE activity_logs ALTER COLUMN id TYPE TEXT USING id::text;
ALTER TABLE activity_logs ALTER COLUMN actor_id TYPE TEXT USING actor_id::text;
ALTER TABLE activity_logs ALTER COLUMN entity_id TYPE TEXT USING entity_id::text;
ALTER TABLE surveys ALTER COLUMN id TYPE TEXT USING id::text;

ALTER TABLE contacts
    ADD CONSTRAINT contacts_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE email_templates
    ADD CONSTRAINT email_templates_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE campaigns
    ADD CONSTRAINT campaigns_template_id_fkey
    FOREIGN KEY (template_id) REFERENCES email_templates(id) ON DELETE RESTRICT;
ALTER TABLE campaigns
    ADD CONSTRAINT campaigns_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE campaigns
    ADD CONSTRAINT campaigns_reviewed_by_fkey
    FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE campaign_recipients
    ADD CONSTRAINT campaign_recipients_campaign_id_fkey
    FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;
ALTER TABLE campaign_recipients
    ADD CONSTRAINT campaign_recipients_contact_id_fkey
    FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE;
ALTER TABLE activity_logs
    ADD CONSTRAINT activity_logs_actor_id_fkey
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL;

COMMIT;
