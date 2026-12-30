import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
export function BookingPetChoice({value,onChange}:{value:string|null;onChange:(id:string|null)=>void}){
 const {user}=useAuth();const q=useQuery({queryKey:['booking-care-pets',user?.id],enabled:!!user,queryFn:async()=>{const {data,error}=await supabase.from('pet_profiles').select('id,name').eq('user_id',user!.id).order('name').order('id');if(error)throw error;return data||[]}});
 if(!user)return null;
 return <div className="space-y-2"><Label htmlFor="booking-care-pet">Pet for this visit (optional)</Label>{q.isPending?<p role="status" className="text-sm">Loading your pets…</p>:q.isError?<p role="alert" className="text-sm">Could not load pets. <Button variant="link" onClick={()=>q.refetch()}>Retry pets</Button></p>:<Select value={value||'none'} onValueChange={id=>onChange(id==='none'?null:id)}><SelectTrigger id="booking-care-pet"><SelectValue placeholder="Choose your pet"/></SelectTrigger><SelectContent><SelectItem value="none">No pet selected</SelectItem>{q.data?.map(p=><SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select>}<p className="text-xs text-muted-foreground">Link the visit and its photo report to your pet.</p></div>;
}
