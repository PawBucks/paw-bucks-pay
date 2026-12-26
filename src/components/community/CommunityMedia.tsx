import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';

/** Resolves a private Community media path to a short-lived link; a plain url is used as is. */
export function useCommunityMediaUrl(path?: string | null, url?: string | null) {
  const [src, setSrc] = useState(url || '');
  useEffect(() => {
    let active = true;
    setSrc(url || '');
    if (path) supabase.storage.from('community-media').createSignedUrl(path, 300).then(({ data }) => { if (active) setSrc(data?.signedUrl || url || ''); }).catch(() => { if (active) setSrc(url || ''); });
    return () => { active = false; };
  }, [path, url]);
  return src;
}

export function CommunityMedia({ path, url, type = 'image', className }: { path?: string | null; url?: string | null; type?: string | null; className?: string }) {
  const src = useCommunityMediaUrl(path, url);
  const [failedSrc, setFailedSrc] = useState('');
  if (!src || src === failedSrc) return <div role="status" className={cn('bg-muted p-4 text-sm text-muted-foreground', className)}>Media unavailable.</div>;
  return type === 'video'
    ? <video className={cn('w-full max-h-[520px] bg-muted object-contain', className)} src={src} onError={() => setFailedSrc(src)} controls playsInline preload="metadata" />
    : <img className={cn('w-full max-h-[520px] object-contain bg-muted', className)} src={src} onError={() => setFailedSrc(src)} alt="Community pet photo" loading="lazy" />;
}
