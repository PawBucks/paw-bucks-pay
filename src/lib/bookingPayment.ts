// Decides which card-on-file notice the booking screen shows for a service.
// "unavailable" is only returned once the lookup has finished and confirmed the
// business cannot take cards — never while loading or after a failed lookup.
export type DepositNotice = "none" | "checking" | "retry" | "card" | "unavailable";

export interface MerchantPaymentReadiness {
  stripe_account_status: string | null;
  is_paused?: boolean | null;
}

export function merchantAcceptsCards(info: MerchantPaymentReadiness | null | undefined): boolean {
  return !!info && info.stripe_account_status === "active" && !info.is_paused;
}

export function depositNotice(opts: {
  requireDeposit: boolean;
  isLoading: boolean;
  isError: boolean;
  info: MerchantPaymentReadiness | null | undefined;
}): DepositNotice {
  if (!opts.requireDeposit) return "none";
  if (opts.isLoading) return "checking";
  if (opts.isError) return "retry";
  return merchantAcceptsCards(opts.info) ? "card" : "unavailable";
}
