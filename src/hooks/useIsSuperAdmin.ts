import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

/**
 * Whether the signed-in user is a SuperAdmin. `null` while checking.
 * Display-only: the database enforces the same rule on platform totals.
 */
export function useIsSuperAdmin(): boolean | null {
  const [isSuperAdmin, setIsSuperAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          if (!cancelled) setIsSuperAdmin(false);
          return;
        }
        const { data } = await supabase.rpc('has_role', { _user_id: user.id, _role: 'superadmin' });
        if (!cancelled) setIsSuperAdmin(!!data);
      } catch {
        if (!cancelled) setIsSuperAdmin(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return isSuperAdmin;
}
