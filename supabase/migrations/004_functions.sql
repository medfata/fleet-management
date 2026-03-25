-- ============================================================
-- 004: Utility Functions
-- ============================================================

-- Atomically increment tenant vehicle count
CREATE OR REPLACE FUNCTION increment_vehicle_count(p_tenant_id UUID)
RETURNS VOID
LANGUAGE SQL
AS $$
  UPDATE tenants
  SET vehicle_count = vehicle_count + 1
  WHERE id = p_tenant_id;
$$;

-- Decrement tenant vehicle count (called on vehicle deactivation)
CREATE OR REPLACE FUNCTION decrement_vehicle_count(p_tenant_id UUID)
RETURNS VOID
LANGUAGE SQL
AS $$
  UPDATE tenants
  SET vehicle_count = GREATEST(0, vehicle_count - 1)
  WHERE id = p_tenant_id;
$$;
