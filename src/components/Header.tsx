import { memo } from"react";
import { useNavigate, useLocation } from"react-router-dom";
import { Button } from"@/components/ui/button";
import { LogOut, Menu } from"lucide-react";
import {
 DropdownMenu,
 DropdownMenuContent,
 DropdownMenuItem,
 DropdownMenuTrigger,
 DropdownMenuSeparator,
} from"@/components/ui/dropdown-menu";
import { NotificationsDropdown } from"@/components/NotificationsDropdown";
import logo from"@/assets/logo.png";
import { usePetOwnerDesktop } from "@/components/desktop/PetOwnerLayout";

interface MenuItem {
 label: string;
 path: string;
}

interface HeaderProps {
 menuItems?: MenuItem[];
 isAuthenticated?: boolean;
 onLogout?: () => void;
 userId?: string;
 variant?:"petowner" |"merchant";
}

const HeaderComponent = ({ menuItems, isAuthenticated = false, onLogout, userId, variant ="petowner" }: HeaderProps) => {
 const navigate = useNavigate();
 const location = useLocation();
 const desktop = usePetOwnerDesktop();
 const isActive = (path: string) =>
 location.pathname === path || location.pathname.startsWith(path +"/");
 
 const defaultMenuItems: MenuItem[] = [
 { label:"For Pet Owners", path:"/" },
 { label:"Marketplace", path:"/pet-store" },
 { label:"Lost Pets", path:"/lost-pets" },
 { label:"For Pet Merchants", path:"/merchants" }
 ];

 const petOwnerMenuItems: MenuItem[] = [
 { label:"Home", path:"/home" },
 { label:"Discover", path:"/discover" },
 { label:"Community", path:"/community" },
 { label:"Marketplace", path:"/pet-store" },
 { label:"Lost Pets", path:"/lost-pets" },
 { label:"PawBucks Wallet", path:"/pawbucks/wallet" },
 { label:"Profile", path:"/profile" }
 ];

 const merchantMenuItems: MenuItem[] = [
 { label:"Dashboard", path:"/merchant-dashboard" },
 { label:"Offers", path:"/merchant/offers" },
 { label:"Community", path:"/community" },
 { label:"Analytics", path:"/merchant-analytics" },
 { label:"Products", path:"/merchant/products" },
 { label:"Transactions", path:"/merchant/transactions" },
 { label:"PawBucks Wallet", path:"/merchant/pawbucks" }
 ];

 if (desktop) return null;
 return (
 <header 
 data-owner-legacy-header=""
 className="border-b border-border/40 bg-card/98 backdrop-blur-xl sticky top-0 z-50 shadow-[var(--shadow-soft)]" 
 role="banner"
 style={{
 paddingTop:'max(0.5rem, env(safe-area-inset-top))',
 }}
 >
 <nav className="container mx-auto px-3 sm:px-6 lg:px-8 py-2 sm:py-3 flex items-center justify-between gap-2 sm:gap-3" aria-label="Main navigation">
 <button
 type="button"
 className="flex items-center gap-3 cursor-pointer hover:opacity-90 transition-opacity duration-150 active:scale-[0.98] touch-manipulation group shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
 onClick={() => navigate(variant ==="merchant" ?"/merchant-dashboard" :"/")}
 aria-label={variant ==="merchant" ?"Go to merchant dashboard" :"Go to home page"}
 >
 <img 
 src={logo} 
 alt="PawBucks Logo - Return to homepage" 
 className="h-11 sm:h-16 md:h-20 w-auto object-contain"
 width={80}
 height={80}
 loading="eager"
 />
 </button>
 
 <div className="flex items-center gap-1 sm:gap-3">
 {/* Desktop Navigation Links for Authenticated Users */}
 {isAuthenticated && variant ==="petowner" && (
 <div className="hidden md:flex items-center gap-1">
 {petOwnerMenuItems.map((item) => (
 <Button
 key={item.path}
 variant="ghost"
 onClick={() => navigate(item.path)}
 aria-current={isActive(item.path) ?"page" : undefined}
 className="text-sm font-medium hover:text-accent aria-[current=page]:text-accent aria-[current=page]:font-semibold"
 >
 {item.label ==="Marketplace" ?"Market" : item.label}
 </Button>
 ))}
 </div>
 )}

 {/* Desktop Navigation Links for Authenticated Merchants */}
 {isAuthenticated && variant ==="merchant" && (
 <div className="hidden md:flex items-center gap-1">
 {merchantMenuItems.map((item) => (
 <Button
 key={item.path}
 variant="ghost"
 onClick={() => navigate(item.path)}
 aria-current={isActive(item.path) ?"page" : undefined}
 className="text-sm font-medium hover:text-accent aria-[current=page]:text-accent aria-[current=page]:font-semibold"
 >
 {item.label}
 </Button>
 ))}
 </div>
 )}

 {/* Desktop Navigation Links for Unauthenticated Users */}
 {!isAuthenticated && (
 <div className="hidden md:flex items-center gap-2">
 {(menuItems || defaultMenuItems).map((item) => (
 <Button
 key={item.path}
 variant="ghost"
 onClick={() => navigate(item.path)}
 aria-current={isActive(item.path) ?"page" : undefined}
 className="text-sm font-medium hover:text-accent aria-[current=page]:text-accent aria-[current=page]:font-semibold"
 >
 {item.label}
 </Button>
 ))}
 </div>
 )}

 {isAuthenticated && onLogout ? (
 <>
 {userId && <NotificationsDropdown userId={userId} />}
 {/* Desktop logout button */}
 <Button
 onClick={onLogout}
 variant="ghost"
 className="hidden md:inline-flex gap-2 min-h-[44px] touch-manipulation text-muted-foreground hover:text-destructive"
 >
 <LogOut className="h-4 w-4" aria-hidden="true" />
 <span>Logout</span>
 </Button>
 {/* Mobile hamburger: nav links + logout */}
 <DropdownMenu>
 <DropdownMenuTrigger asChild>
 <Button
 size="icon"
 variant="outline"
 className="md:hidden h-11 w-11 min-h-[44px] min-w-[44px] touch-manipulation"
 aria-label="Open navigation menu"
 aria-haspopup="menu"
 >
 <Menu className="h-5 w-5" />
 </Button>
 </DropdownMenuTrigger>
 <DropdownMenuContent align="end" sideOffset={8} aria-label="Pet owner navigation" className="w-56 bg-card z-50">
 {(variant ==="merchant" ? merchantMenuItems : petOwnerMenuItems).map((item) => (
 <DropdownMenuItem
 key={item.path}
 onClick={() => navigate(item.path)}
 aria-current={isActive(item.path) ?"page" : undefined}
 className="cursor-pointer min-h-[44px] touch-manipulation"
 >
 {item.label}
 </DropdownMenuItem>
 ))}
 <DropdownMenuSeparator />
 <DropdownMenuItem
 onClick={onLogout}
 className="cursor-pointer min-h-[44px] touch-manipulation text-destructive focus:text-destructive"
 >
 <LogOut className="h-4 w-4 mr-2" aria-hidden="true" />
 Logout
 </DropdownMenuItem>
 </DropdownMenuContent>
 </DropdownMenu>
 </>
 ) : (
 <DropdownMenu>
 <DropdownMenuTrigger asChild>
 <Button
 size="icon"
 variant="outline"
 className="md:hidden h-11 w-11 min-h-[44px] min-w-[44px] touch-manipulation"
 aria-label="Open navigation menu"
 aria-haspopup="menu"
 >
 <Menu className="h-5 w-5" />
 </Button>
 </DropdownMenuTrigger>
 <DropdownMenuContent align="end" sideOffset={8} aria-label="Main navigation" className="w-56 bg-card z-50">
 {(menuItems || defaultMenuItems).map((item) => (
 <DropdownMenuItem
 key={item.path}
 onClick={() => navigate(item.path)}
 aria-current={isActive(item.path) ?"page" : undefined}
 className="cursor-pointer min-h-[44px] touch-manipulation"
 >
 {item.label}
 </DropdownMenuItem>
 ))}
 </DropdownMenuContent>
 </DropdownMenu>
 )}
 </div>
 </nav>
 </header>
 );
};

export const Header = memo(HeaderComponent);
