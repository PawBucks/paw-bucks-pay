import "../_shared/redact-console.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { checkInternalSecret } from "../_shared/internal-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-internal-secret",
};
const DAY = 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 3;

// Daily renewal of unlimited Business Updates plans: charges the saved card in the
// last day of the period, then retries once a day before giving up.
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const denied = await checkInternalSecret(req, corsHeaders);
  if (denied) return denied;

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const admin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
  const now = Date.now();
  const { data: due, error } = await admin
    .from("merchant_service_purchases")
    .select("id, merchant_id, service_id, amount_paid_usd, stripe_customer_id, stripe_payment_method_id, renewal_attempts, merchant_market_services!inner(name, is_active, entitlement_key), merchants!inner(user_id, approval_status, is_paused)")
    .eq("auto_renew", true)
    .eq("merchant_market_services.entitlement_key", "business_update_unlimited")
    .in("status", ["active", "expired"])
    .lte("expires_at", new Date(now + DAY + 60 * 60 * 1000).toISOString())
    .gte("expires_at", new Date(now - (MAX_ATTEMPTS + 1) * DAY).toISOString())
    .order("expires_at")
    .order("id")
    .limit(500);
  if (error) {
    console.error("[RENEW-BUSINESS-UPDATES] could not load plans", error.message);
    return json({ error: "load_failed" }, 500);
  }

  const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") || "", { apiVersion: "2024-12-18.acacia" as Stripe.LatestApiVersion });
  let renewed = 0, failed = 0, skipped = 0;

  // deno-lint-ignore no-explicit-any
  for (const plan of (due ?? []) as any[]) {
    const service = plan.merchant_market_services;
    const merchant = plan.merchants;
    const amountUsd = Number(plan.amount_paid_usd);
    if (!service.is_active || merchant.approval_status !== "approved" || merchant.is_paused || amountUsd < 0.5) { skipped++; continue; }

    let intent: Stripe.PaymentIntent;
    try {
      intent = await stripe.paymentIntents.create({
        amount: Math.round(amountUsd * 100),
        currency: "usd",
        customer: plan.stripe_customer_id,
        payment_method: plan.stripe_payment_method_id,
        payment_method_types: ["card"],
        off_session: true,
        confirm: true,
        description: `${service.name} renewal`,
        metadata: { purchase_type: "business_update", merchant_id: plan.merchant_id, service_id: plan.service_id, service_name: `${service.name} (renewal)`, renewal_of: plan.id },
      }, { idempotencyKey: `business-update-renewal-${plan.id}-${plan.renewal_attempts}` });
      if (intent.status !== "succeeded") throw Object.assign(new Error(`Payment ${intent.status}`), { type: "StripeCardError" });
    } catch (e) {
      const err = e as { type?: string; message?: string };
      console.error("[RENEW-BUSINESS-UPDATES] charge failed", { plan: plan.id, type: err.type });
      failed++;
      // Only a declined card counts as an attempt; an outage reuses the same key tomorrow.
      if (err.type !== "StripeCardError") continue;
      const attempts = plan.renewal_attempts + 1;
      const last = attempts >= MAX_ATTEMPTS;
      await admin.from("merchant_service_purchases").update({ renewal_attempts: attempts, auto_renew: !last }).eq("id", plan.id);
      await admin.from("notifications").insert({
        user_id: merchant.user_id,
        title: "Business Updates plan payment failed",
        message: last
          ? "We could not renew your unlimited Business Updates plan, so it will not renew. You can start it again anytime."
          : "We could not charge your card for your unlimited Business Updates plan. We will try again tomorrow.",
        category: "transactional",
        link_url: "/merchant/market",
      });
      continue;
    }

    // Payment confirmation records the same payment too; whichever runs second is a no-op.
    const { error: recordError } = await admin.rpc("record_business_update_payment", {
      p_merchant_id: plan.merchant_id,
      p_service_id: plan.service_id,
      p_amount_usd: amountUsd,
      p_payment_intent_id: intent.id,
      p_customer_id: plan.stripe_customer_id,
      p_payment_method_id: plan.stripe_payment_method_id,
    });
    if (recordError) {
      console.error("[RENEW-BUSINESS-UPDATES] charged but not recorded; payment confirmation will record it", { plan: plan.id, error: recordError.message });
      failed++;
      continue;
    }
    renewed++;
    await admin.from("notifications").insert({
      user_id: merchant.user_id,
      title: "Business Updates plan renewed",
      message: `Your unlimited Business Updates plan renewed for $${amountUsd.toFixed(2)}.`,
      category: "transactional",
      link_url: "/merchant/market",
    });
  }

  return json({ success: true, renewed, failed, skipped });
});
