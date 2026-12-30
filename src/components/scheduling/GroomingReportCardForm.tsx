import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { validateVisitPhoto, visitNotesSchema } from '@/lib/careCards';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Camera, FileText, X } from 'lucide-react';
import { toast } from 'sonner';
import { GroomingReportCardView } from './GroomingReportCardView';
interface GroomingReportCardFormProps {bookingId:string;merchantId:string;petId?:string|null;petName?:string|null;customerUserId:string;customerName?:string;serviceName?:string;onClose:()=>void}
type Photo={file?:File;path?:string;preview?:string;caption:string};
const fields=[['overall_notes','Visit summary','What happened during this visit?'],['behavior_notes','Behavior & comfort','How was your pet feeling?'],['skin_coat_notes','Care observations','Optional observations — not a diagnosis'],['recommendations','Recommendations','Suggested next visit or home care']] as const;
export function GroomingReportCardForm({bookingId,merchantId,petName,serviceName,onClose}:GroomingReportCardFormProps){
 const qc=useQueryClient();const input=useRef<HTMLInputElement>(null);const previews=useRef<string[]>([]);
 const [notes,setNotes]=useState({overall_notes:'',behavior_notes:'',skin_coat_notes:'',recommendations:''});const [photos,setPhotos]=useState<Photo[]>([]);
 useEffect(()=>()=>previews.current.forEach(URL.revokeObjectURL),[]);
 const q=useQuery({queryKey:['grooming-report',bookingId],queryFn:async()=>{const {data,error}=await supabase.from('grooming_report_cards').select('*,grooming_report_photos(*)').eq('booking_id',bookingId).order('created_at').limit(1).maybeSingle();if(error)throw error;if(!data)return null;const items=await Promise.all(data.grooming_report_photos.map(async(p)=>{const signed=await supabase.storage.from('grooming-reports').createSignedUrl(p.photo_url,900);return {path:p.photo_url,preview:signed.data?.signedUrl,caption:p.caption||''}}));return {...data,items};}});
 useEffect(()=>{if(q.data){setNotes({overall_notes:q.data.overall_notes||'',behavior_notes:q.data.behavior_notes||'',skin_coat_notes:q.data.skin_coat_notes||'',recommendations:q.data.recommendations||''});setPhotos(q.data.items)}},[q.data]);
 const save=useMutation({mutationFn:async(send:boolean)=>{
  if(send)visitNotesSchema.parse(notes);if(photos.length>8)throw new Error('Choose up to eight photos.');
  for(const p of photos){if(p.file){const error=validateVisitPhoto(p.file);if(error)throw new Error(error)}if(p.caption.length>200)throw new Error('Keep captions within 200 characters.')}
  let reportId=q.data?.id;
  if(!reportId){const {data,error}=await supabase.rpc('save_visit_report',{p_booking:bookingId,p_notes:notes,p_photos:[],p_send:false});if(error)throw error;reportId=data;}
  const uploaded:string[]=[];
  try {
   const saved=[];
   for(const photo of photos){let path=photo.path;if(photo.file){const ext=photo.file.type==='image/png'?'png':photo.file.type==='image/webp'?'webp':'jpg';path=`${merchantId}/${reportId}/${crypto.randomUUID()}.${ext}`;const {error}=await supabase.storage.from('grooming-reports').upload(path,photo.file);if(error)throw new Error('Photo upload failed. Your report was not sent. Please retry.');uploaded.push(path)}if(path)saved.push({path,caption:photo.caption});}
   const {error}=await supabase.rpc('save_visit_report',{p_booking:bookingId,p_notes:notes,p_photos:saved,p_send:send});if(error)throw error;
   return send;
  } catch(e){if(uploaded.length)await supabase.storage.from('grooming-reports').remove(uploaded);throw e;}
 },onSuccess:(sent)=>{void qc.invalidateQueries({queryKey:['grooming-report',bookingId]});void qc.invalidateQueries({queryKey:['visit-report',bookingId]});void qc.invalidateQueries({queryKey:['care-visit-reports']});toast.success(sent?'Post-Visit Report sent to the pet parent':'Report draft saved');if(sent)onClose()},onError:(e)=>toast.error(e instanceof Error&&e.name!=='ZodError'?e.message:'Add a visit summary and keep notes within 2,000 characters.')});
 if(q.isPending)return <p role="status">Loading report…</p>;
 if(q.isError)return <p role="alert">Could not load this report. <Button onClick={()=>q.refetch()}>Retry</Button></p>;
 if(q.data?.status==='sent')return <div className="space-y-4"><p>This report has been sent and cannot be changed.</p><GroomingReportCardView bookingId={bookingId}/><Button onClick={onClose}>Close report</Button></div>;
 return <div className="min-w-0 space-y-5"><div><h3 className="flex items-center gap-2 font-semibold"><FileText className="h-5 w-5 text-primary"/>Post-Visit Report</h3><p className="text-sm text-muted-foreground break-words">{petName||'Your customer’s pet'} · {serviceName||'Completed service'}</p><p className="text-xs text-muted-foreground mt-1">Private to your business and the pet parent. Sent reports cannot be edited.</p></div>
 <div className="space-y-2"><Label>Visit photos (up to 8)</Label><div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{photos.map((p,i)=><div key={p.path||p.preview} className="space-y-2 min-w-0"><div className="relative aspect-square rounded-lg bg-muted overflow-hidden">{p.preview?<img src={p.preview} alt={`Visit photo ${i+1}`} className="h-full w-full object-cover"/>:<p className="text-xs p-2">Photo preview unavailable</p>}<Button aria-label={`Remove photo ${i+1}`} variant="secondary" size="icon" className="absolute top-1 right-1 min-h-[44px] min-w-[44px]" disabled={save.isPending} onClick={()=>setPhotos(ps=>ps.filter((_,j)=>j!==i))}><X className="h-4 w-4"/></Button></div><Input aria-label={`Photo ${i+1} caption`} maxLength={200} placeholder="Optional caption" value={p.caption} onChange={e=>setPhotos(ps=>ps.map((v,j)=>j===i?{...v,caption:e.target.value}:v))}/></div>)}</div><input ref={input} aria-label="Upload visit photos" type="file" className="hidden" accept="image/jpeg,image/png,image/webp" multiple onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';if(files.length+photos.length>8){toast.error('Choose up to eight photos.');return}for(const file of files){const error=validateVisitPhoto(file);if(error){toast.error(error);return}}setPhotos(ps=>[...ps,...files.map(file=>{const preview=URL.createObjectURL(file);previews.current.push(preview);return {file,preview,caption:''}})])}}/><Button variant="outline" className="min-h-[44px]" disabled={save.isPending||photos.length>=8} onClick={()=>input.current?.click()}><Camera className="h-4 w-4 mr-2"/>Add photos</Button><p className="text-xs text-muted-foreground">JPG, PNG or WebP · 10 MB each</p></div>
 {fields.map(([key,label,placeholder])=><div key={key} className="space-y-2"><Label htmlFor={`visit-${key}`}>{label}{key==='overall_notes'?' (required to send)':''}</Label><Textarea id={`visit-${key}`} value={notes[key]} maxLength={2000} placeholder={placeholder} rows={3} onChange={e=>setNotes(n=>({...n,[key]:e.target.value}))}/></div>)}
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 border-t pt-4"><Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button><Button variant="secondary" disabled={save.isPending} onClick={()=>save.mutate(false)}>Save draft</Button><Button disabled={save.isPending} onClick={()=>save.mutate(true)}>{save.isPending?'Saving…':'Send to pet parent'}</Button></div></div>;
}
