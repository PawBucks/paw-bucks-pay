import { useState } from "react";
import { useLocation } from "react-router-dom";
import { Users } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useRespondToShareInvitation, useShareInvitations } from "@/hooks/useShareInvitations";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Where people land after signing in or confirming their email. */
const LANDING_ROUTES = ["/home", "/create-pet-profile", "/merchant-dashboard"];

/** Asks a signed-in person to accept or decline a shared account invitation, whichever link they arrived by. */
export const ShareInvitationPrompt = () => {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const onLanding = LANDING_ROUTES.includes(pathname);
  const { data: invitations = [] } = useShareInvitations(user?.id, onLanding);
  const respond = useRespondToShareInvitation(user?.id);
  const [later, setLater] = useState<string[]>([]);
  const [joined, setJoined] = useState<string | null>(null);
  const invitation = invitations.find((i) => !later.includes(i.id));

  // A full load makes every screen pick up the shared wallet and pets.
  const finish = () => window.location.assign(pathname === "/create-pet-profile" ? "/home" : pathname);

  const answer = async (accept: boolean) => {
    if (!invitation) return;
    try {
      await respond.mutateAsync({ id: invitation.id, accept });
      if (accept) setJoined(invitation.owner_name);
      else toast.success("Invitation declined");
    } catch (error) {
      toast.error((error as Error)?.message || "We couldn't save your answer. Please try again.");
    }
  };

  if (joined) {
    return (
      <Dialog open onOpenChange={finish}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>You joined {joined}'s account</DialogTitle>
            <DialogDescription>You now share the same PawBucks wallet and pets.</DialogDescription>
          </DialogHeader>
          <DialogFooter><Button onClick={finish}>Continue</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  if (!user || !onLanding || !invitation) return null;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !respond.isPending) setLater((ids) => [...ids, invitation.id]); }}>
      <DialogContent>
        <DialogHeader>
          <div className="mb-1 flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Users className="h-5 w-5" aria-hidden="true" />
          </div>
          <DialogTitle>{invitation.owner_name} invited you to share their PawBucks account</DialogTitle>
          <DialogDescription>
            If you accept, you'll use {invitation.owner_name}'s wallet and see their pets. To answer later, close this and open your Profile.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={respond.isPending} onClick={() => answer(false)}>Decline</Button>
          <Button disabled={respond.isPending} onClick={() => answer(true)}>Accept invitation</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
