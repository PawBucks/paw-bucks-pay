import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, Pencil, Play, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { PawBucksIcon } from '@/components/PawBucksIcon';
import { EditPetProfileDialog } from '@/components/EditPetProfileDialog';
import { SocialPost, type SocialPostRow } from '@/components/community/SocialPost';
import { useCommunityMediaUrl } from '@/components/community/CommunityMedia';
import { useAuth } from '@/hooks/useAuth';
import { useCommunityReactions } from '@/hooks/useCommunityReactions';
import { supabase } from '@/integrations/supabase/client';
import { fetchAllRows } from '@/lib/fetchAllRows';
import { petStats } from '@/lib/community';
import type { PublicPetSocialProfile } from '@/lib/petSocialProfile';

const isUuid = (v?: string) => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);

function MomentTile({ post, onOpen }: { post: SocialPostRow; onOpen: () => void }) {
  const src = useCommunityMediaUrl(post.media_path, post.media_url);
  const [failedSrc, setFailedSrc] = useState('');
  const label = `Open moment: ${post.text.slice(0, 60)}`;
  return (
    <button type="button" onClick={onOpen} aria-label={label} className="relative mb-3 block w-full break-inside-avoid overflow-hidden rounded-3xl bg-muted text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {src && src !== failedSrc && post.media_type === 'video' ? (
        <>
          <video src={src} onError={() => setFailedSrc(src)} muted playsInline preload="metadata" className="w-full object-cover" />
          <span className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-scrim/50 text-scrim-foreground backdrop-blur-md"><Play className="h-4 w-4" fill="currentColor" /></span>
        </>
      ) : src && src !== failedSrc ? (
        <img src={src} onError={() => setFailedSrc(src)} alt="" loading="lazy" className="w-full object-cover" />
      ) : (
        <span className="block p-4 text-sm leading-relaxed line-clamp-6">{post.text}</span>
      )}
    </button>
  );
}

