import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { checkInternalSecret } from "../_shared/internal-auth.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.76.1";
import { dueReminder, tzLabel, wallClockToInstant } from "../_shared/tz.ts";
import { Resend } from "https://esm.sh/resend@2.0.0";

const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));
const LOGO_URL = "https://yxpnkipcoxksmnsvpvwi.supabase.co/storage/v1/object/public/email-assets/pawbucks-logo-email.png";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const formatTime12 = (time24: string): string => {
  const [h, m] = time24.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
};

const formatDateReadable = (dateStr: string): string => {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
};

const wrapTemplate = (content: string): string => `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;background-color:#f5f5f5;">
<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5f5f5;padding:40px 20px;">
<tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#fff;border-radius:12px;box-shadow:0 4px 6px rgba(0,0,0,0.1);max-width:600px;">
  <tr><td style="padding:32px;text-align:center;border-radius:12px 12px 0 0;">
    <img src="${LOGO_URL}" alt="PawBucks" width="120" height="120" style="display:block;margin:0 auto;width:120px;height:120px;">
  </td></tr>
  <tr><td style="padding:0 32px 32px;">${content}</td></tr>
  <tr><td style="background-color:#f9fafb;padding:24px 32px;text-align:center;border-radius:0 0 12px 12px;border-top:1px solid #e5e7eb;">
    <p style="color:#9ca3af;font-size:12px;margin:0;">© ${new Date().getFullYear()} PawBucks. All rights reserved.</p>
  </td></tr>
</table>
</td></tr></table></body></html>`;

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const denied = await checkInternalSecret(req, corsHeaders);
  if (denied) return denied;

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const now = new Date();
    // Wide date range for every time zone; each booking is then checked at its business's local time.
    const dayFrom = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
    const startOf = (b: any) => wallClockToInstant(b.booking_date, b.start_time, b.merchants?.timezone);
    const isDue = (b: any, kind: "24h" | "1h") => dueReminder(startOf(b), now, b.merchants?.timezone) === kind;

    let sent24h = 0;
    let sent1h = 0;

    // === 24-HOUR REMINDERS ===
    const { data: bookings24h, error: err24 } = await supabase
      .from("service_bookings")
      .select(`
        id, booking_date, start_time, end_time, customer_email, customer_name, notes, total_price, user_id,
        merchant_services(name),
        merchants(business_name, timezone)
      `)
      .gte("booking_date", dayFrom(-1))
      .lte("booking_date", dayFrom(2))
      .in("status", ["confirmed", "pending"])
      .eq("reminder_24h_sent", false)
      .not("customer_email", "is", null);

    if (err24) console.error("Error fetching 24h bookings:", err24);

    for (const booking of (bookings24h || []).filter((b) => isDue(b, "24h"))) {
      if (!booking.customer_email) continue;

      const serviceName = (booking as any).merchant_services?.name || "Service";
      const merchantName = (booking as any).merchants?.business_name || "Your Provider";
      const timeFormatted = `${formatTime12(booking.start_time)} ${tzLabel(startOf(booking), (booking as any).merchants?.timezone)}`;
      const dateFormatted = formatDateReadable(booking.booking_date);

      // Send in-app notification
      if (booking.user_id) {
        await supabase.from("notifications").insert({
          user_id: booking.user_id,
          title: `⏰ Appointment Tomorrow: ${serviceName}`,
          message: `Your ${serviceName} appointment at ${merchantName} is tomorrow at ${timeFormatted}.`,
          category: "transactional",
          link_url: "/my-bookings",
        });
      }

      // Send email
      const html = `
        <div style="text-align:center;margin-bottom:24px;">
          <div style="display:inline-block;background:#fef3c7;border-radius:50%;padding:16px;margin-bottom:12px;">
            <span style="font-size:32px;">⏰</span>
          </div>
          <h1 style="margin:0;font-size:24px;color:#92400e;">Appointment Tomorrow!</h1>
        </div>
        <p style="color:#374151;line-height:1.6;">Hi ${esc(booking.customer_name || "there")},</p>
        <p style="color:#374151;line-height:1.6;">Just a friendly reminder — your appointment is <strong>tomorrow</strong>.</p>
        <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:20px;margin:24px 0;">
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr><td style="padding:6px 0;color:#6b7280;font-size:14px;">Service</td><td style="padding:6px 0;font-weight:600;color:#111827;text-align:right;">${esc(serviceName)}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;font-size:14px;">Business</td><td style="padding:6px 0;font-weight:600;color:#111827;text-align:right;">${esc(merchantName)}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;font-size:14px;">Date</td><td style="padding:6px 0;font-weight:600;color:#111827;text-align:right;">${dateFormatted}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;font-size:14px;">Time</td><td style="padding:6px 0;font-weight:600;color:#111827;text-align:right;">${timeFormatted}</td></tr>
          </table>
        </div>
        <p style="color:#6b7280;font-size:14px;">Need to cancel or reschedule? Visit <strong>My Bookings</strong> in your PawBucks dashboard.</p>`;

      try {
        const { error: emailErr } = await resend.emails.send({
          from: "PawBucks <noreply@pawbucks.app>",
          to: [booking.customer_email],
          subject: `Reminder: ${serviceName} Tomorrow at ${timeFormatted}`,
          html: wrapTemplate(html),
        });
        if (!emailErr) {
          sent24h++;
          // Mark as sent to prevent duplicates
          await supabase.from("service_bookings").update({ reminder_24h_sent: true }).eq("id", booking.id);
        } else {
          console.error(`24h reminder failed for ${booking.id}:`, emailErr);
        }
      } catch (e) {
        console.error(`24h reminder error for ${booking.id}:`, e);
      }
    }

    // === 1-HOUR REMINDERS ===
    const { data: bookings1h, error: err1h } = await supabase
      .from("service_bookings")
      .select(`
        id, booking_date, start_time, end_time, customer_email, customer_name, user_id,
        merchant_services(name),
        merchants(business_name, timezone)
      `)
      .gte("booking_date", dayFrom(-1))
      .lte("booking_date", dayFrom(2))
      .in("status", ["confirmed", "pending"])
      .eq("reminder_1h_sent", false)
      .not("customer_email", "is", null);

    if (err1h) console.error("Error fetching 1h bookings:", err1h);

    for (const booking of (bookings1h || []).filter((b) => isDue(b, "1h"))) {
      if (!booking.customer_email) continue;

      const serviceName = (booking as any).merchant_services?.name || "Service";
      const merchantName = (booking as any).merchants?.business_name || "Your Provider";
      const timeFormatted = `${formatTime12(booking.start_time)} ${tzLabel(startOf(booking), (booking as any).merchants?.timezone)}`;

      // Send in-app notification
      if (booking.user_id) {
        await supabase.from("notifications").insert({
          user_id: booking.user_id,
          title: `🔔 Starting Soon: ${serviceName}`,
          message: `Your ${serviceName} appointment at ${merchantName} starts in about 1 hour at ${timeFormatted}.`,
          category: "transactional",
          link_url: "/my-bookings",
        });
      }

      // Send email
      const html = `
        <div style="text-align:center;margin-bottom:24px;">
          <div style="display:inline-block;background:#dbeafe;border-radius:50%;padding:16px;margin-bottom:12px;">
            <span style="font-size:32px;">🔔</span>
          </div>
          <h1 style="margin:0;font-size:24px;color:#1e40af;">Your Appointment is in 1 Hour</h1>
        </div>
        <p style="color:#374151;line-height:1.6;">Hi ${esc(booking.customer_name || "there")},</p>
        <p style="color:#374151;line-height:1.6;">Your appointment starts <strong>in about 1 hour</strong>. Time to get ready!</p>
        <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:20px;margin:24px 0;">
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr><td style="padding:6px 0;color:#6b7280;font-size:14px;">Service</td><td style="padding:6px 0;font-weight:600;color:#111827;text-align:right;">${esc(serviceName)}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;font-size:14px;">Business</td><td style="padding:6px 0;font-weight:600;color:#111827;text-align:right;">${esc(merchantName)}</td></tr>
            <tr><td style="padding:6px 0;color:#6b7280;font-size:14px;">Time</td><td style="padding:6px 0;font-weight:600;color:#111827;text-align:right;">${timeFormatted}</td></tr>
          </table>
        </div>
        <p style="color:#6b7280;font-size:14px;">We look forward to seeing you! 🐾</p>`;

      try {
        const { error: emailErr } = await resend.emails.send({
          from: "PawBucks <noreply@pawbucks.app>",
          to: [booking.customer_email],
          subject: `Starting Soon: ${serviceName} in 1 Hour`,
          html: wrapTemplate(html),
        });
        if (!emailErr) {
          sent1h++;
          await supabase.from("service_bookings").update({ reminder_1h_sent: true }).eq("id", booking.id);
        } else {
          console.error(`1h reminder failed for ${booking.id}:`, emailErr);
        }
      } catch (e) {
        console.error(`1h reminder error for ${booking.id}:`, e);
      }
    }

    console.log(`Booking reminders processed: ${sent24h} 24h, ${sent1h} 1h`);

    return new Response(JSON.stringify({
      success: true,
      sent_24h: sent24h,
      sent_1h: sent1h,
      checked_24h: bookings24h?.length || 0,
      checked_1h: bookings1h?.length || 0,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("Error in process-booking-reminders:", message);
    return new Response(JSON.stringify({ error: message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
