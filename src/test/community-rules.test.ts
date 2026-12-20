import { describe,it,expect } from 'vitest';
import { guideFreshness,validateCommunityMedia } from '../lib/community';
describe('Community media rules',()=>{
 it('accepts a short pet video',()=>expect(validateCommunityMedia({type:'video/mp4',size:1024},60)).toBeNull());
 it('rejects videos longer than 60 seconds',()=>expect(validateCommunityMedia({type:'video/mp4',size:1024},61)).not.toBeNull());
 it('rejects unsupported uploads',()=>expect(validateCommunityMedia({type:'text/html',size:10})).not.toBeNull());
 it('limits media to 50 MB',()=>expect(validateCommunityMedia({type:'image/jpeg',size:50*1024*1024+1})).not.toBeNull());
});
describe('Guide freshness',()=>{
 it('never labels missing source verification as current',()=>expect(guideFreshness(null)).toBe('Not yet verified'));
 it('flags older than 90 days for rechecking',()=>expect(guideFreshness('2026-01-01T00:00:00Z',Date.parse('2026-04-02T00:00:00Z'))).toBe('Needs rechecking'));
});
import { captionFitsPhoto,packFromPosts,petStats } from '../lib/community';
const moment=(o:Partial<Parameters<typeof petStats>[0][number]>)=>({id:'p',pet_id:null,pet_name:null,text:'Hi',media_path:null,media_url:null,media_type:null,likes_count:0,comments_count:0,...o});
describe('Community feed layout rules',()=>{
 it('lists each pet once, newest first, with its most recent photo',()=>{
  const pack=packFromPosts([moment({pet_id:'a',pet_name:'Uno'}),moment({pet_id:'b',pet_name:'Poppy',media_type:'image',media_path:'b.jpg'}),moment({pet_id:'a',pet_name:'Uno',media_type:'image',media_path:'a.jpg'}),moment({pet_id:'a',pet_name:'Uno',media_type:'video',media_path:'a.mp4'}),moment({})]);
  expect(pack).toEqual([{id:'a',name:'Uno',path:'a.jpg',url:null},{id:'b',name:'Poppy',path:'b.jpg',url:null}]);
 });
 it('keeps long captions and video captions off the media',()=>{
  expect(captionFitsPhoto({text:'Enjoying the sunset',media_type:'image'})).toBe(true);
  expect(captionFitsPhoto({text:'x'.repeat(121),media_type:'image'})).toBe(false);
  expect(captionFitsPhoto({text:'Zoomies',media_type:'video'})).toBe(false);
 });
 it('totals a pet\'s moments, likes and comments',()=>expect(petStats([moment({likes_count:3,comments_count:1}),moment({likes_count:4,comments_count:2})])).toEqual({moments:2,likes:7,comments:3}));
});
