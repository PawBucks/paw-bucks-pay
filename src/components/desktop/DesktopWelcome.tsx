import { Link } from "react-router-dom";
import { ArrowUpRight, CalendarDays, Compass, Heart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePetOwnerDesktop } from "./PetOwnerLayout";
import parkPhoto from "@/assets/hero-dog-park.png";

export function DesktopWelcome({ firstName }: { firstName: string }) {
  const desktop = usePetOwnerDesktop();
  if (!desktop) return null;
  return <section className="owner-welcome" aria-label="Your pet care companion">
    <div className="owner-welcome-copy">
      <p className="mb-4 text-xs font-semibold uppercase tracking-[0.18em] text-primary">GOOD TO SEE YOU, {firstName}</p>
      <h1 className="text-4xl font-semibold leading-[1.12] tracking-tight xl:text-5xl">Their best life.<br /><span className="text-primary">Your next discovery.</span></h1>
      <p className="mt-4 max-w-sm text-base leading-relaxed text-muted-foreground">Find local care, explore new places, and make more memories together.</p>
      <div className="mt-7 flex flex-wrap gap-3">
        <Button asChild className="rounded-full px-6"><Link to="/discover"><Compass className="mr-2 h-4 w-4" />Explore local care</Link></Button>
        <Button asChild variant="outline" className="rounded-full"><Link to="/care"><Heart className="mr-2 h-4 w-4" />My pets & care</Link></Button>
      </div>
    </div>
    <Link to="/guides/pet-friendly-los-angeles" className="owner-welcome-photo group">
      <img src={parkPhoto} alt="Dogs exploring a sunny park together" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
      <div className="owner-photo-caption"><div><p className="text-xs uppercase tracking-widest opacity-80">A LITTLE ADVENTURE</p><p className="mt-1 text-lg font-semibold">Find your next favorite place.</p></div><ArrowUpRight className="h-6 w-6 shrink-0" /></div>
    </Link>
    <div className="owner-welcome-footer"><Heart className="h-4 w-4 text-primary" /><span>Care for every chapter of their life.</span><Link to="/my-bookings" className="ml-auto inline-flex items-center gap-2 text-primary"><CalendarDays className="h-4 w-4" />My bookings<ArrowUpRight className="h-4 w-4" /></Link></div>
  </section>;
}