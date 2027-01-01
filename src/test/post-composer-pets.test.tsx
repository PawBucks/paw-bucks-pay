import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { PostComposer } from '@/components/community/PostComposer';

const { rpc, insert, auth } = vi.hoisted(() => ({ rpc: vi.fn(), insert: vi.fn(), auth: { id: 'member' } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: auth }) }));
vi.mock('@/components/community/PlaceTagPicker', () => ({ PlaceTagPicker: () => null }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc, from: () => ({ insert }) } }));

beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockResolvedValue({ data: [{ id: 'own', name: 'Miso', owner_name: null }, { id: 'shared', name: 'Koda', owner_name: 'Jordan Lee' }], error: null });
  insert.mockResolvedValue({ error: null });
});

it('lets a shared account member tag the account owner’s pet under their own name', async () => {
  render(<QueryClientProvider client={new QueryClient()}><PostComposer onPosted={vi.fn()} /></QueryClientProvider>);
  await screen.findByRole('option', { name: 'Koda (Jordan Lee)' });
  expect(screen.getByRole('option', { name: 'Miso' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Pet (optional)'), { target: { value: 'shared' } });
  fireEvent.change(screen.getByLabelText('Post text'), { target: { value: 'Beach day' } });
  fireEvent.click(screen.getByRole('button', { name: 'Post' }));
  await waitFor(() => expect(insert).toHaveBeenCalledWith(expect.objectContaining({ author_id: 'member', pet_id: 'shared' })));
});
