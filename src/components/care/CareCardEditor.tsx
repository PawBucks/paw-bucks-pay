import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { careFields, careNotesSchema, type CareNotes } from '@/lib/careCards';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
export function CareCardEditor({petId,petName}:{petId:string;petName:string}) {
 const qc=useQueryClient();const [notes,setNotes]=useState<CareNotes>({});const [page,setPage]=useState(0);
 const card=useQuery({queryKey:['care-card',petId],queryFn:async()=>{const {data,error}=await supabase.from('pet_care_cards').select('notes,updated_at').eq('pet_id',petId).maybeSingle();if(error)throw error;return data;}});
 useEffect(()=>{if(card.isSuccess)setNotes((card.data?.notes||{}) as CareNotes)},[card.data,card.isSuccess]);
 const connections=useQuery({queryKey:['care-connections',petId,page],queryFn:async()=>{const {data,error}=await supabase.rpc('care_card_connections',{p_pet:petId,p_offset:page*20});if(error)throw error;return (data||[]) as unknown as {id:string;business_name:string;shared:boolean;available:boolean}[];}});
 const save=useMutation({mutationFn:async()=>{const parsed=careNotesSchema.parse(notes);const {error}=await supabase.rpc('save_pet_care_card',{p_pet:petId,p_notes:parsed});if(error)throw error;},onSuccess:()=>{void qc.invalidateQueries({queryKey:['care-card',petId]});toast.success('Private Care Card saved')},onError:()=>toast.error('Could not save your Care Card. Please retry.')});
 const share=useMutation({mutationFn:async({id,shared}:{id:string;shared:boolean})=>{const {error}=await supabase.rpc('set_pet_care_card_share',{p_pet:petId,p_merchant:id,p_shared:shared});if(error)throw error;},onSuccess:()=>{void qc.invalidateQueries({queryKey:['care-connections',petId]});void qc.invalidateQueries({queryKey:['shared-care-cards']});toast.success('Sharing updated')},onError:()=>toast.error('Could not update sharing. Please retry.')});
 if(card.isPending)return <p role="status">Loading Care Card…</p>;
 if(card.isError)return <div role="alert">Could not load your Care Card. <Button variant="outline" onClick={()=>card.refetch()}>Retry</Button></div>;
 return <div className="space-y-6 min-w-0">
 <Card className="border-primary/20 bg-primary/5"><CardContent className="flex gap-3 p-4"><LockKeyhole className="h-5 w-5 shrink-0 text-primary"/><div className="text-sm"><p className="font-semibold">{petName}'s private Care Card</p><p className="text-muted-foreground">Only you and Pet Pros you explicitly choose can read this. It never appears on the public pet profile and does not replace medical records.</p></div></CardContent></Card>
 <div className="grid gap-4 sm:grid-cols-2">{careFields.map(([key,label,placeholder])=><div key={key} className="min-w-0 space-y-2"><Label htmlFor={`care-${key}`}>{label}</Label><Textarea id={`care-${key}`} placeholder={placeholder} value={notes[key]||''} maxLength={1000} rows={3} onChange={e=>setNotes(n=>({...n,[key]:e.target.value}))}/></div>)}</div>
 <Button className="min-h-[44px] w-full sm:w-auto" disabled={save.isPending} onClick={()=>save.mutate()}>{save.isPending?'Saving…':'Save private Care Card'}</Button>
 <Card><CardHeader><CardTitle className="text-lg flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary"/>Choose who can view</CardTitle><p className="text-sm text-muted-foreground">Save first, then share with businesses you have booked or messaged. Turn sharing off at any time. Sharing includes future edits.</p></CardHeader><CardContent className="space-y-3">
 {connections.isPending?<p role="status">Loading connected Pet Pros…</p>:connections.isError?<p role="alert">Could not load Pet Pros. <Button onClick={()=>connections.refetch()} variant="outline">Retry Pet Pros</Button></p>:connections.data?.length===0?<p className="text-sm text-muted-foreground">No connected Pet Pros yet. Book or message a business to make it available here.</p>:connections.data?.map(c=><div key={c.id} className="flex items-center justify-between gap-3 rounded-lg border p-3"><div className="min-w-0"><Label htmlFor={`share-${c.id}`} className="block break-words">{c.business_name}</Label><p className="text-xs text-muted-foreground">{!c.available?'Unavailable — sharing can be turned off':c.shared?'Can view this Care Card':'Not shared'}</p></div><Switch id={`share-${c.id}`} checked={c.shared} disabled={share.isPending||!card.data||(!c.available&&!c.shared)} onCheckedChange={shared=>share.mutate({id:c.id,shared})}/></div>)}
 <div className="flex gap-2"><Button variant="outline" disabled={page===0||connections.isFetching} onClick={()=>setPage(p=>p-1)}>Previous Pet Pros</Button><Button variant="outline" disabled={connections.isFetching||(connections.data?.length||0)<20} onClick={()=>setPage(p=>p+1)}>More Pet Pros</Button></div>
 </CardContent></Card></div>;
}