export default function PetSocialProfile() {
  const { petId } = useParams();
  const valid = isUuid(petId);
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const { likes, saves } = useCommunityReactions(user?.id);

  // Read only approved display fields; never expose the full private pet record to other members.
  const petQuery = useQuery({
    queryKey: ['social', 'pet', petId, user?.id], enabled: valid && !!user,
    queryFn: async () => { const { data, error } = await supabase.rpc('get_pet_social_profile', { p_pet_id: petId! }); if (error) throw error; return data as unknown as PublicPetSocialProfile | null; },
  });
  const ownerPetQuery = useQuery({
    queryKey: ['social', 'owner-pet', petId, user?.id], enabled: valid && !!user && petQuery.data?.is_owner === true,
    queryFn: async () => { const { data, error } = await supabase.from('pet_profiles').select('*').eq('id', petId!).eq('user_id', user!.id).maybeSingle(); if (error) throw error; return data; },
  });
  const postsQuery = useQuery({
    queryKey: ['social', 'pet-posts', petId, user?.id], enabled: valid && !!user,
    queryFn: () => fetchAllRows<SocialPostRow>((from, to) => supabase.from('community_posts').select('*').eq('pet_id', petId!).order('created_at', { ascending: false }).order('id').range(from, to)),
  });
  const followQuery = useQuery({
    queryKey: ['social', 'pet-follow', petId, user?.id], enabled: valid && !!user,
    queryFn: async () => { const { data, error } = await supabase.rpc('pet_follow_stats', { p_pet_id: petId! }); if (error) throw error; return data as { followers: number; following: number; is_following: boolean } | null; },
  });
  const follow = followQuery.data;
  const toggleFollow = useMutation({
    mutationFn: async () => {
      if (!user || !petId) return;
      const { error } = follow?.is_following
        ? await supabase.from('pet_follows').delete().eq('pet_id', petId).eq('follower_id', user.id)
        : await supabase.from('pet_follows').insert({ pet_id: petId, follower_id: user.id });
      if (error) throw error;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['social'] }); },
    onError: () => { toast.error(follow?.is_following ? 'Could not unfollow. Please try again.' : 'Could not follow. Please try again.'); },
  });
  const pet = petQuery.data;
  const posts = postsQuery.data || [];
  const stats = useMemo(() => petStats(posts), [posts]);
  const cover = posts.find(p => p.media_type === 'image' && (p.media_path || p.media_url));
  const coverSrc = useCommunityMediaUrl(pet?.photo_url ? null : cover?.media_path, pet?.photo_url || cover?.media_url);
  const [failedCover, setFailedCover] = useState('');
  const name = pet?.name;
  const isOwner = pet?.is_owner === true;
  const open = posts.find(p => p.id === openId);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['social'] }); };

  const facts = useMemo(() => {
    if (!pet) return [];
    return [pet.breed, pet.age, pet.personality_type?.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())].filter(Boolean) as string[];
  }, [pet]);

  const back = (
    <Button variant="ghost" size="icon" aria-label="Back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/community'))} className="absolute left-4 top-4 z-10 h-11 w-11 rounded-2xl bg-scrim/30 text-scrim-foreground backdrop-blur-md hover:bg-scrim/50 hover:text-scrim-foreground">
      <ChevronLeft className="h-6 w-6" />
    </Button>
  );

  if (!valid || (petQuery.isSuccess && postsQuery.isSuccess && !name)) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 p-6 text-center">
        <PawBucksIcon alt="" className="h-12 w-12" />
        <h1 className="text-2xl font-semibold">This pet's profile isn't available.</h1>
        <p className="text-muted-foreground">It may have been removed, or nothing has been shared yet.</p>
        <Button asChild className="rounded-full"><Link to="/community">Back to the feed</Link></Button>
      </div>
    );
  }
  if (petQuery.isError || postsQuery.isError) {
    return (
      <div role="alert" className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p>Could not load this profile.</p>
        <Button variant="outline" className="rounded-full" onClick={() => { void petQuery.refetch(); void postsQuery.refetch(); }}>Try again</Button>
      </div>
    );
  }
  if (!name) return <div className="min-h-screen bg-background flex items-center justify-center text-muted-foreground">Loading profile…</div>;

  return (
    <div className="min-h-screen bg-muted/40">
      <SEO title={`${name} | PawBucks Community`} description={`Moments shared with ${name} in the PawBucks community.`} />
      <div className="relative mx-auto min-h-screen max-w-2xl bg-card md:shadow-[var(--shadow-xl)]">
        <div className="relative h-[52vh] min-h-[300px] max-h-[560px] bg-[image:var(--gradient-primary)]">
          {back}
          {coverSrc && coverSrc !== failedCover
            ? <img src={coverSrc} onError={() => setFailedCover(coverSrc)} alt={`${name}`} className="h-full w-full object-cover" />
            : <div className="flex h-full items-center justify-center"><PawBucksIcon alt="" className="h-24 w-24 opacity-90" /></div>}
        </div>

        <div className="relative -mt-8 rounded-t-[2rem] bg-card px-5 pt-6 pb-32">
          <div className="flex items-center justify-between gap-3">
            <h1 className="min-w-0 break-words text-4xl font-semibold tracking-tight">{name}</h1>
            <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold text-primary"><PawBucksIcon alt="" className="h-5 w-5" />{isOwner ? 'Your pet' : 'PawBucks pack'}</span>
          </div>

          <dl className="mt-5 grid grid-cols-3 divide-x divide-border">
            {([['Moments', stats.moments], ['Followers', follow?.followers ?? 0], ['Following', follow?.following ?? 0]] as const).map(([label, value], i) => (
              <div key={label} className={i === 0 ? 'pr-4' : 'px-4'}>
                <dd className="text-2xl font-bold tabular-nums">{value.toLocaleString('en-US')}</dd>
                <dt className="text-sm text-muted-foreground">{label}</dt>
              </div>
            ))}
          </dl>

          {facts.length > 0 && <p className="mt-5 leading-relaxed">{facts.join(' · ')}</p>}

          <h2 className="sr-only">Moments</h2>
          {posts.length === 0 ? (
            <div className="mt-8 rounded-3xl bg-muted/60 p-8 text-center">
              <p className="font-semibold">No moments yet.</p>
              {isOwner && <p className="mt-1 text-sm text-muted-foreground">Share {name}'s first photo with the pack.</p>}
            </div>
          ) : (
            <div className="mt-6 columns-2 gap-3 sm:columns-3">
              {posts.map(p => <MomentTile key={p.id} post={p} onOpen={() => setOpenId(p.id)} />)}
            </div>
          )}
        </div>

        {!isOwner && petQuery.isSuccess && follow && (
          <div className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-2xl bg-gradient-to-t from-card via-card/90 to-transparent px-5 pt-8" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
            {follow.is_following ? (
              <Button variant="outline" aria-pressed="true" disabled={toggleFollow.isPending} onClick={() => toggleFollow.mutate()} className="h-14 w-full rounded-full border-primary bg-card text-base font-semibold text-primary"><Check className="mr-2 h-5 w-5" />Following</Button>
            ) : (
              <Button aria-pressed="false" disabled={toggleFollow.isPending} onClick={() => toggleFollow.mutate()} className="h-14 w-full rounded-full bg-[image:var(--gradient-primary)] text-base font-semibold text-primary-foreground shadow-[var(--shadow-glow-primary)] hover:opacity-95">Follow</Button>
            )}
          </div>
        )}
        {isOwner && (
          <div className="fixed inset-x-0 bottom-0 z-40 mx-auto flex max-w-2xl gap-3 bg-gradient-to-t from-card via-card/90 to-transparent px-5 pt-8" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
            <Button asChild className="h-14 flex-1 rounded-full bg-[image:var(--gradient-primary)] text-base font-semibold text-primary-foreground shadow-[var(--shadow-glow-primary)] hover:opacity-95">
              <Link to="/community?compose=1"><Plus className="mr-2 h-5 w-5" />Share a moment</Link>
            </Button>
            <Button variant="outline" size="icon" aria-label="Edit profile" className="h-14 w-14 shrink-0 rounded-full bg-card" onClick={() => setEditing(true)}><Pencil className="h-5 w-5" /></Button>
          </div>
        )}
      </div>

      <Dialog open={!!open} onOpenChange={o => { if (!o) setOpenId(null); }}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto rounded-3xl border-0 bg-transparent p-0 shadow-none sm:rounded-3xl">
          <DialogTitle className="sr-only">Moment with {name}</DialogTitle>
          <DialogDescription className="sr-only">Like, comment on or save this moment.</DialogDescription>
          {open && <SocialPost post={open} liked={likes.some(l => l.post_id === open.id)} saved={saves.some(s => s.post_id === open.id)} onChanged={refresh} onProfile={(id, memberName) => navigate(`/community?member=${id}&memberName=${encodeURIComponent(memberName)}`)} />}
        </DialogContent>
      </Dialog>
      {isOwner && ownerPetQuery.data && <EditPetProfileDialog pet={ownerPetQuery.data as never} open={editing} onOpenChange={setEditing} onSuccess={refresh} />}
    </div>
  );
}
