import { createContext, useContext, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, CalendarDays, Cat, Compass, Dog, Heart, Home, LogIn, LogOut, MapPin, PanelLeftClose, PanelLeftOpen, PawPrint, Plus, Search, Settings, ShoppingBag, Store, Trees, TriangleAlert, Users, Wallet } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { getUserAccessInfo } from "@/lib/userAccessCache";
import { isGuestDesktopPath, isOwnerDesktopPath, isPetOwnerDesktopAccount } from "@/lib/petOwnerDesktop";
import { NotificationsDropdown } from "@/components/NotificationsDropdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import logo from "@/assets/logo.png";

const DesktopContext = createContext(false);
export const usePetOwnerDesktop = () => useContext(DesktopContext);
const items = [
  { title: "Home", to: "/home", icon: Home },
  { title: "Discover", to: "/discover", icon: Compass },
  { title: "Community", to: "/community", icon: Users },
  { title: "Care", to: "/care", icon: Heart },
  { title: "Wallet", to: "/wallet", icon: Wallet },
  { title: "Market", to: "/pet-store", icon: ShoppingBag },
];
const extras = [
  { title: "My bookings", to: "/my-bookings", icon: CalendarDays },
  { title: "Lost pets", to: "/lost-pets", icon: TriangleAlert },
];
const guestItems = [
  { title: "Home", to: "/", icon: Home },
  { title: "Discover", to: "/discover", icon: Compass },
  { title: "Pet care by city", to: "/pet-care", icon: MapPin },
  { title: "Market", to: "/pet-store", icon: ShoppingBag },
  { title: "Lost pets", to: "/lost-pets", icon: TriangleAlert },
];
const guestExtras = [
  { title: "Dog breeds", to: "/breeds", icon: Dog },
  { title: "Cat breeds", to: "/cat-breeds", icon: Cat },
  { title: "Pet-friendly LA", to: "/guides/pet-friendly-los-angeles", icon: Trees },
  { title: "Wellness plans", to: "/guides/wellness-plans-comparison", icon: BookOpen },
];

export function PetOwnerLayout() {
  const { user, signOut } = useAuth();
  const { pathname, search: query, hash } = useLocation();
  const navigate = useNavigate();
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState("");
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const eligiblePath = isOwnerDesktopPath(pathname);
  const access = useQuery({
    queryKey: ["owner-desktop-access", user?.id],
    enabled: !!user && desktop && eligiblePath,
    queryFn: () => getUserAccessInfo(user!.id), staleTime: 60_000,
  });
  const guest = !user;
  const active = desktop && (guest ? isGuestDesktopPath(pathname) : eligiblePath && isPetOwnerDesktopAccount(access.data));
  if (!active) return <DesktopContext.Provider value={false}><Outlet /></DesktopContext.Provider>;

  const mainLinks = guest ? guestItems : items;
  const moreLinks = guest ? guestExtras : extras;
  const signInPath = `/auth?redirect=${encodeURIComponent(pathname + query + hash)}`;
  const current = [...mainLinks, ...moreLinks].find(i => pathname === i.to || pathname.startsWith(`${i.to}/`));
  const renderLink = (item: typeof items[number]) => (
    <NavLink key={item.to} to={item.to} title={collapsed ? item.title : undefined} aria-label={item.title}
      className={({ isActive }) => cn("owner-side-link", isActive && "owner-side-link-active")}>
      <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      {!collapsed && <span>{item.title}</span>}
    </NavLink>
  );
  return <DesktopContext.Provider value={true}>
    <div className={cn("owner-workspace", collapsed && "owner-workspace-collapsed")}>
      <a href="#owner-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-card focus:p-4">Skip to content</a>
      <aside className="owner-sidebar" aria-label={guest ? "PawBucks sidebar" : "Pet owner sidebar"}>
        <Link to={guest ? "/" : "/home"} aria-label="PawBucks home" className="owner-brand">
          {collapsed ? <PawPrint className="h-7 w-7 text-primary" /> : <img src={logo} alt="PawBucks" className="h-12 w-auto object-contain" />}
        </Link>
        <nav aria-label={guest ? "Main navigation" : "Pet owner navigation"} className="flex-1 space-y-1 overflow-y-auto">
          {!collapsed && <p className="owner-nav-label">YOUR EVERYDAY COMPANION</p>}
          {mainLinks.map(renderLink)}
          <div className="my-5 border-t border-border/60" />
          {moreLinks.map(renderLink)}
          {!guest && <Link to="/community?compose=1" aria-label="Share a moment" title={collapsed ? "Share a moment" : undefined} className="owner-share">
            <Plus className="h-5 w-5 shrink-0" />{!collapsed && "Share a moment"}
          </Link>}
        </nav>
        {!guest && !collapsed && <div className="owner-sidebar-note"><Heart className="h-5 w-5 text-primary" /><p>A little care.<br /><span className="font-semibold text-foreground">A happier life together.</span></p></div>}
        <div className="space-y-1 border-t border-border/60 pt-3">
          {guest ? <>
            {renderLink({ title: "For businesses", to: "/merchants", icon: Store })}
            <Link to={signInPath} aria-label="Sign in" title={collapsed ? "Sign in" : undefined} className="owner-share owner-sign-in"><LogIn className="h-5 w-5 shrink-0" aria-hidden="true" />{!collapsed && "Sign in"}</Link>
          </> : <>
          {renderLink({ title: "Profile", to: "/profile", icon: PawPrint })}
          {renderLink({ title: "Settings", to: "/notification-preferences", icon: Settings })}
          <button type="button" onClick={() => void signOut()} aria-label="Sign out" title={collapsed ? "Sign out" : undefined} className="owner-side-link w-full"><LogOut className="h-5 w-5 shrink-0" />{!collapsed && "Sign out"}</button>
          </>}
        </div>
      </aside>
      <header className="owner-topbar">
        <div className="flex shrink-0 items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => setCollapsed(c => !c)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed}>
            {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </Button>
          <span className="text-sm font-semibold">{current?.title || (guest ? "PawBucks" : "Your PawBucks")}</span>
        </div>
        <form role="search" className="relative mx-6 w-full max-w-md" onSubmit={e => { e.preventDefault(); if (search.trim()) { navigate(`/discover?q=${encodeURIComponent(search.trim())}`); setSearch(""); } }}>
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input value={search} onChange={e => setSearch(e.target.value)} aria-label="Find pet care" placeholder="Find care, places & pet professionals" maxLength={100} className="rounded-full border-border/70 bg-muted/50 pl-10 pr-12" />
          <Button type="submit" variant="ghost" size="icon" aria-label="Search pet care" className="absolute right-0 top-0 rounded-full"><Compass className="h-4 w-4 text-primary" /></Button>
        </form>
        <div className="flex shrink-0 items-center gap-3">
          {user && <><NotificationsDropdown userId={user.id} />
          <Link to="/profile" aria-label="Your profile" className="flex h-10 w-10 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-primary"><PawPrint className="h-5 w-5" /></Link></>}
        </div>
      </header>
      <div id="owner-content" className="owner-content" tabIndex={-1} data-owner-path={pathname}><Outlet /></div>
    </div>
  </DesktopContext.Provider>;
}