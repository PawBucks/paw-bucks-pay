import {fireEvent,render,screen} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {it,expect,vi} from 'vitest';
import {BookingPetChoice} from '@/components/care/BookingPetChoice';
const {from,eq}=vi.hoisted(()=>({from:vi.fn(),eq:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:'parent'}})}));
it('selects the owner pet for a non-grooming visit without changing pricing',async()=>{
 HTMLElement.prototype.scrollIntoView=vi.fn();
 const query:any={select:()=>query,eq:(...args:any[])=>{eq(...args);return query},order:()=>query,then:(resolve:any)=>resolve({data:[{id:'pet',name:'Biscuit'}],error:null})};from.mockReturnValue(query);const change=vi.fn();render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><BookingPetChoice value={null} onChange={change}/></QueryClientProvider>);
 const choice=await screen.findByRole('combobox',{name:'Pet for this visit (optional)'});fireEvent.keyDown(choice,{key:'Enter'});const option=await screen.findByRole('option',{name:'Biscuit'});fireEvent.keyDown(option,{key:'Enter'});expect(change).toHaveBeenCalledWith('pet');expect(eq).toHaveBeenCalledWith('user_id','parent');expect(from).toHaveBeenCalledWith('pet_profiles');
});
