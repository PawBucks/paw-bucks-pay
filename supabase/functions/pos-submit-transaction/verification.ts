// Decides whether a register sale may earn rewards for a customer.
// A business only supplies an email or phone, which proves nothing about who
// was at the counter, so rewards require the customer's own recent check-in
// at that business (check-ins are created only by the verified QR flow).

export const CHECKIN_WINDOW_HOURS = 24;

export type PosRewardDecision = "reward" | "needs_checkin" | "no_customer";

export function posRewardDecision(input: {
  customerFound: boolean;
  lastCheckinAt: string | null | undefined;
  now?: Date;
}): PosRewardDecision {
  if (!input.customerFound) return "no_customer";
  if (!input.lastCheckinAt) return "needs_checkin";
  const checkedIn = new Date(input.lastCheckinAt).getTime();
  if (Number.isNaN(checkedIn)) return "needs_checkin";
  const now = (input.now ?? new Date()).getTime();
  const age = now - checkedIn;
  // A check-in dated in the future is not proof of a visit.
  if (age < 0 || age > CHECKIN_WINDOW_HOURS * 60 * 60 * 1000) return "needs_checkin";
  return "reward";
}
