import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QuoteInbox } from '@/components/quotes/QuoteInbox';
const {rpc} = vi.hoisted(() => ({rpc:vi.fn()}));
vi.mock('@/integrations/supabase/client', () => ({supabase:{rpc}}));
const makeQuote = (status='pending') => ({id:'request-1',search_query:'Dog Walker',details:'Thirty-minute walks twice a week.',pet_name:'Biscuit',species:'dog',preferred_date:'2027-01-05',status:'open',created_at:'2026-12-28T08:00:00Z',recipients:[{id:'recipient-1',merchant_id:'merchant-1',business_name:'Local Walker',status,amount_usd:status==='quoted'?30.5:null,reply:null}]});
function mount(merchantId?:string) { const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});render(<QueryClientProvider client={client}><MemoryRouter><QuoteInbox merchantId={merchantId}/></MemoryRouter></QueryClientProvider>); }
beforeEach(() => {rpc.mockReset();});
describe('quote inbox actions', () => {
 it('business replies with a validated estimate to its own recipient',async () => {
  rpc.mockImplementation((name:string) => Promise.resolve({data:name==='list_care_quotes'?[makeQuote()]:null,error:null}));mount('merchant-1');
  fireEvent.change(await screen.findByLabelText('Estimate (USD)'),{target:{value:'30.50'}});fireEvent.change(screen.getByLabelText('Reply to pet parent'),{target:{value:'Available weekdays'}});fireEvent.click(screen.getByRole('button',{name:'Send estimate'}));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith('respond_care_quote',{p_recipient:'recipient-1',p_decline:false,p_amount:30.5,p_reply:'Available weekdays'}));
 });
 it('does not send a fractional-cent estimate and retains the form',async () => {
  rpc.mockResolvedValue({data:[makeQuote()],error:null});mount('merchant-1');
  fireEvent.change(await screen.findByLabelText('Estimate (USD)'),{target:{value:'30.999'}});fireEvent.change(screen.getByLabelText('Reply to pet parent'),{target:{value:'Available'}});fireEvent.click(screen.getByRole('button',{name:'Send estimate'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('two decimal places');expect(rpc.mock.calls.some(c=>c[0]==='respond_care_quote')).toBe(false);
 });
 it('supports declining with no estimate and keeps a failed reply retryable',async () => {
  rpc.mockImplementation((name:string) => Promise.resolve(name==='list_care_quotes'?{data:[makeQuote()],error:null}:{data:null,error:new Error('unavailable')}));mount('merchant-1');
  fireEvent.click(await screen.findByLabelText('Unable to provide this service'));fireEvent.change(screen.getByLabelText('Reply to pet parent'),{target:{value:'Fully booked'}});fireEvent.click(screen.getByRole('button',{name:'Send decline'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be sent');expect(screen.getByRole('button',{name:'Send decline'})).toBeEnabled();expect(rpc).toHaveBeenCalledWith('respond_care_quote',{p_recipient:'recipient-1',p_decline:true,p_amount:null,p_reply:'Fully booked'});
 });
 it('pet parent selects a saved quote, never calls booking or payment',async () => {
  rpc.mockImplementation((name:string) => Promise.resolve({data:name==='list_care_quotes'?[makeQuote('quoted')]:null,error:null}));mount();fireEvent.click(await screen.findByRole('button',{name:'Choose this quote'}));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith('close_care_quote',{p_request:'request-1',p_recipient:'recipient-1'}));expect(rpc.mock.calls.every(c=>['close_care_quote','list_care_quotes'].includes(c[0]))).toBe(true);
 });
});
