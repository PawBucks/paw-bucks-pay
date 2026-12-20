import { memo, useCallback } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Compass, Heart, Home, Plus, Wallet, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = { title: string; to: string; icon: LucideIcon; ariaLabel: string };
const leftItems: NavItem[] = [
  { title: "Feed", to: "/community", icon: Home, ariaLabel: "Community feed" },
  { title: "Discover", to: "/discover", icon: Compass, ariaLabel: "Discover places, events and care" },
];
const rightItems: NavItem[] = [
  { title: "Care", to: "/care", icon: Heart, ariaLabel: "Care Hub: pets, bookings and saved places" },
  { title: "Wallet", to: "/wallet", icon: Wallet, ariaLabel: "PawBucks wallet" },
];

const BottomNavComponent = () => {
  const location = useLocation();

  const isActiveRoute = useCallback((path: string) => {
    if (path === "/community") {
      return location.pathname.startsWith("/community") || location.pathname.startsWith("/pets/") || location.pathname === "/home" || location.pathname === "/";
    }
    if (path === "/care") {
      return ["/care", "/my-bookings", "/activity", "/my-deals", "/pet-health", "/pet-id"].some((p) => location.pathname.startsWith(p));
    }
    return location.pathname.startsWith(path);
  }, [location.pathname]);

  const renderItem = (item: NavItem) => {
    const isActive = isActiveRoute(item.to);
    return (
      <NavLink
        key={item.to}
        to={item.to}
        className={cn(
          "flex min-h-[48px] min-w-[56px] flex-col items-center justify-center gap-0.5 rounded-full px-2 transition-colors active:scale-95 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          isActive ? "text-dock-foreground" : "text-dock-foreground/50 hover:text-dock-foreground/80",
        )}
        aria-label={item.ariaLabel}
        aria-current={isActive ? "page" : undefined}
      >
        <item.icon className="h-5 w-5" fill={isActive ? "currentColor" : "none"} aria-hidden="true" />
        <span className={cn("text-[10px] leading-tight", isActive ? "font-semibold" : "font-medium")}>{item.title}</span>
      </NavLink>
    );
  };

  return (
    <nav
      className="md:hidden fixed inset-x-0 bottom-0 z-50 px-4 pointer-events-none will-change-transform"
      role="navigation"
      aria-label="Main navigation"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      <div className="pointer-events-auto mx-auto flex max-w-sm items-center justify-between rounded-full bg-dock px-3 py-1.5 text-dock-foreground shadow-[var(--shadow-xl)]">
        {leftItems.map(renderItem)}
        <Link
          to="/community?compose=1"
          aria-label="Share a pet moment"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[image:var(--gradient-primary)] text-primary-foreground shadow-[var(--shadow-glow-primary)] transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="h-6 w-6" strokeWidth={2.5} aria-hidden="true" />
        </Link>
        {rightItems.map(renderItem)}
      </div>
    </nav>
  );
};

export const BottomNav = memo(BottomNavComponent);
