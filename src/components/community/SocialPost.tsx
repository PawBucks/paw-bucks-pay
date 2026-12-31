import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, MessageCircle, Bookmark, Share2, MapPin, PawPrint } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { useCommunityMediaUrl } from './CommunityMedia';
import { ContentSafety } from './ContentSafety';
import { PromotedBadge } from '@/components/business/PromotedBadge';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { TaggedPlaceCard } from './TaggedPlaceCard';
import { captionFitsPhoto, postKindLabel } from '@/lib/community';
import { cn } from '@/lib/utils';
import type { Database } from '@/integrations/supabase/types';

export type SocialPostRow = Database['public']['Tables']['community_posts']['Row'];
type CommentRow = Database['public']['Tables']['community_comments']['Row'];

export function SocialPost({ post, liked, saved, onChanged, onProfile }: { post: SocialPostRow; liked: boolean; saved: boolean; onChanged: () => void; onProfile: (id: string, name: string) => void }) {
  const { user } = useAuth();
  const [show, setShow] = useState(false);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState(post.text);
  const src = useCommunityMediaUrl(post.media_path, post.media_url);
  const isVideo = post.media_type === 'video';
  const onPhoto = !!src && !editing && captionFitsPhoto(post);

  const load = async () => {
    const { data, error } = await supabase.from('community_comments').select('*').eq('post_id', post.id).order('created_at');
    if (error) toast.error('Could not load comments'); else setComments(data || []);
  };
  useEffect(() => { if (show) void load(); }, [show, post.id]);

  const change = async (table: 'community_likes' | 'community_saves', active: boolean) => {
    if (!user) return;
    setBusy(true);
    const { error } = active
      ? await supabase.from(table).delete().eq('post_id', post.id).eq('user_id', user.id)
      : await supabase.from(table).insert({ post_id: post.id, user_id: user.id });
    setBusy(false);
    if (error) toast.error('Could not save your reaction'); else onChanged();
  };
  const comment = async () => {
    if (!user || !input.trim()) return;
    setBusy(true);
    const { error } = await supabase.from('community_comments').insert({ post_id: post.id, author_id: user.id, author_name: 'Member', text: input.trim() });
    setBusy(false);
    if (error) toast.error('Could not add comment'); else { setInput(''); void load(); onChanged(); }
  };
  const share = async () => {
    try { await navigator.clipboard.writeText(`https://pawbucks.app/community#${post.id}`); toast.success('Link copied'); }
    catch { toast.error('Could not copy link'); }
  };

  const chip = cn('inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium', onPhoto ? 'bg-scrim-foreground/20 text-scrim-foreground backdrop-blur-md' : 'bg-muted text-muted-foreground');
  const chips = (
    <div className="flex flex-wrap gap-2">
      {post.pet_name && (post.pet_id
        ? <Link to={`/pets/${post.pet_id}`} className={chip}><PawPrint className="h-3 w-3" />{post.pet_name}</Link>
        : <span className={chip}><PawPrint className="h-3 w-3" />{post.pet_name}</span>)}
      {post.location_label && <span className={chip}><MapPin className="h-3 w-3" />{post.location_label}</span>}
      <span className={chip}>{postKindLabel(post.post_kind, post.category)}</span>
    </div>
  );

  return (
    <article id={post.id} className={cn('rounded-3xl text-card-foreground p-4 space-y-3', post.is_promoted ? 'promoted-post' : 'bg-card shadow-[var(--shadow-card)]')}>
      <header className="flex items-center gap-3">
        <Avatar className="h-11 w-11 rounded-2xl">
          <AvatarImage src={post.author_photo_url || undefined} className="object-cover" />
          <AvatarFallback className="rounded-2xl bg-primary/10 text-primary font-semibold">{post.author_name.slice(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <Button variant="link" className="h-auto p-0 text-foreground text-base font-semibold whitespace-normal text-left" onClick={() => onProfile(post.author_id, post.author_name)}>{post.author_name}</Button>
          <div className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}</div>
        </div>
        {post.is_promoted && <PromotedBadge />}
        <ContentSafety id={post.id} target="post" authorId={post.author_id} onChanged={onChanged} onEdit={() => setEditing(true)} />
      </header>

      {src && (
        <div className="relative overflow-hidden rounded-3xl bg-muted">
          {isVideo
            ? <video className="w-full max-h-[560px] object-contain" src={src} controls playsInline preload="metadata" />
            : <img className="w-full aspect-[4/5] sm:aspect-[4/3] object-cover" src={src} alt={post.pet_name ? `Photo of ${post.pet_name}` : 'Community pet photo'} loading="lazy" />}
          {onPhoto && (
            <div className="absolute inset-x-0 bottom-0 space-y-2 bg-gradient-to-t from-scrim/85 via-scrim/45 to-transparent p-4 pt-16">
              <p className="text-lg font-semibold leading-snug text-scrim-foreground whitespace-pre-wrap break-words">{post.text}</p>
              {chips}
            </div>
          )}
        </div>
      )}

      {editing ? (
        <div className="space-y-2">
          <Textarea aria-label="Edit post" value={edit} maxLength={4000} onChange={e => setEdit(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="sm" disabled={!edit.trim() || busy} onClick={async () => {
              setBusy(true);
              const { error } = await supabase.from('community_posts').update({ text: edit.trim() }).eq('id', post.id);
              setBusy(false);
              if (error) toast.error('Could not update post'); else { setEditing(false); onChanged(); }
            }}>Save</Button>
          </div>
        </div>
      ) : !onPhoto && (
        <div className="space-y-3 px-1">
          <p className={cn('whitespace-pre-wrap break-words leading-relaxed', src ? 'text-sm' : 'text-base')}>{post.text}</p>
          {chips}
        </div>
      )}

      {post.tagged_type && post.tagged_id && post.tagged_label && <TaggedPlaceCard type={post.tagged_type as 'merchant' | 'guide_place'} id={post.tagged_id} label={post.tagged_label} />}

      <div className="flex items-center gap-1 text-sm text-muted-foreground">
        <Button variant="ghost" size="sm" disabled={busy} className="rounded-full px-2" onClick={() => change('community_likes', liked)} aria-label={liked ? 'Unlike' : 'Like'} aria-pressed={liked}>
          <Heart className={cn('h-5 w-5 mr-2', liked && 'fill-destructive text-destructive')} />{post.likes_count} {post.likes_count === 1 ? 'Like' : 'Likes'}
        </Button>
        <Button variant="ghost" size="sm" className="rounded-full px-2" aria-label="Comments" aria-expanded={show} onClick={() => setShow(!show)}>
          <MessageCircle className="h-5 w-5 mr-2" />{post.comments_count} {post.comments_count === 1 ? 'Comment' : 'Comments'}
        </Button>
        <div className="flex-1" />
        <Button variant="ghost" size="icon" className="rounded-full" aria-label="Share post" onClick={share}><Share2 className="h-5 w-5" /></Button>
        <Button variant="ghost" size="icon" disabled={busy} className="rounded-full" aria-label={saved ? 'Unsave' : 'Save post'} aria-pressed={saved} onClick={() => change('community_saves', saved)}>
          <Bookmark className={cn('h-5 w-5', saved && 'fill-primary text-primary')} />
        </Button>
      </div>

      {show && (
        <div className="border-t pt-3 space-y-3">
          {comments.map(c => (
            <div key={c.id} className="flex gap-2 items-start">
              <div className="flex-1 min-w-0">
                <Button variant="link" className="p-0 h-auto text-foreground font-semibold" onClick={() => onProfile(c.author_id, c.author_name)}>{c.author_name}</Button>
                <p className="text-sm whitespace-pre-wrap break-words">{c.text}</p>
              </div>
              <ContentSafety id={c.id} authorId={c.author_id} target="comment" onChanged={() => { void load(); onChanged(); }} />
            </div>
          ))}
          {comments.length === 0 && <p className="text-sm text-muted-foreground">No comments yet.</p>}
          <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void comment(); }}>
            <Input aria-label="Write a comment" placeholder="Write a comment…" maxLength={2000} value={input} onChange={e => setInput(e.target.value)} className="rounded-full" />
            <Button type="submit" className="rounded-full" disabled={busy || !input.trim()}>Send</Button>
          </form>
        </div>
      )}
    </article>
  );
}
