import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "https://esm.sh/zod@3.23.8";
import { sendPosReceipts } from "../_shared/pos-receipts.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const Body = z.object({ saleId: z.string().uuid(), email: z.string().trim().email().max(255).optional() });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return json({ error: "Receipt service unavailable" }, 500);
    const admin = createClient(url, key);
    const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: user, error: authError } = await admin.auth.getUser(token);
    if (authError || !user.user) return json({ error: "Not signed in" }, 401);
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return json({ error: "Enter a valid sale and email address" }, 400);
    const { saleId, email } = parsed.data;
    const { data: sale } = await admin.from("merchant_pos_sales").select("merchant_id,status,payment_method,transaction_id,created_at").eq("id", saleId).maybeSingle();
    if (!sale) return json({ error: "Sale not found" }, 404);
    const { data: merchant } = await admin.from("merchants").select("user_id,approval_status,is_paused").eq("id", sale.merchant_id).maybeSingle();
    if (merchant?.user_id !== user.user.id) return json({ error: "Not allowed" }, 403);
    if (sale.status !== "completed") return json({ error: "Receipts can only be sent for completed sales" }, 409);

    // A typed address is only for a fresh walk-up sale with no linked customer, and the first
    // one used is fixed for that sale. Linked customers always get it at their own address.
    let customerEmail: string | undefined;
    if (email && !sale.transaction_id && sale.payment_method !== "pawbucks_card") {
      if (merchant.approval_status !== "approved" || merchant.is_paused) return json({ error: "Your business must be approved before it can email receipts" }, 403);
      const address = email.toLowerCase();
      const claimKey = `pos-receipt-recipient-${saleId}`;
      const { data: claimed } = await admin.from("email_send_claims").select("recipient").eq("idempotency_key", claimKey).maybeSingle();
      let recipient = claimed?.recipient as string | undefined;
      if (!recipient) {
        if (Date.now() - new Date(sale.created_at).getTime() > 24 * 60 * 60 * 1000) return json({ error: "Add the customer's email within 24 hours of the sale" }, 409);
        const { error: claimError } = await admin.from("email_send_claims").insert({ idempotency_key: claimKey, source: "send-pos-receipt", recipient: address });
        if (claimError && claimError.code !== "23505") throw claimError;
        const { data: saved } = await admin.from("email_send_claims").select("recipient").eq("idempotency_key", claimKey).maybeSingle();
        recipient = saved?.recipient as string | undefined;
      }
      if (recipient !== address) return json({ error: "This receipt was already sent to a different address" }, 409);
      customerEmail = address;
    }
    const result = await sendPosReceipts(admin, saleId, { email: customerEmail });
    return json(result, result.success ? 200 : 502);
  } catch (error) {
    console.error("[POS-RECEIPT]", error);
    return json({ error: "Receipt emails could not be sent" }, 500);
  }
});
