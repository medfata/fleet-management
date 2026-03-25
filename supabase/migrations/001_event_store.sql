-- ============================================================
-- 001: Event Store (append-only, source of truth)
-- ============================================================

CREATE TABLE IF NOT EXISTS domain_events (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id    UUID        NOT NULL,
  stream_type  TEXT        NOT NULL,
  event_type   TEXT        NOT NULL,
  tenant_id    UUID        NOT NULL,
  payload      JSONB       NOT NULL DEFAULT '{}',
  metadata     JSONB       NOT NULL DEFAULT '{}',
  version      INTEGER     NOT NULL DEFAULT 1,
  position     BIGSERIAL   NOT NULL,
  occurred_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prevent updates and deletes (immutable event log)
CREATE OR REPLACE RULE no_update_events AS ON UPDATE TO domain_events DO INSTEAD NOTHING;
CREATE OR REPLACE RULE no_delete_events AS ON DELETE TO domain_events DO INSTEAD NOTHING;

-- Indexes for common access patterns
CREATE INDEX idx_events_stream     ON domain_events (stream_id, position);
CREATE INDEX idx_events_tenant     ON domain_events (tenant_id, position);
CREATE INDEX idx_events_type       ON domain_events (event_type);
CREATE INDEX idx_events_occurred   ON domain_events (occurred_at);

-- RLS: tenants can only read their own events
ALTER TABLE domain_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY events_tenant_read ON domain_events
  FOR SELECT
  USING (tenant_id = ((auth.jwt() ->> 'tenant_id')::uuid));

-- Service role (ingestion service, server-side) bypasses RLS automatically
