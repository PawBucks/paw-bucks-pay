import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { Header } from '@/components/Header';
import { BottomNav } from '@/components/BottomNav';
import { Button } from '@/components/ui/button';
import { CareCardEditor } from '@/components/care/CareCardEditor';
import { ArrowLeft, LockKeyhole } from 'lucide-react';
export default function PetCareCard(){
 const {petId}=useParams();const {user}=useAuth();const valid=!!petId&&/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(petId);
 const pet=useQuery({queryKey:['care-card-pet',petId,user?.id],enabled:valid&&!!user,queryFn:async()=>{const {data,error}=await supabase.from('pet_profiles').select('id,name').eq('id',petId!).eq('user_id',user!.id).maybeSingle();if(error)throw error;return data;}});
 return <div className="min-h-screen bg-background pb-24"><Header/><main className="mx-auto max-w-4xl space-y-6 px-4 py-6"><Button asChild variant="ghost"><Link to="/care"><ArrowLeft className="mr-2 h-4 w-4"/>Back to Care</Link></Button><div><h1 className="flex items-center gap-2 text-2xl font-bold"><LockKeyhole className="text-primary h-6 w-6"/>Private Care Card</h1><p className="text-muted-foreground text-sm">Help your Pet Pro care for your pet, your way.</p></div>{!valid?<p>Care Card not found.</p>:pet.isPending?<p role="status">Loading your pet…</p>:pet.isError?<p role="alert">Could not load your pet. <Button onClick={()=>pet.refetch()}>Retry</Button></p>:!pet.data?<p>Care Card not found. Only the pet owner can edit it.</p>:<CareCardEditor petId={pet.data.id} petName={pet.data.name}/>}</main><BottomNav/></div>;
}
