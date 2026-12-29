import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";

/** Shared frame for the city, neighborhood and breed pages. */
export function LocalPageShell({ crumbs, children }: { crumbs?: { name: string; url: string }[]; children: ReactNode }) {
  const { user, signOut } = useAuth();
  return (
    <>
      <Header isAuthenticated={!!user} onLogout={user ? signOut : undefined} />
      <main className="min-h-screen bg-background pb-28">
        <div className="mx-auto max-w-4xl px-4 py-6 sm:py-10">
          {crumbs && (
            <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
              {crumbs.map((c, i) => (
                <Fragment key={c.url}>
                  {i > 0 && <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
                  {i === crumbs.length - 1 ? <span aria-current="page" className="text-foreground">{c.name}</span> : <Link to={c.url} className="py-1 hover:text-primary hover:underline">{c.name}</Link>}
                </Fragment>
              ))}
            </nav>
          )}
          {children}
        </div>
      </main>
      {user && <BottomNav />}
    </>
  );
}

/** A wrapping row of plain links to related pages. */
export function LinkGrid({ items }: { items: { to: string; label: string; note?: string }[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-6 sm:grid-cols-3">
      {items.map((i) => (
        <li key={i.to} className="min-w-0 border-b border-border">
          <Link to={i.to} className="flex min-h-[44px] flex-col justify-center py-2 font-medium text-foreground hover:text-primary">
            <span className="break-words">{i.label}</span>
            {i.note && <span className="text-xs font-normal text-muted-foreground">{i.note}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
