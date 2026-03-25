-- ============================================================
-- 002: Read Model Tables (CQRS projections — mutable)
-- ============================================================

-- ---- Identity & Tenancy ----

CREATE TABLE IF NOT EXISTS tenants (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT        NOT NULL,
  slug          TEXT        NOT NULL UNIQUE,
  plan          TEXT        NOT NULL DEFAULT 'starter' CHECK (plan IN ('starter','growth','enterprise')),
  vehicle_count INTEGER     NOT NULL DEFAULT 0,
  status        TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','cancelled')),
  owner_email   TEXT        NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID        REFERENCES tenants(id) ON DELETE CASCADE,
  email       TEXT        NOT NULL UNIQUE,
  full_name   TEXT,
  role        TEXT        NOT NULL CHECK (role IN ('super_admin','fleet_manager','agent')),
  status      TEXT        NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','inactive')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---- Vehicle Context ----

CREATE TABLE IF NOT EXISTS obd_devices (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  serial      TEXT        NOT NULL UNIQUE,
  imei        TEXT        UNIQUE,
  tenant_id   UUID        REFERENCES tenants(id),
  vehicle_id  UUID,
  status      TEXT        NOT NULL DEFAULT 'available' CHECK (status IN ('available','assigned','offline')),
  last_seen   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vehicles (
  id             UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID           NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plate          TEXT           NOT NULL,
  make           TEXT           NOT NULL,
  model          TEXT           NOT NULL,
  year           INTEGER        NOT NULL,
  fuel_type      TEXT           NOT NULL CHECK (fuel_type IN ('petrol','diesel','hybrid','electric')),
  color          TEXT,
  status         TEXT           NOT NULL DEFAULT 'available' CHECK (status IN ('available','rented','maintenance','inactive')),
  obd_device_id  UUID           REFERENCES obd_devices(id),
  odometer_km    NUMERIC(10,2)  NOT NULL DEFAULT 0,
  last_seen_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ    NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ    NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, plate)
);

-- Forward reference: obd_devices.vehicle_id → vehicles.id
ALTER TABLE obd_devices
  ADD CONSTRAINT fk_obd_vehicle FOREIGN KEY (vehicle_id) REFERENCES vehicles(id);

CREATE TABLE IF NOT EXISTS vehicle_documents (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id  UUID        NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  tenant_id   UUID        NOT NULL,
  doc_type    TEXT        NOT NULL CHECK (doc_type IN ('insurance','registration','technical_inspection')),
  expires_at  DATE        NOT NULL,
  file_url    TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS maintenance_records (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id   UUID        NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  tenant_id    UUID        NOT NULL,
  fault_code   TEXT,
  description  TEXT        NOT NULL,
  status       TEXT        NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at  TIMESTAMPTZ
);

-- ---- Telemetry (hot read models) ----

CREATE TABLE IF NOT EXISTS vehicle_positions (
  vehicle_id   UUID           PRIMARY KEY REFERENCES vehicles(id) ON DELETE CASCADE,
  tenant_id    UUID           NOT NULL,
  lat          NUMERIC(10,7)  NOT NULL,
  lng          NUMERIC(10,7)  NOT NULL,
  speed_kmh    NUMERIC(5,1)   NOT NULL DEFAULT 0,
  heading      NUMERIC(5,1)   NOT NULL DEFAULT 0,
  altitude_m   NUMERIC(7,1),
  ignition_on  BOOLEAN        NOT NULL DEFAULT false,
  odometer_km  NUMERIC(10,2)  NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ    NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trips (
  id              UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id      UUID           NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  tenant_id       UUID           NOT NULL,
  started_at      TIMESTAMPTZ    NOT NULL,
  ended_at        TIMESTAMPTZ,
  distance_km     NUMERIC(10,2),
  avg_speed_kmh   NUMERIC(5,1),
  max_speed_kmh   NUMERIC(5,1),
  fuel_used_l     NUMERIC(6,2),
  start_lat       NUMERIC(10,7),
  start_lng       NUMERIC(10,7),
  end_lat         NUMERIC(10,7),
  end_lng         NUMERIC(10,7),
  start_odometer  NUMERIC(10,2),
  end_odometer    NUMERIC(10,2),
  created_at      TIMESTAMPTZ    NOT NULL DEFAULT now()
);

CREATE INDEX idx_trips_vehicle ON trips (vehicle_id, started_at DESC);
CREATE INDEX idx_trips_tenant  ON trips (tenant_id, started_at DESC);

-- ---- Client Context ----

CREATE TABLE IF NOT EXISTS clients (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  full_name        TEXT        NOT NULL,
  phone            TEXT        NOT NULL,
  email            TEXT,
  license_number   TEXT        NOT NULL,
  license_expiry   DATE        NOT NULL,
  national_id      TEXT,
  status           TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active','blacklisted')),
  blacklist_reason TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---- Reservation Context ----

CREATE TABLE IF NOT EXISTS reservations (
  id                   UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            UUID           NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  vehicle_id           UUID           NOT NULL REFERENCES vehicles(id),
  client_id            UUID           NOT NULL REFERENCES clients(id),
  agent_id             UUID           REFERENCES users(id),
  status               TEXT           NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending','confirmed','active','completed','cancelled')),
  start_date           DATE           NOT NULL,
  end_date             DATE           NOT NULL,
  daily_rate_mad       NUMERIC(8,2)   NOT NULL,
  included_km_per_day  INTEGER        NOT NULL DEFAULT 200,
  excess_km_rate_mad   NUMERIC(6,2)   NOT NULL DEFAULT 2.50,
  pickup_odometer      NUMERIC(10,2),
  return_odometer      NUMERIC(10,2),
  excess_km            NUMERIC(10,2),
  total_cost_mad       NUMERIC(10,2),
  created_at           TIMESTAMPTZ    NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ    NOT NULL DEFAULT now()
);

CREATE INDEX idx_reservations_vehicle ON reservations (vehicle_id, start_date);
CREATE INDEX idx_reservations_tenant  ON reservations (tenant_id, status);

CREATE TABLE IF NOT EXISTS rental_contracts (
  id              UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id  UUID           NOT NULL REFERENCES reservations(id),
  tenant_id       UUID           NOT NULL,
  contract_number TEXT           NOT NULL UNIQUE,
  total_cost_mad  NUMERIC(10,2)  NOT NULL,
  base_cost_mad   NUMERIC(10,2)  NOT NULL,
  excess_cost_mad NUMERIC(10,2)  NOT NULL DEFAULT 0,
  file_url        TEXT,
  created_at      TIMESTAMPTZ    NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inspections (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id  UUID        NOT NULL REFERENCES reservations(id),
  tenant_id       UUID        NOT NULL,
  inspection_type TEXT        NOT NULL CHECK (inspection_type IN ('pickup','return')),
  notes           TEXT,
  photos          JSONB       NOT NULL DEFAULT '[]',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---- Alerting Context ----

CREATE TABLE IF NOT EXISTS alert_rules (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  vehicle_id  UUID        REFERENCES vehicles(id) ON DELETE CASCADE,
  rule_type   TEXT        NOT NULL,
  config      JSONB       NOT NULL DEFAULT '{}',
  enabled     BOOLEAN     NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS alerts (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  vehicle_id       UUID        REFERENCES vehicles(id),
  rule_id          UUID        REFERENCES alert_rules(id),
  alert_type       TEXT        NOT NULL,
  severity         TEXT        NOT NULL CHECK (severity IN ('info','warning','critical')),
  message          TEXT        NOT NULL,
  data             JSONB       NOT NULL DEFAULT '{}',
  status           TEXT        NOT NULL DEFAULT 'open' CHECK (status IN ('open','acknowledged','resolved')),
  triggered_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  acknowledged_at  TIMESTAMPTZ,
  resolved_at      TIMESTAMPTZ
);

CREATE INDEX idx_alerts_tenant   ON alerts (tenant_id, triggered_at DESC);
CREATE INDEX idx_alerts_vehicle  ON alerts (vehicle_id, triggered_at DESC);
CREATE INDEX idx_alerts_status   ON alerts (tenant_id, status);

-- ---- Billing Context ----

CREATE TABLE IF NOT EXISTS subscriptions (
  id                     UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID           NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  plan                   TEXT           NOT NULL CHECK (plan IN ('starter','growth','enterprise')),
  vehicle_limit          INTEGER,
  price_per_vehicle_mad  NUMERIC(8,2),
  status                 TEXT           NOT NULL DEFAULT 'active'
                           CHECK (status IN ('active','suspended','cancelled')),
  current_period_start   DATE           NOT NULL,
  current_period_end     DATE           NOT NULL,
  created_at             TIMESTAMPTZ    NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ    NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS invoices (
  id              UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID           NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subscription_id UUID           REFERENCES subscriptions(id),
  invoice_number  TEXT           NOT NULL UNIQUE,
  vehicle_count   INTEGER        NOT NULL,
  amount_mad      NUMERIC(10,2)  NOT NULL,
  status          TEXT           NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','paid','overdue','cancelled')),
  period_start    DATE           NOT NULL,
  period_end      DATE           NOT NULL,
  issued_at       TIMESTAMPTZ    NOT NULL DEFAULT now(),
  due_at          TIMESTAMPTZ    NOT NULL,
  paid_at         TIMESTAMPTZ
);

CREATE INDEX idx_invoices_tenant ON invoices (tenant_id, issued_at DESC);
