import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Megaphone, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ServicePurchaseDialog } from "@/components/merchant/ServicePurchaseDialog";
import { PromotedBadge } from "./PromotedBadge";

type Status = {
  can_post: boolean;
  free_available: boolean;
  next_free_at: string;
  credits: number;
  plan: { expires_at: string | null; auto_renew: boolean; can_renew: boolean; price_usd: number } | null;
};
type Update = { id: string; title: string; created_at: string; is_hidden: boolean; is_promoted: boolean };

const STATUS_KEY = ["business-update-status"];
const ET = { timeZone: "America/New_York" } as const;
const fmt = (s: string) => new Date(s).toLocaleDateString("en-US", { ...ET, month: "short", day: "numeric" });
const fmtFull = (s: string) => `${new Date(s).toLocaleString("en-US", { ...ET, month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })} ET`;

const loadStatus = async () => {
  const { data, error } = await supabase.rpc("business_update_status");
  if (error) throw error;
  return data as unknown as Status | null;
};

/** One free update per 30-day cycle, then paid promoted posts. The database enforces the allowance. */
export function BusinessUpdateComposer({ merchantId, updates, onRemove }: { merchantId: string; updates: Update[]; onRemove: (id: string) => void }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (!photo) { setPreview(""); return; }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [buying, setBuying] = useState<"business_update_credit" | "business_update_unlimited" | null>(null);

  const status = useQuery({ queryKey: STATUS_KEY, queryFn: loadStatus });
  const { data: options = [] } = useQuery({
    queryKey: ["business-update-options"],
    queryFn: async () => {
      const { data, error } = await supabase.from("merchant_market_services").select("*").not("entitlement_key", "is", null).eq("is_active", true);
      if (error) throw error;
      return (data ?? []).map(s => ({
        id: s.id, name: s.name, description: s.description ?? "", benefits: Array.isArray(s.features) ? (s.features as string[]) : [],
        priceUSD: Number(s.price_usd), pricePawBucks: s.price_pawbucks,
        billingPeriod: s.billing_type as "one_time" | "monthly", entitlementKey: s.entitlement_key,
      }));
    },
  });
  const single = options.find(o => o.entitlementKey === "business_update_credit");
  const unlimited = options.find(o => o.entitlementKey === "business_update_unlimited");
  const s = status.data;
  const canPublish = !!s?.can_post && (!!s.plan || s.free_available || s.credits > 0);

  const post = async (promoted: boolean) => {
    const l = link.trim();
    if (title.trim().length < 3 || !body.trim()) return toast.error("Add a title (3+ characters) and a message");
    if (l && !/^https:\/\//.test(l)) return toast.error("Links must start with https://");
    if (!user || busy) return;
    setBusy(true);
    let path: string | null = null;
    try {
      if (photo) {
        const ext = photo.type === "image/jpeg" ? "jpg" : photo.type === "image/png" ? "png" : "webp";
        path = `${user.id}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from("community-media").upload(path, photo);
        if (error) throw error;
      }
      const { error } = await supabase.from("merchant_updates").insert({ merchant_id: merchantId, title: title.trim().slice(0, 80), body: body.trim().slice(0, 600), link_url: l || null, is_promoted: promoted, photo_path: path });
      if (error) throw error;
      setTitle(""); setBody(""); setLink(""); setPhoto(null);
      toast.success("Update posted to your profile and the community feed");
      for (const key of ["business-presence", "business-updates", "merchant-photos", "social"]) {
        void qc.invalidateQueries({ queryKey: [key] });
      }
    } catch (error) {
      if (path) await supabase.storage.from("community-media").remove([path]).catch(() => {});
      const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? "");
      toast.error(message.includes("PAYMENT_REQUIRED") ? "Your free update is used. Choose a paid option to post now."
        : message.includes("NOT_APPROVED") ? "You can post once your business is approved and active."
        : "Could not post update. Your photo and message are kept so you can try again.");
    } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: STATUS_KEY });
    }
  };

  // Card payments are confirmed a moment after checkout closes.
  const waitForPayment = async () => {
    const before = s;
    setBuying(null);
    setConfirming(true);
    try {
      for (let i = 0; i < 15; i++) {
        const next = await loadStatus().catch(() => null);
        if (next && (next.credits > (before?.credits ?? 0) || (next.plan && !before?.plan))) {
          qc.setQueryData(STATUS_KEY, next);
          toast.success("Payment confirmed. Your promoted update is ready to post.");
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
      toast.info("Your payment is still being confirmed. This page will update when it is ready.");
      void qc.invalidateQueries({ queryKey: STATUS_KEY });
    } finally {
      setConfirming(false);
    }
  };

  const setAutoRenew = async (enabled: boolean) => {
    setBusy(true);
    const { error } = await supabase.rpc("set_business_update_auto_renew", { p_enabled: enabled });
    setBusy(false);
    if (error) return toast.error("Could not change your plan");
    toast.success(enabled ? "Your plan will renew" : "Plan canceled. You keep unlimited updates until the period ends.");
    void qc.invalidateQueries({ queryKey: STATUS_KEY });
  };

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle className="text-lg flex items-center gap-2"><Megaphone className="h-5 w-5 text-primary" />Share an update</CardTitle>
        <CardDescription>One free update every 30 days. Paid updates stand out with a Promoted tag and an illuminated border on your profile and in the community feed.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {status.isError && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm"><span>Could not load your posting allowance.</span><Button size="sm" variant="outline" onClick={() => status.refetch()}>Try again</Button></div>}
        {s && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-muted/40 p-3 text-sm" role="status">
            <CalendarClock className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            <p className="min-w-0 flex-1 basis-52">
              {!s.can_post ? "You can post updates once your business is approved and active."
                : s.plan ? <><strong>Unlimited plan active.</strong> {!s.plan.expires_at ? "No end date." : s.plan.auto_renew ? `Renews ${fmt(s.plan.expires_at)} for $${s.plan.price_usd}.` : `Ends ${fmtFull(s.plan.expires_at)}.`}</>
                : <><strong>{s.free_available ? "Your free update is ready." : "Free update used."}</strong> {s.free_available ? `Use it by ${fmtFull(s.next_free_at)}.` : `Your next one is ready ${fmtFull(s.next_free_at)}.`}</>}
              {s.credits > 0 && ` ${s.credits} promoted ${s.credits === 1 ? "post" : "posts"} ready to use.`}
            </p>
            {s.plan?.auto_renew && <Button size="sm" variant="outline" disabled={busy} onClick={() => setAutoRenew(false)}>Cancel plan</Button>}
            {s.plan && !s.plan.auto_renew && s.plan.can_renew && <Button size="sm" variant="outline" disabled={busy} onClick={() => setAutoRenew(true)}>Resume plan</Button>}
          </div>
        )}
        <Input aria-label="Update title" placeholder="Title, e.g. Saturday openings this week" maxLength={80} value={title} onChange={e => setTitle(e.target.value)} />
        <Textarea aria-label="Update message" placeholder="What should pet parents know?" maxLength={600} value={body} onChange={e => setBody(e.target.value)} />
        <Input aria-label="Update link" placeholder="Optional link (https://…)" value={link} onChange={e => setLink(e.target.value)} />
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="business-update-photo">Photo (optional)</label>
          <Input id="business-update-photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return toast.error("Choose a JPEG, PNG or WebP photo");
            if (file.size > 10 * 1024 * 1024) return toast.error("Choose a photo under 10 MB");
            setPhoto(file);
          }} />
          <p className="text-xs text-muted-foreground">JPEG, PNG or WebP, up to 10 MB. Also shown in your profile’s Photos section and Community.</p>
          {preview && <div className="space-y-2"><img src={preview} alt="Update photo preview" className="max-h-64 rounded-lg object-contain" /><Button variant="outline" size="sm" disabled={busy} onClick={() => setPhoto(null)}>Remove photo</Button></div>}
        </div>
        {confirming && <p className="text-sm text-muted-foreground" role="status">Confirming your payment…</p>}
        {s?.can_post && (
          <div className="flex flex-wrap gap-2">
            {canPublish && (s.plan
              ? <Button onClick={() => post(true)} disabled={busy}>Post promoted update</Button>
              : <>
                {s.free_available && <Button onClick={() => post(false)} disabled={busy}>Post free update</Button>}
                {s.credits > 0 && <Button variant={s.free_available ? "outline" : "default"} onClick={() => post(true)} disabled={busy}>Post promoted update</Button>}
              </>)}
            {!s.plan && s.credits === 0 && single && <Button variant={canPublish ? "outline" : "default"} disabled={confirming} onClick={() => setBuying("business_update_credit")}>Promote 1 post · ${single.priceUSD}</Button>}
            {!s.plan && unlimited && <Button variant="outline" disabled={confirming} onClick={() => setBuying("business_update_unlimited")}>Go unlimited · ${unlimited.priceUSD}/month</Button>}
          </div>
        )}
        {updates.length > 0 && <div className="divide-y border-t mt-4">
          {updates.map(u => <div key={u.id} className="py-3 flex justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium text-sm break-words">{u.title}{u.is_hidden && <span className="text-destructive text-xs ml-2">Hidden by moderators</span>}</p>
              <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">{fmt(u.created_at)}{u.is_promoted && <PromotedBadge />}</p>
            </div>
            <Button variant="ghost" size="icon" aria-label="Remove update" onClick={() => onRemove(u.id)}><Trash2 className="h-4 w-4" /></Button>
          </div>)}
          <p className="pt-3 text-xs text-muted-foreground">Removing an update does not give back the free or paid post it used.</p>
        </div>}
      </CardContent>
      {user && <ServicePurchaseDialog open={!!buying} onOpenChange={open => !open && setBuying(null)} service={(buying === "business_update_unlimited" ? unlimited : buying ? single : null) ?? null} userId={user.id} onSuccess={waitForPayment} />}
    </Card>
  );
}
