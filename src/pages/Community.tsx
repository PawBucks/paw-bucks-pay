import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, ArrowUpRight, ShieldCheck, UserX, ArrowLeft } from 'lucide-react';
import { Header } from '@/components/Header';
import { BottomNav } from '@/components/BottomNav';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { PawBucksIcon } from '@/components/PawBucksIcon';
import { useAuth } from '@/hooks/useAuth';
import { useCommunityReactions } from '@/hooks/useCommunityReactions';
import { supabase } from '@/integrations/supabase/client';
import { PostComposer } from '@/components/community/PostComposer';
import { PackTray } from '@/components/community/PackTray';
import { BusinessUpdates } from '@/components/business/BusinessUpdates';
import { SocialPost } from '@/components/community/SocialPost';
import { packFromPosts, postKinds } from '@/lib/community';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import parkPhoto from '@/assets/hero-dog-park.png';

const views = [['feed', 'For you'], ['following', 'Following'], ['saved', 'Saved'], ['mine', 'My posts'], ['blocked', 'Blocked members']] as const;
const pill = (active: boolean) => cn('shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', active ? 'bg-primary text-primary-foreground' : 'bg-card text-muted-foreground shadow-[var(--shadow-card)] hover:text-foreground');

export default function Community() {
  const { user, signOut } = useAuth();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [kind, setKind] = useState('all');
  const [sort, setSort] = useState('recent');
  const [view, setView] = useState('feed');
  const composing = params.get('compose') === '1';
  const memberId = params.get('member');
  const profile = memberId ? { id: memberId, name: params.get('memberName') || 'Member' } : null;
  const setParam = (changes: Record<string, string | null>) => setParams(prev => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(changes)) { if (v === null) next.delete(k); else next.set(k, v); }
    return next;
  }, { replace: true });
  const setProfile = (p: { id: string; name: string } | null) => setParam({ member: p?.id ?? null, memberName: p?.name ?? null });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['social'] }); };

  const { data: me } = useQuery({ queryKey: ['social', 'me', user?.id], enabled: !!user, queryFn: async () => { if (!user) return null; const { data, error } = await supabase.from('profiles').select('full_name,avatar_url,user_type').eq('id', user.id).maybeSingle(); if (error) throw error; return data; } });
  const { likes, saves } = useCommunityReactions(user?.id);
  const { data: blocks = [] } = useQuery({ queryKey: ['social', 'blocks', user?.id], enabled: !!user, queryFn: async () => { if (!user) return []; const { data, error } = await supabase.from('community_blocks').select('*').eq('blocker_id', user.id); if (error) throw error; return data || []; } });
  const { data: pack = [] } = useQuery({
    queryKey: ['social', 'pack', user?.id], enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from('community_posts').select('id,pet_id,pet_name,text,media_path,media_url,media_type,likes_count,comments_count').not('pet_id', 'is', null).order('created_at', { ascending: false }).limit(80);
      if (error) throw error;
      return packFromPosts(data || []);
    },
  });
  const feed = useInfiniteQuery({
    queryKey: ['social', 'posts', user?.id, kind, sort, view, profile?.id, saves.map(s => s.post_id).join(',')], initialPageParam: 0, enabled: !!user,
    queryFn: async ({ pageParam }) => {
      if (view === 'saved' && !saves.length) return [];
      const all = supabase.from('community_posts').select('*');
      // Moments of the pets this member follows, under the same visibility rules as the rest of the feed.
      let q = (view === 'following' && !profile ? supabase.rpc('community_following_feed') as unknown as typeof all : all).range(pageParam * 20, pageParam * 20 + 19);
      if (kind !== 'all') q = q.eq('post_kind', kind);
      if (profile) q = q.eq('author_id', profile.id); else if (view === 'mine' && user) q = q.eq('author_id', user.id);
      if (view === 'saved') q = q.in('id', saves.map(s => s.post_id));
      if (sort === 'popular') q = q.order('likes_count', { ascending: false });
      const { data, error } = await q.order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    },
    getNextPageParam: (last, pages) => last.length === 20 ? pages.length : undefined, refetchInterval: 30000,
  });
  useEffect(() => { const id = window.location.hash.slice(1); if (id) document.getElementById(id)?.scrollIntoView({ block: 'center' }); }, [feed.data]);
  const posts = feed.data?.pages.flat() || [];

  return (
    <div className="min-h-screen bg-muted/40 pb-28">
      <SEO title="Pet Community | PawBucks" description="Pet moments, milestones, questions and local discoveries from the PawBucks community." />
      <Header isAuthenticated={!!user} userId={user?.id} onLogout={signOut} variant={me?.user_type === 'merchant' ? 'merchant' : 'petowner'} />
      <main className="owner-community max-w-4xl mx-auto px-4 py-5 grid md:grid-cols-[minmax(0,1fr)_250px] gap-8">
        <div className="min-w-0 space-y-5">
          <div>
            <div className="flex items-center gap-2 text-primary text-xs font-semibold uppercase"><PawBucksIcon alt="" className="h-4 w-4" />The PawBucks community</div>
            <h1 className="text-2xl font-semibold mt-1">Life is better with pets.</h1>
          </div>
          <PackTray pets={pack} onCompose={() => setParam({ compose: '1' })} />
          <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" aria-label="Community views">
            {views.map(([v, l]) => <button type="button" key={v} className={pill(view === v && !profile)} aria-pressed={view === v && !profile} onClick={() => { setView(v); setProfile(null); }}>{l}</button>)}
          </nav>

          {profile && (
            <div className="rounded-3xl bg-card p-4 shadow-[var(--shadow-card)]">
              <Button variant="ghost" size="sm" className="rounded-full -ml-2" onClick={() => setProfile(null)}><ArrowLeft className="h-4 w-4 mr-2" />Back to feed</Button>
              <h2 className="text-2xl font-semibold mt-2 break-words">{profile.name}</h2>
              <p className="text-sm text-muted-foreground">Community profile · Pet moments</p>
            </div>
          )}

          {view === 'blocked' && !profile ? (
            <section className="rounded-3xl bg-card p-4 shadow-[var(--shadow-card)]">
              <h2 className="text-xl font-semibold mb-2">Blocked members</h2>
              {blocks.length === 0 ? <p className="text-muted-foreground">No blocked members.</p> : blocks.map(b => (
                <div key={b.blocked_id} className="border-b last:border-b-0 py-4 flex items-center justify-between gap-2">
                  <span className="text-sm inline-flex items-center gap-2"><UserX className="h-4 w-4" />Blocked member · {b.blocked_id.slice(0, 8)}</span>
                  <Button variant="outline" size="sm" className="rounded-full" onClick={async () => {
                    if (!user) return;
                    const { error } = await supabase.from('community_blocks').delete().eq('blocker_id', user.id).eq('blocked_id', b.blocked_id);
                    if (error) toast.error('Could not unblock'); else { refresh(); toast.success('Member unblocked'); }
                  }}>Unblock</Button>
                </div>
              ))}
            </section>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <div className="-ml-4 flex flex-1 gap-2 overflow-x-auto pl-4 [scrollbar-width:none]">
                  {[{ value: 'all', label: 'All moments' }, ...postKinds].map(k => (
                    <button type="button" key={k.value} aria-pressed={kind === k.value} onClick={() => setKind(k.value)} className={cn('shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', kind === k.value ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground')}>{k.label}</button>
                  ))}
                </div>
                <select aria-label="Sort posts" className="shrink-0 text-xs border rounded-full px-3 py-1.5 bg-card" value={sort} onChange={e => setSort(e.target.value)}>
                  <option value="recent">Newest first</option>
                  <option value="popular">Most liked</option>
                </select>
              </div>
              <h2 className="sr-only">{profile ? 'Posts' : view === 'saved' ? 'Saved moments' : view === 'following' ? 'Pets you follow' : view === 'mine' ? 'Your moments' : 'The latest from our pack'}</h2>
              {feed.isLoading ? <p className="text-muted-foreground py-12 text-center">Loading moments…</p>
                : feed.isError ? <div role="alert" className="py-8 space-y-3 text-center"><p>Could not load the community.</p><Button variant="outline" className="rounded-full" onClick={() => feed.refetch()}>Try again</Button></div>
                : posts.length === 0 ? (
                  <div className="rounded-3xl bg-card py-12 text-center shadow-[var(--shadow-card)]">
                    <PawBucksIcon alt="" className="h-10 w-10 mx-auto mb-3" />
                    <p className="font-semibold">{view === 'following' && !profile ? 'Follow a pet to see their moments here.' : 'No moments here yet.'}</p>
                    {view !== 'saved' && view !== 'following' && !profile && <Button className="mt-4 rounded-full" onClick={() => setParam({ compose: '1' })}>Share the first one</Button>}
                  </div>
                ) : posts.map(p => <SocialPost key={p.id} post={p} liked={likes.some(l => l.post_id === p.id)} saved={saves.some(s => s.post_id === p.id)} onChanged={refresh} onProfile={(id, name) => { setProfile({ id, name }); setView('feed'); }} />)}
              {feed.hasNextPage && <Button className="w-full rounded-full" variant="outline" disabled={feed.isFetchingNextPage} onClick={() => feed.fetchNextPage()}>{feed.isFetchingNextPage ? 'Loading…' : 'More moments'}</Button>}
            </>
          )}
        </div>

        <aside className="space-y-6">
          <BusinessUpdates title="From local businesses" limit={3} />
          <Link to="/guides/pet-friendly-los-angeles" className="block rounded-3xl bg-card overflow-hidden shadow-[var(--shadow-card)]">
            <img src={parkPhoto} alt="Dogs enjoying a park" className="w-full aspect-[4/3] object-cover" />
            <div className="p-4">
              <div className="text-xs text-primary flex items-center gap-1 mb-2"><MapPin className="h-3 w-3" />Local discoveries</div>
              <h2 className="text-xl font-semibold">Pet-Friendly Los Angeles</h2>
              <div className="flex justify-between items-center mt-3 text-sm text-primary">Explore places<ArrowUpRight className="h-4 w-4" /></div>
            </div>
          </Link>
          <section className="border-t pt-4">
            <h2 className="flex gap-2 items-center font-semibold text-sm"><ShieldCheck className="h-4 w-4 text-primary" />A kind community</h2>
            <p className="text-sm text-muted-foreground leading-relaxed mt-2">Be respectful. Protect personal information. Never share advice that puts a pet at risk.</p>
          </section>
          <Button asChild variant="link" className="p-0"><Link to="/guides/wellness-plans-comparison">Wellness plans compared<ArrowUpRight className="ml-2 h-4 w-4" /></Link></Button>
        </aside>
      </main>

      <Dialog open={composing} onOpenChange={open => setParam({ compose: open ? '1' : null })}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-3xl sm:rounded-3xl">
          <DialogTitle className="sr-only">Share a pet moment</DialogTitle>
          <DialogDescription className="sr-only">Write a post and add a photo or short video.</DialogDescription>
          <PostComposer onPosted={() => { refresh(); setParam({ compose: null }); }} />
        </DialogContent>
      </Dialog>
      <BottomNav />
    </div>
  );
}
