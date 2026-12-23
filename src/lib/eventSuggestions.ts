import { z } from "zod";
import type { Tables } from "@/integrations/supabase/types";
export type EventSuggestion = Tables<"guide_event_suggestions">;
export const eventCategories = { social: "Socials & meetups", adoption: "Adoption", training: "Training", wellness: "Wellness & clinics", festival: "Festivals", fundraiser: "Fundraisers" };
export const localEventToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
export const safeEventUrl = (value: string) => { try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password && !/\s/.test(value); } catch { return false; } };
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid event date.").refine(v => !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v, "Choose a valid event date.");
export const eventFieldsSchema = z.object({
 name: z.string().trim().min(2, "Enter an event name.").max(120), area: z.string().trim().min(2, "Enter a city or neighborhood.").max(160), address: z.string().trim().min(5, "Enter the venue address.").max(300), description: z.string().trim().min(10, "Describe the event (at least 10 characters).").max(1500), category: z.enum(["social","adoption","training","wellness","festival","fundraiser"]), event_date: date, end_date: z.union([date,z.literal("")]), schedule: z.string().trim().max(300), website_url: z.string().trim().max(500).refine(safeEventUrl, "Enter the organizer's full https link."),
});
export const eventSuggestionSchema = eventFieldsSchema.superRefine((v,ctx) => {
 if(v.event_date < localEventToday()) ctx.addIssue({ code: "custom", path: ["event_date"], message: "Choose an upcoming event date." });
 if(v.end_date && v.end_date < v.event_date) ctx.addIssue({ code: "custom", path: ["end_date"], message: "End date must be on or after the start date." });
});
export type EventSuggestionInput = Required<z.infer<typeof eventFieldsSchema>>;
export const emptyEventSuggestion: EventSuggestionInput = { name:"",area:"",address:"",description:"",category:"social",event_date:"",end_date:"",schedule:"",website_url:"" };
export const eventPayload = (v: EventSuggestionInput) => ({ ...v, end_date: v.end_date || null });
export function eventDateLabel(date: string) { return new Intl.DateTimeFormat("en-US", { timeZone:"America/Los_Angeles", month:"short", day:"numeric", year:"numeric" }).format(new Date(`${date}T12:00:00-08:00`)); }
