import { describe, expect, it } from 'vitest';
import { quoteCandidates, quoteRequestSchema, quoteReplySchema } from '@/lib/careQuotes';
const ids = ['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004'];
const request = {petName:'Biscuit',species:'dog',details:'A thirty minute walk',merchants:[ids[0]]};
describe('care quote rules', () => {
  it('deduplicates services and network providers, excludes external listings', () => {
    expect(quoteCandidates({services:[{merchant_id:ids[0],business_name:'Walker'}],providers:[{source:'network',id:ids[0],business_name:'Walker'},{source:'public',id:ids[1],business_name:'External'}]})).toEqual([{id:ids[0],name:'Walker',distance:undefined}]);
  });
  it('accepts one to three distinct recipients', () => { for (let n=1;n<=3;n++) expect(quoteRequestSchema.safeParse({...request,merchants:ids.slice(0,n)}).success).toBe(true); });
  it('rejects no recipients, more than three and duplicates', () => { for(const merchants of [[],ids,[ids[0],ids[0]]]) expect(quoteRequestSchema.safeParse({...request,merchants}).success).toBe(false); });
  it('requires pet basics and meaningful request details', () => { for(const change of [{petName:''},{species:'unknown'},{details:'Walk'}]) expect(quoteRequestSchema.safeParse({...request,...change}).success).toBe(false); });
  it('requires a positive USD estimate with at most two decimals', () => { for(const amount of ['0','-1','30.999','abc','100001']) expect(quoteReplySchema.safeParse({decline:false,amount,reply:'Available'}).success).toBe(false); expect(quoteReplySchema.safeParse({decline:false,amount:'30.50',reply:'Available'}).success).toBe(true); });
  it('allows a decline without an estimate but requires an explanation', () => { expect(quoteReplySchema.safeParse({decline:true,amount:'',reply:'Not available'}).success).toBe(true); expect(quoteReplySchema.safeParse({decline:true,amount:'',reply:''}).success).toBe(false); });
});
