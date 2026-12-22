// The caller ID comes exclusively from the verified sign-in token.
export async function completeMerchantOnboarding(client: any, userId: string) {
  const { data: merchant, error: merchantError } = await client
    .from("merchants").select("id").eq("user_id", userId).maybeSingle();
  if (merchantError) throw new Error("Unable to check your business profile.");
  if (!merchant) return { status: 403, error: "Create your business profile first." };

  const { data: vet, error: vetError } = await client
    .from("partner_vets").select("id").eq("user_id", userId).maybeSingle();
  if (vetError) throw new Error("Unable to check your account.");
  if (vet) return { status: 409, error: "Veterinary practices must use veterinary onboarding." };

  const { data: profile, error: profileError } = await client
    .from("profiles").select("user_type").eq("id", userId).single();
  if (profileError || !profile) throw new Error("Unable to check your account.");
  // Never overwrite an administrator or brand persona, or assign system roles.
  if (profile.user_type === "pet_owner") {
    const { error } = await client.from("profiles").update({ user_type: "merchant" })
      .eq("id", userId).eq("user_type", "pet_owner");
    if (error) throw new Error("Unable to finish your business account. Please try again.");
  }
  return { status: 200, success: true };
}