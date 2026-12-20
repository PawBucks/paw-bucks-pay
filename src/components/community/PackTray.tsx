import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { PawBucksIcon } from '@/components/PawBucksIcon';
import { useCommunityMediaUrl } from './CommunityMedia';
import type { PackPet } from '@/lib/community';

function PackPetTile({ pet }: { pet: PackPet }) {
  const src = useCommunityMediaUrl(pet.path, pet.url);
  return (
    <Link to={`/pets/${pet.id}`} aria-label={`${pet.name}'s profile`} className="group flex w-[72px] shrink-0 flex-col items-center gap-1.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="rounded-[1.35rem] bg-[image:var(--gradient-primary)] p-[2px]">
        <span className="flex h-[66px] w-[66px] items-center justify-center overflow-hidden rounded-[1.2rem] border-2 border-background bg-muted">
          {src ? <img src={src} alt="" className="h-full w-full object-cover transition-transform group-hover:scale-105" loading="lazy" /> : <PawBucksIcon alt="" className="h-8 w-8" />}
        </span>
      </span>
      <span className="w-full truncate text-center text-xs font-medium">{pet.name}</span>
    </Link>
  );
}

/** The row of pets across the top of the feed: a shortcut to post, then pets with recent moments. */
export function PackTray({ pets, onCompose }: { pets: PackPet[]; onCompose: () => void }) {
  return (
    <section aria-label="Pets with recent moments" className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
      <button type="button" onClick={onCompose} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex h-[70px] w-[70px] items-center justify-center rounded-[1.35rem] bg-[image:var(--gradient-primary)] text-primary-foreground shadow-[var(--shadow-glow-primary)]"><Plus className="h-7 w-7" strokeWidth={2.5} /></span>
        <span className="text-xs font-medium">Share</span>
      </button>
      {pets.map(p => <PackPetTile key={p.id} pet={p} />)}
    </section>
  );
}
