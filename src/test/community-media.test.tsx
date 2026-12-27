import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CommunityMedia } from '@/components/community/CommunityMedia';

const { sign } = vi.hoisted(() => ({ sign: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { storage: { from: () => ({ createSignedUrl: sign }) } },
}));
beforeEach(() => { sign.mockReset(); });

describe('Optional community attachments', () => {
  it('renders nothing when a text-only tip has no attachment', () => {
    const { container } = render(<CommunityMedia path={null} />);
    expect(container).toBeEmptyDOMElement();
    expect(sign).not.toHaveBeenCalled();
  });

  it('does not report unavailable media while its signed link is pending', async () => {
    let resolve!: (value: { data: { signedUrl: string } }) => void;
    sign.mockReturnValue(new Promise(done => { resolve = done; }));
    const { container } = render(<CommunityMedia path="member/photo.png" />);
    expect(container).toBeEmptyDOMElement();
    await act(async () => resolve({ data: { signedUrl: 'https://example.test/photo.png' } }));
    expect(screen.getByRole('img', { name: 'Community pet photo' })).toHaveAttribute('src', 'https://example.test/photo.png');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('reports a completed signing failure for an attached photo', async () => {
    sign.mockResolvedValue({ data: null, error: new Error('denied') });
    render(<CommunityMedia path="member/missing.png" />);
    expect(await screen.findByRole('status')).toHaveTextContent('Media unavailable.');
  });

  it('reports rejected signing requests but retains a provided fallback', async () => {
    sign.mockRejectedValue(new Error('network failure'));
    let view!: ReturnType<typeof render>;
    await act(async () => { view = render(<CommunityMedia path="member/missing.png" />); });
    expect(screen.getByRole('status')).toHaveTextContent('Media unavailable.');
    await act(async () => { view.rerender(<CommunityMedia path="member/other.png" url="https://example.test/fallback.png" />); });
    expect(screen.getByRole('img', { name: 'Community pet photo' })).toHaveAttribute('src', 'https://example.test/fallback.png');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('still reports image and video loading failures', () => {
    const { container, rerender } = render(<CommunityMedia url="https://example.test/broken.png" />);
    fireEvent.error(screen.getByRole('img', { name: 'Community pet photo' }));
    expect(screen.getByRole('status')).toHaveTextContent('Media unavailable.');
    rerender(<CommunityMedia type="video" url="https://example.test/broken.mp4" />);
    fireEvent.error(container.querySelector('video')!);
    expect(screen.getByRole('status')).toHaveTextContent('Media unavailable.');
  });

  it('ignores an obsolete signing result when the attachment is removed', async () => {
    let resolve!: (value: { data: { signedUrl: string } }) => void;
    sign.mockReturnValue(new Promise(done => { resolve = done; }));
    const { container, rerender } = render(<CommunityMedia path="member/old.png" />);
    rerender(<CommunityMedia path={null} />);
    await act(async () => resolve({ data: { signedUrl: 'https://example.test/old.png' } }));
    expect(container).toBeEmptyDOMElement();
  });
});