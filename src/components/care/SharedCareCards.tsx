import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { careFields, type CareNotes } from '@/lib/careCards';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { LockKeyhole } from 'lucide-react';
export function SharedCareCards({merchantId,customerId,petId}:{merchantId:string;customerId:string;petId?:string}){
 const [open,setOpen]=useState(false);
 const q=useQuery({queryKey:['shared-care-cards',merchantId,customerId,petId],enabled:open,gcTime:0,queryFn:async()=>{const {data,error}=await supabase.rpc('shared_pet_care_cards',{p_merchant:merchantId,p_customer:customerId,p_pet:petId||null});if(error)throw error;return (data||[]) as unknown as {pet_id:string;pet_name:string;notes:CareNotes}[];}});
 return <><Button variant="outline" className="min-h-[44px]" onClick={()=>setOpen(true)}><LockKeyhole className="h-4 w-4 mr-2"/>Shared Care Cards</Button><Dialog open={open} onOpenChange={setOpen}><DialogContent aria-describedby={undefined} className="w-[calc(100%_-_2rem)] max-w-lg max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>Private Care Cards</DialogTitle></DialogHeader><p className="text-sm text-muted-foreground">Owner-provided instructions shared with your business. Not veterinary medical records.</p>{q.isFetching||q.isPending?<p role="status">Loading shared cards…</p>:q.isError?<p role="alert">Could not load shared cards. <Button onClick={()=>q.refetch()}>Retry</Button></p>:q.data?.length===0?<p>No Care Card shared with your business.</p>:q.data?.map(c=><section key={c.pet_id} className="space-y-3 rounded-lg border p-4"><h3 className="font-semibold">{c.pet_name}</h3>{careFields.map(([key,label])=>c.notes[key]?<div key={key}><h4 className="text-sm font-medium">{label}</h4><p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{c.notes[key]}</p></div>:null)}</section>)}</DialogContent></Dialog></>;
}
