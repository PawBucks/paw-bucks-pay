import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/** The posts the signed-in member has liked and saved. */
export function useCommunityReactions(userId?: string) {
  const { data: likes = [] } = useQuery({
    queryKey: ['social', 'likes', userId], enabled: !!userId,
    queryFn: async () => { const { data, error } = await supabase.from('community_likes').select('post_id').eq('user_id', userId!); if (error) throw error; return data || []; },
  });
  const { data: saves = [] } = useQuery({
    queryKey: ['social', 'saves', userId], enabled: !!userId,
    queryFn: async () => { const { data, error } = await supabase.from('community_saves').select('post_id').eq('user_id', userId!); if (error) throw error; return data || []; },
  });
  return { likes, saves };
}
