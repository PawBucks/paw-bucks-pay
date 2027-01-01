import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { clearUserAccessCache } from "@/lib/userAccessCache";

/** Open invitations for the signed-in person; the server matches them by confirmed email. */
export const useShareInvitations = (userId: string | undefined, enabled = true) =>
  useQuery({
    queryKey: ["share-invitations", userId],
    enabled: !!userId && enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_share_invitations");
      if (error) throw error;
      return data ?? [];
    },
  });

export const useRespondToShareInvitation = (userId: string | undefined) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, accept }: { id: string; accept: boolean }) => {
      const { error } = await supabase.rpc("respond_share_invitation", { p_invitation: id, p_accept: accept });
      if (error) throw error;
    },
    onSettled: () => {
      if (userId) clearUserAccessCache(userId);
      return queryClient.invalidateQueries({ queryKey: ["share-invitations", userId] });
    },
  });
};
