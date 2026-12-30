import { describe,it,expect } from 'vitest';
import {careNotesSchema,visitNotesSchema,validateVisitPhoto} from '@/lib/careCards';
describe('private care instructions',()=>{
 it('allows only owner-entered care categories',()=>{expect(careNotesSchema.parse({feeding:'Breakfast at 8',alone_time:'One hour',allergies:'No chicken'})).toEqual({feeding:'Breakfast at 8',alone_time:'One hour',allergies:'No chicken'})});
 it('rejects clinical records and recipient permissions inside notes',()=>{expect(careNotesSchema.safeParse({medical_records:'secret'}).success).toBe(false);expect(careNotesSchema.safeParse({merchant_id:'anyone'}).success).toBe(false)});
 it('caps each instruction and rejects non-text values',()=>{expect(careNotesSchema.safeParse({routine:'a'.repeat(1001)}).success).toBe(false);expect(careNotesSchema.safeParse({feeding:123}).success).toBe(false)});
});
describe('post-visit reports',()=>{
 const notes={overall_notes:'A calm thirty-minute walk',behavior_notes:'Happy',skin_coat_notes:'',recommendations:'Bring water'};
 it('requires an actual summary before sending',()=>{expect(visitNotesSchema.safeParse({...notes,overall_notes:'  '}).success).toBe(false);expect(visitNotesSchema.parse(notes).overall_notes).toBe(notes.overall_notes)});
 it('bounds all report notes',()=>{expect(visitNotesSchema.safeParse({...notes,recommendations:'x'.repeat(2001)}).success).toBe(false)});
 it('accepts the supported photos up to ten megabytes',()=>{for(const type of ['image/jpeg','image/png','image/webp'])expect(validateVisitPhoto({type,size:10*1024*1024})).toBeNull()});
 it('rejects unsupported or oversized photos before uploads',()=>{expect(validateVisitPhoto({type:'image/svg+xml',size:10})).toMatch('JPG');expect(validateVisitPhoto({type:'image/jpeg',size:10*1024*1024+1})).toMatch('10 MB')});
});
