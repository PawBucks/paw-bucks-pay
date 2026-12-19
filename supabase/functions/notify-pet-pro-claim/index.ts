import "../_shared/redact-console.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { checkInternalSecret } from "../_shared/internal-auth.ts";

const Body = z.object({ claim_id: z.string().uuid() }).strict();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const escapeHtml = (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const denied = await checkInternalSecret(req, corsHeaders);
  if (denied) return denied;
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Invalid claim ID" }, 400);
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: claim, error } = await admin.from("pet_pro_claims")
      .select("id,listing_id,contact_name,contact_email,evidence,status,created_at")
      .eq("id", parsed.data.claim_id).maybeSingle();
    if (error) throw new Error("Could not load claim");
    if (!claim) return json({ error: "Claim not found" }, 404);
    if (claim.status !== "pending") return json({ sent: false, reason: "already_reviewed" });
    const { data: listing, error: listingError } = await admin.from("public_pet_pros")
      .select("business_name,category").eq("id", claim.listing_id).single();
    if (listingError || !listing) throw new Error("Could not load listing");
    const apiKey = Deno.env.get("LOVABLE_API_KEY");
    const connectionKey = Deno.env.get("RESEND_API_KEY");
    if (!apiKey || !connectionKey) throw new Error("Email service is not configured");
    const submitted = new Date(claim.created_at).toLocaleString("en-US", { timeZone: "America/New_York", timeZoneName: "short" });
    const reviewUrl = "https://pawbucks.app/admin/dashboard?tab=public-pet-pros";
    const html = `<div style="font-family:Arial,sans-serif;background:#fff;color:#333;max-width:600px;margin:auto;padding:24px">
      <div style="text-align:center;background:#fff"><img src="https://yxpnkipcoxksmnsvpvwi.supabase.co/storage/v1/object/public/email-assets/pawbucks-logo-email.png" alt="PawBucks" width="120" height="120" /></div>
      <h1 style="font-size:24px">Pet Pro profile claim awaiting approval</h1>
      <h2 style="font-size:20px">${escapeHtml(listing.business_name)}</h2>
      <p>Category: ${escapeHtml(listing.category)}<br />Submitted: ${escapeHtml(submitted)}</p>
      <p><strong>Contact name:</strong> ${escapeHtml(claim.contact_name)}<br /><strong>Business contact email:</strong> ${escapeHtml(claim.contact_email)}</p>
      <p><strong>Ownership evidence</strong></p><p style="white-space:pre-wrap">${escapeHtml(claim.evidence)}</p>
      <p>This claim is pending. Review the evidence before approving ownership.</p>
      <p><a href="${reviewUrl}" style="display:inline-block;background:#30a6a2;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">Review in Admin Dashboard</a></p>
      <p style="color:#666;font-size:13px">The button opens Public Pet Pros, where pending claims are listed first. Claim reference: ${escapeHtml(claim.id)}</p>
    </div>`;
    const send = () => fetch("https://connector-gateway.lovable.dev/resend/emails", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, "X-Connection-Api-Key": connectionKey, "Idempotency-Key": `pet-pro-claim-${claim.id}` },
      body: JSON.stringify({ from: "PawBucks <noreply@pawbucks.app>", to: ["admin@pawbucks.app"], subject: `Pet Pro profile claim: ${listing.business_name.replace(/[\r\n]/g, " ")}`, html }),
    });
    let response = await send();
    if (response.status >= 500) { await response.text(); response = await send(); }
    if (!response.ok) {
      const details = await response.text();
      console.error("Claim email refused", response.status, details);
      return json({ error: "Admin claim email failed", status: response.status, details }, 502);
    }
    const result = await response.json();
    console.log("Admin claim email accepted", { claim_id: claim.id, email_id: result.id });
    return json({ sent: true, email_id: result.id });
  } catch (error) {
    console.error("Claim notification failed", error);
    return json({ error: "Admin claim email could not be sent" }, 500);
  }
});
