import type { LucideIcon } from "lucide-react";
import {
  CarFront,
  Check,
  Dog,
  Droplets,
  Mountain,
  ShieldCheck,
  ShowerHead,
  TentTree,
  Toilet,
  Trash2,
  Umbrella,
  Utensils,
} from "lucide-react";
import { cn } from "@/lib/utils";

function amenityIcon(amenity: string): LucideIcon {
  const value = amenity.toLowerCase();
  if (value.includes("water") || value.includes("drinking")) return Droplets;
  if (value.includes("patio") || value.includes("outdoor") || value.includes("shad")) return Umbrella;
  if (value.includes("menu") || value.includes("food")) return Utensils;
  if (value.includes("fenc") || value.includes("gate") || value.includes("off-leash")) return ShieldCheck;
  if (value.includes("small dog") || value.includes("large dog")) return Dog;
  if (value.includes("parking")) return CarFront;
  if (value.includes("restroom")) return Toilet;
  if (value.includes("shower")) return ShowerHead;
  if (value.includes("waste") || value.includes("trash")) return Trash2;
  if (value.includes("trail") || value.includes("hiking")) return Mountain;
  if (value.includes("camp")) return TentTree;
  return Check;
}

export function PlaceAmenityBadges({ amenities, limit, className }: { amenities?: string[]; limit?: number; className?: string }) {
  if (!amenities?.length) return null;
  const visible = typeof limit === "number" ? amenities.slice(0, limit) : amenities;
  const remaining = amenities.length - visible.length;
  return (
    <ul className={cn("flex flex-wrap gap-1.5", className)} aria-label="Dog-friendly amenities">
      {visible.map((amenity) => {
        const Icon = amenityIcon(amenity);
        return (
          <li key={amenity} className="inline-flex items-center gap-1.5 rounded-full border border-primary/15 bg-primary/5 px-2.5 py-1 text-[11px] font-medium text-primary">
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {amenity}
          </li>
        );
      })}
      {remaining > 0 && <li className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">+{remaining} more</li>}
    </ul>
  );
}
