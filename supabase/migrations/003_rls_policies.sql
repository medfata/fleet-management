-- ============================================================
-- 003: Row Level Security Policies
-- All tables use tenant_id isolation.
-- Super Admin uses service_role key (bypasses RLS).
-- ============================================================

-- Helper function: extract tenant_id from JWT
CREATE OR REPLACE FUNCTION auth_tenant_id() RETURNS UUID
  LANGUAGE SQL STABLE
  AS $$
    SELECT (auth.jwt() ->> 'tenant_id')::uuid
  $$;

-- Helper function: extract user role from JWT
CREATE OR REPLACE FUNCTION auth_user_role() RETURNS TEXT
  LANGUAGE SQL STABLE
  AS $$
    SELECT auth.jwt() ->> 'user_role'
  $$;

-- ---- Tenants ----
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenants_own ON tenants
  FOR ALL USING (id = auth_tenant_id());

-- ---- Users ----
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY users_tenant ON users
  FOR ALL USING (tenant_id = auth_tenant_id());

-- ---- Vehicles ----
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
CREATE POLICY vehicles_tenant ON vehicles
  FOR ALL USING (tenant_id = auth_tenant_id());

-- ---- OBD Devices ----
ALTER TABLE obd_devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY obd_devices_tenant ON obd_devices
  FOR SELECT USING (tenant_id = auth_tenant_id());

-- ---- Vehicle Documents ----
ALTER TABLE vehicle_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY vdocs_tenant ON vehicle_documents
  FOR ALL USING (tenant_id = auth_tenant_id());

-- ---- Maintenance Records ----
ALTER TABLE maintenance_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY maint_tenant ON maintenance_records
  FOR ALL USING (tenant_id = auth_tenant_id());

-- ---- Vehicle Positions (read for fleet_manager and agent) ----
ALTER TABLE vehicle_positions ENABLE ROW LEVEL SECURITY;
CREATE POLICY positions_tenant ON vehicle_positions
  FOR SELECT USING (tenant_id = auth_tenant_id());

-- ---- Trips ----
ALTER TABLE trips ENABLE ROW LEVEL SECURITY;
CREATE POLICY trips_tenant ON trips
  FOR SELECT USING (tenant_id = auth_tenant_id());

-- ---- Clients ----
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
CREATE POLICY clients_tenant ON clients
  FOR ALL USING (tenant_id = auth_tenant_id());

-- ---- Reservations ----
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;
CREATE POLICY reservations_tenant ON reservations
  FOR ALL USING (tenant_id = auth_tenant_id());

-- ---- Rental Contracts ----
ALTER TABLE rental_contracts ENABLE ROW LEVEL SECURITY;
CREATE POLICY contracts_tenant ON rental_contracts
  FOR ALL USING (tenant_id = auth_tenant_id());

-- ---- Inspections ----
ALTER TABLE inspections ENABLE ROW LEVEL SECURITY;
CREATE POLICY inspections_tenant ON inspections
  FOR ALL USING (tenant_id = auth_tenant_id());

-- ---- Alert Rules ----
ALTER TABLE alert_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY alert_rules_tenant ON alert_rules
  FOR ALL USING (tenant_id = auth_tenant_id());

-- ---- Alerts ----
ALTER TABLE alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY alerts_tenant ON alerts
  FOR ALL USING (tenant_id = auth_tenant_id());

-- Agents cannot delete alerts
CREATE POLICY alerts_no_delete_agent ON alerts
  FOR DELETE USING (auth_user_role() = 'fleet_manager');

-- ---- Subscriptions (fleet_manager read-only; no agent access) ----
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY subscriptions_manager ON subscriptions
  FOR SELECT USING (
    tenant_id = auth_tenant_id()
    AND auth_user_role() IN ('fleet_manager')
  );

-- ---- Invoices (fleet_manager read-only) ----
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY invoices_manager ON invoices
  FOR SELECT USING (
    tenant_id = auth_tenant_id()
    AND auth_user_role() IN ('fleet_manager')
  );

-- ---- Enable Supabase Realtime on hot tables ----
ALTER PUBLICATION supabase_realtime ADD TABLE vehicle_positions;
ALTER PUBLICATION supabase_realtime ADD TABLE alerts;
