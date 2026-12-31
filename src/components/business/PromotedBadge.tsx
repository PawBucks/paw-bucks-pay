import { Megaphone } from "lucide-react";
import { cn } from "@/lib/utils";

export const PromotedBadge = ({ className }: { className?: string }) => (
  <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-foreground", className)}>
    <Megaphone className="h-3 w-3" aria-hidden />Promoted
  </span>
);
