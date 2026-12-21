import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.2";
import { Resend } from "https://esm.sh/resend@2.0.0";
import { z } from "https://esm.sh/zod@3.22.4";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Re-sending is only for the person who created the account: they must give its password.
const resendSchema = z.object({
  action: z.literal("resend"),
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
});

interface Body {
  email: string;
  password: string;
  fullName: string;
  userType: string;
  phone?: string;
  referralCode?: string;
  redirectUrl?: string;
  /** Signup intent captured on the auth page ("vet" = veterinary practice). */
  signupIntent?: string;
}

function emailHtml(fullName: string, confirmUrl: string) {
  const safeName = fullName ? ` ${fullName.replace(/[<>"']/g, "")}` : "";
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f5f5f5;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;max-width:600px;box-shadow:0 4px 6px rgba(0,0,0,.1);">
        <tr><td style="background:#ffffff;padding:32px;text-align:center;border-radius:12px 12px 0 0;">
          <img src="https://yxpnkipcoxksmnsvpvwi.supabase.co/storage/v1/object/public/email-assets/pawbucks-logo-email.png" alt="PawBucks" width="120" height="120" style="display:block;margin:0 auto;">
        </td></tr>
        <tr><td style="padding:40px 32px;">
          <h2 style="color:#1a1a1a;margin:0 0 16px;font-size:24px;font-weight:600;">Welcome to PawBucks${safeName}!</h2>
          <p style="color:#4a4a4a;font-size:16px;line-height:1.6;margin:0 0 24px;">Confirm your email address to activate your account and start earning PawBucks at your favorite pet businesses.</p>
          <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:8px 0 24px;">
            <a href="${confirmUrl}" style="background:hsl(178,55%,42%);color:#fff;text-decoration:none;padding:16px 40px;border-radius:8px;font-weight:600;display:inline-block;font-size:16px;">Confirm Email</a>
          </td></tr></table>
          <p style="color:#6b7280;font-size:14px;line-height:1.6;margin:0 0 8px;">If the button above doesn't work, copy and paste this link into your browser:</p>
          <p style="color:hsl(178,55%,42%);font-size:12px;word-break:break-all;margin:0;">${confirmUrl}</p>
          <p style="color:#9ca3af;font-size:13px;line-height:1.6;margin:24px 0 0;">If you didn't create a PawBucks account, you can safely ignore this email.</p>
        </td></tr>
        <tr><td style="background:#f9fafb;padding:20px;text-align:center;border-radius:0 0 12px 12px;border-top:1px solid #e5e7eb;">
          <p style="color:#9ca3af;font-size:12px;margin:0;">© ${new Date().getFullYear()} PawBucks. All rights reserved.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const raw = await req.json();
    const isResend = raw?.action === "resend";
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    if (isResend) {
      const parsed = resendSchema.safeParse(raw);
      if (!parsed.success) return json({ success: false, error: "Enter your email and password." }, 400);

      // Only an account that exists, has this password and is still unconfirmed gets another email.
      const anon = createClient(
        Deno.env.get("SUPABASE_URL") ?? "",
        Deno.env.get("SUPABASE_ANON_KEY") ?? "",
        { auth: { autoRefreshToken: false, persistSession: false } },
      );
      const { data: signIn, error: signInErr } = await anon.auth.signInWithPassword(parsed.data);
      if (signIn?.session) {
        await anon.auth.signOut({ scope: "local" }); // never end the member's sessions on their other devices
        return json({ success: true, alreadyConfirmed: true });
      }
      if (signInErr?.code !== "email_not_confirmed") {
        return json({ success: false, error: "We couldn't send the link. Check your email and password." });
      }
    }

    const body = (isResend ? { ...raw, email: String(raw.email).trim(), fullName: "", userType: "pet_owner" } : raw) as Body;
    if (!body?.email || !body?.password || (!isResend && (!body?.fullName || !body?.userType))) {
      return new Response(JSON.stringify({ error: "Missing required fields" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const APP_BASE_URL = Deno.env.get("APP_BASE_URL") || "https://pawbucks.app";
    const redirectTo = (() => {
      try {
        if (!body.redirectUrl) return `${APP_BASE_URL}/`;
        const u = new URL(body.redirectUrl);
        const okHost = u.hostname === "pawbucks.app" || u.hostname === "www.pawbucks.app";
        return u.protocol === "https:" && okHost && u.port === "" && !u.username && !u.password ? u.toString() : `${APP_BASE_URL}/`;
      } catch {
        return `${APP_BASE_URL}/`;
      }
    })();

    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { autoRefreshToken: false, persistSession: false } },
    );

    // 1) Create the user WITHOUT sending Supabase's default confirmation email.
    //    A re-send is for an account that already exists, so it skips this step.
    const { data: created, error: createErr } = isResend ? { data: null, error: null } : await admin.auth.admin.createUser({
      email: body.email,
      password: body.password,
      email_confirm: false,
      user_metadata: {
        full_name: body.fullName,
        user_type: body.userType,
        phone: body.phone || null,
        signup_intent: body.signupIntent === "vet" ? "vet" : null,
      },
    });

    if (!isResend && (createErr || !created?.user)) {
      const msg = createErr?.message || "Failed to create account";
      // Return 200 so supabase.functions.invoke surfaces our `error` field
      // instead of a generic "non-2xx status code" message on the client.
      return new Response(JSON.stringify({ success: false, error: msg }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userId = created?.user?.id;

    // 2) Generate a signup confirmation link via the Admin API.
    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: "signup",
      email: body.email,
      password: body.password,
      options: { redirectTo },
    });

    if (linkErr || !linkData?.properties?.action_link) {
      console.error("generateLink error", linkErr);
      return new Response(JSON.stringify({ success: false, error: "Failed to generate confirmation link" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const confirmUrl = linkData.properties.action_link;

    if (isResend) {
      const savedName = String((linkData.user?.user_metadata as Record<string, unknown> | undefined)?.full_name ?? "");
      const { error: againErr } = await resend.emails.send({
        from: "PawBucks <noreply@pawbucks.app>",
        to: [body.email],
        subject: "Confirm your PawBucks account",
        html: emailHtml(savedName, confirmUrl),
      });
      if (againErr) {
        console.error("Resend error", againErr);
        return json({ success: false, error: "We couldn't send the link. Please try again in a few minutes." });
      }
      return json({ success: true });
    }

    // 3) Non-critical: profile upsert + referral.
    try {
      await admin.from("profiles").upsert({
        id: userId,
        user_type: body.userType,
        full_name: body.fullName,
        email: body.email,
        phone: body.phone || null,
      }, { onConflict: "id" });
    } catch (e) { console.warn("profile upsert", e); }

    // Referral capture — every account type can be referred (pet parents & Pet Pros).
    if (body.referralCode) {
      try {
        const { data: referrer } = await admin
          .from("profiles").select("id").eq("referral_code", body.referralCode).single();
        if (referrer && referrer.id !== userId) {
          await admin.from("referrals").insert({
            referrer_id: referrer.id,
            referee_id: userId,
            referral_code: body.referralCode,
            referee_user_type: body.signupIntent === "vet" ? "vet" : body.userType,
          });
        }
      } catch (e) { console.warn("referral", e); }
    }


    // 4) Send the branded confirmation email via Resend.
    const { error: sendErr } = await resend.emails.send({
      from: "PawBucks <noreply@pawbucks.app>",
      to: [body.email],
      subject: "Confirm your PawBucks account",
      html: emailHtml(body.fullName, confirmUrl),
    });

    if (sendErr) {
      console.error("Resend error", sendErr);
      // User exists; surface a soft error so client can prompt them to use "Resend".
      return new Response(JSON.stringify({ success: true, userId, emailSent: false }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true, userId, emailSent: true }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("send-signup-confirmation error", err);
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});