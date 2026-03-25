import { createClient } from './supabase/server';

export interface AuthUser {
  id: string;
  email: string;
  tenantId: string;
  role: 'super_admin' | 'fleet_manager' | 'agent';
}

export async function getAuthUser(): Promise<AuthUser | null> {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;

  const meta = user.user_metadata as {
    tenant_id?: string;
    user_role?: string;
    full_name?: string;
  };

  return {
    id: user.id,
    email: user.email!,
    tenantId: meta.tenant_id ?? '',
    role: (meta.user_role ?? 'agent') as AuthUser['role'],
  };
}

export async function requireAuth(): Promise<AuthUser> {
  const user = await getAuthUser();
  if (!user) throw new Error('Unauthorized');
  return user;
}

export async function requireRole(
  ...roles: AuthUser['role'][]
): Promise<AuthUser> {
  const user = await requireAuth();
  if (!roles.includes(user.role)) {
    throw new Error(`Forbidden: requires one of [${roles.join(', ')}]`);
  }
  return user;
}
