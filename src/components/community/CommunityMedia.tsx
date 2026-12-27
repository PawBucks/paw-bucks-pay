import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';

function useCommunityMediaSource(path?: string | null, url?: string | null) {
  const [state, setState] = useState({ path, url, src: url || '', pending: Boolean(path) });
  useEffect(() => {
    let active = true;
    setState({ path, url, src: url || '', pending: Boolean(path) });
    if (path) supabase.storage.from('community-media').createSignedUrl(path, 300)
      .then(({ data }) => { if (active) setState({ path, url, src: data?.signedUrl || url || '', pending: false }); })
      .catch(() => { if (active) setState({ path, url, src: url || '', pending: false }); });
    return () => { active = false; };
  }, [path, url]);
  return state.path === path && state.url === url
    ? state
    : { path, url, src: url || '', pending: Boolean(path) };
}

/** Resolves a private Community media path to a short-lived link; a plain url is used as is. */
export function useCommunityMediaUrl(path?: string | null, url?: string | null) {
  return useCommunityMediaSource(path, url).src;
}

export function CommunityMedia({ path, url, type = 'image', className }: { path?: string | null; url?: string | null; type?: string | null; className?: string }) {
  const { src, pending } = useCommunityMediaSource(path, url);
  const [failedSrc, setFailedSrc] = useState('');
  if (!path && !url) return null;
  if (!src && pending) return null;
  if (!src || src === failedSrc) return <div role="status" className={cn('bg-muted p-4 text-sm text-muted-foreground', className)}>Media unavailable.</div>;
  return type === 'video'
    ? <video className={cn('w-full max-h-[520px] bg-muted object-contain', className)} src={src} onError={() => setFailedSrc(src)} controls playsInline preload="metadata" />
    : <img className={cn('w-full max-h-[520px] object-contain bg-muted', className)} src={src} onError={() => setFailedSrc(src)} alt="Community pet photo" loading="lazy" />;
}
