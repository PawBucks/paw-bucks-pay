import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PetSocialProfile from '@/pages/PetSocialProfile';
import { CommunityMedia } from '@/components/community/CommunityMedia';
const { state, fromMock, rpcMock } = vi.hoisted(() => ({ state: { pet: null as any }, fromMock: vi.fn(), rpcMock: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: fromMock, rpc: rpcMock, storage: { from: () => ({ createSignedUrl: () => Promise.resolve({ data: null, error: new Error('denied') }) }) } } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('@/hooks/useCommunityReactions', () => ({ useCommunityReactions: () => ({ likes: [], saves: [] }) }));
vi.mock('@/components/SEO', () => ({ SEO: () => null }));
vi.mock('@/components/EditPetProfileDialog', () => ({ EditPetProfileDialog: () => null }));
vi.mock('@/components/community/SocialPost', () => ({ SocialPost: () => null }));
const ID = 'ebe913fc-bd52-4231-9339-b78675169d15';
function page() { return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter initialEntries={[`/pets/${ID}`]}><Routes><Route path='/pets/:petId' element={<PetSocialProfile/>}/></Routes></MemoryRouter></QueryClientProvider>); }
beforeEach(() => {
 state.pet = {id:ID,name:'Apollo',photo_url:'https://example.test/pet.jpg',breed:'Boxer',age:'7 years old',is_owner:false};
 fromMock.mockReset(); rpcMock.mockReset();
 rpcMock.mockImplementation((name: string) => Promise.resolve({data: name === 'get_pet_social_profile' ? state.pet : {followers:0,following:0,is_following:false},error:null}));
 fromMock.mockImplementation(() => { const q:any={}; for(const method of ['select','eq','order']) q[method]=()=>q; q.range=()=>Promise.resolve({data:[],error:null}); return q; });
});
describe('Public pet profile privacy and photos', () => {
 it('shows another pet’s saved photo and basic facts without fetching private records or requiring posts', async () => {
  page(); expect(await screen.findByRole('heading',{name:'Apollo'})).toBeInTheDocument();
  expect(screen.getByRole('img',{name:'Apollo'})).toHaveAttribute('src','https://example.test/pet.jpg');
  expect(screen.getByText('Boxer · 7 years old')).toBeInTheDocument();
  expect(fromMock).not.toHaveBeenCalledWith('pet_profiles');
  expect(await screen.findByRole('button',{name:'Follow'})).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Edit profile'})).not.toBeInTheDocument();
 });
 it('does not display a denied or blocked profile', async () => {
  state.pet=null; page(); expect(await screen.findByRole('heading',{name:"This pet's profile isn't available."})).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Follow'})).not.toBeInTheDocument();
 });
 it('uses fallback media when signing fails and reports broken images', async () => {
  render(<CommunityMedia path='private.jpg' url='https://example.test/fallback.jpg'/>);
  const image=await screen.findByRole('img',{name:'Community pet photo'});
  await waitFor(()=>expect(image).toHaveAttribute('src','https://example.test/fallback.jpg'));
  fireEvent.error(image); expect(screen.getByRole('status')).toHaveTextContent('Media unavailable.');
 });
});
