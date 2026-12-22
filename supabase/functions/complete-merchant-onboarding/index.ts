import "../_shared/redact-console.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { completeMerchantOnboarding } from "./complete.ts";

const bodySchema = z.object({}).strict();
const respond = (body: unknown, status: number) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  const token = req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return respond({ error: "Sign in to finish your business account." }, 401);
  try {
    const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error } = await client.auth.getUser(token);
    if (error || !user) return respond({ error: "Sign in to finish your business account." }, 401);
    if (!bodySchema.safeParse(await req.json().catch(() => null)).success) {
      return respond({ error: "No account or role parameters are accepted." }, 400);
    }
    const result = await completeMerchantOnboarding(client, user.id);
    return respond(result, result.status);
  } catch {
    return respond({ error: "Your business profile is saved, but account setup could not finish. Please try again." }, 500);
  }
});