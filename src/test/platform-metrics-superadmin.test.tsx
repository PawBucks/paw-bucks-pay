import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const rpc = vi.fn();
vi.mock('@/integrations/supabase/client', () => {
  const channel: any = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      auth: { getUser: () => Promise.resolve({ data: { user: { id: 'u1' } } }) },
      rpc: (...args: unknown[]) => rpc(...args),
      channel: () => channel,
      removeChannel: () => {},
    },
  };
});

import { AnalyticsTab } from '@/components/admin/AnalyticsTab';

describe('platform totals are SuperAdmin-only', () => {
  beforeEach(() => rpc.mockReset());

  it('a regular admin never requests platform totals', async () => {
    rpc.mockImplementation((name: string) =>
      Promise.resolve(name === 'has_role' ? { data: false, error: null } : { data: [{}], error: null }));
    render(<AnalyticsTab />);
    expect(await screen.findByText('Platform totals are limited to SuperAdmins')).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalledWith('get_admin_analytics');
  });

  it('a SuperAdmin requests platform totals', async () => {
    rpc.mockImplementation((name: string) =>
      Promise.resolve(name === 'has_role' ? { data: true, error: null } : { data: [{}], error: null }));
    render(<AnalyticsTab />);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('get_admin_analytics'));
  });
});
