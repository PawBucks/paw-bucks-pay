import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RADIUS_OPTIONS, SORT_OPTIONS, parseRadius, type SearchSort } from "@/lib/careSearch";

type Props = {
  sort: SearchSort;
  onSort: (sort: SearchSort) => void;
  radius: number | null;
  onRadius: (radius: number | null) => void;
  located: boolean;
  locating: boolean;
  onLocate: () => void;
};

/** Order and distance controls shared by the landing and in-app searches. */
export function SearchFilters({ sort, onSort, radius, onRadius, located, locating, onLocate }: Props) {
  return (
    <div className="my-4 flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Sort results" className="flex flex-wrap gap-1">
        {SORT_OPTIONS.map((o) => (
          <Button key={o.value} type="button" size="sm" variant={sort === o.value ? "default" : "outline"}
            className="h-9 px-3 text-xs" aria-pressed={sort === o.value}
            disabled={o.value === "closest" && locating}
            onClick={() => { onSort(o.value); if (o.value === "closest" && !located) onLocate(); }}>
            {o.value === "closest" && <MapPin className="mr-1 h-3.5 w-3.5" aria-hidden="true" />}
            {o.value === "closest" && locating ? "Locating…" : o.label}
          </Button>
        ))}
      </div>
      {located && (
        <Select value={radius ? String(radius) : "any"} onValueChange={(v) => onRadius(parseRadius(v))}>
          <SelectTrigger className="h-9 w-auto gap-2 text-xs" aria-label="Distance"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any distance</SelectItem>
            {RADIUS_OPTIONS.map((r) => <SelectItem key={r} value={String(r)}>Within {r} miles</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      {sort === "price" && <p className="basis-full text-xs text-muted-foreground">Results without a listed price appear last.</p>}
    </div>
  );
}
