import { CalendarCheck, Facebook, Globe, Instagram, Music2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export type ProLinkSet = { website?: string | null; instagram?: string | null; facebook?: string | null; tiktok?: string | null; booking?: string | null };

/** Website, booking and social links for a Pet Pro. Renders nothing when the listing has none. */
export function ProLinks({ name, links, compact = false }: { name: string; links: ProLinkSet; compact?: boolean }) {
  const items = [
    { key: "booking", href: links.booking, label: "Book online", Icon: CalendarCheck },
    { key: "website", href: links.website, label: "Website", Icon: Globe },
    { key: "instagram", href: links.instagram, label: "Instagram", Icon: Instagram },
    { key: "tiktok", href: links.tiktok, label: "TikTok", Icon: Music2 },
    { key: "facebook", href: links.facebook, label: "Facebook", Icon: Facebook },
  ].filter((i) => typeof i.href === "string" && /^https?:\/\//.test(i.href)).slice(0, compact ? 3 : 5);
  if (!items.length) return null;
  return (
    <>
      {items.map(({ key, href, label, Icon }) => (
        <Button key={key} size={compact ? "icon" : "sm"} variant={compact ? "ghost" : "outline"} className={compact ? "h-8 w-8" : undefined} asChild>
          <a href={href!} target="_blank" rel="noopener noreferrer" aria-label={`${label} for ${name}`}>
            <Icon className={compact ? "h-3.5 w-3.5" : "h-3 w-3 mr-1"} aria-hidden="true" />{!compact && label}
          </a>
        </Button>
      ))}
    </>
  );
}
