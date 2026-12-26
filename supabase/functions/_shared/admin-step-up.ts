import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

// Server-side second-step check for administrator actions. Uses the same
// database rule as the admin RLS policies (admin_session_verified): the
// caller's session must be aal2, or the account has no verified factor.
export async function adminSessionVerified(authHeader: string | null): Promise<boolean> {
  if (!authHeader) return false;
  const client = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } },
  );
  const { data, error } = await client.rpc("admin_session_verified");
  return !error && data === true;
}

export function stepUpRequiredResponse(corsHeaders: Record<string, string>): Response {
  return new Response(
    JSON.stringify({ error: "Complete two-step sign-in to continue", code: "step_up_required" }),
    { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}
