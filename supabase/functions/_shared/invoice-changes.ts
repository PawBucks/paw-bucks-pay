// Works out what actually changed on an invoice from a server-saved snapshot,
// so update emails never carry wording supplied by the caller.
export interface InvoiceSnapshot {
  title: string; client_name: string; issue_date: string; due_date: string;
  tax_rate: number; shipping_amount: number; discount_amount: number; total: number; notes: string;
  items: { description: string; quantity: number; unit_price: number }[];
}

// deno-lint-ignore no-explicit-any
export function invoiceSnapshot(invoice: any, items: any[]): InvoiceSnapshot {
  const text = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
  return {
    title: text(invoice.title), client_name: text(invoice.client_name),
    issue_date: text(invoice.issue_date, 10), due_date: text(invoice.due_date, 10),
    tax_rate: Number(invoice.tax_rate || 0), shipping_amount: Number(invoice.shipping_amount || 0),
    discount_amount: Number(invoice.discount_amount || 0), total: Number(invoice.total || 0),
    notes: text(invoice.notes, 2000),
    items: [...(items || [])]
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .map((i) => ({ description: text(i.description), quantity: Number(i.quantity || 0), unit_price: Number(i.unit_price || 0) })),
  };
}

const money = (v: number) => `$${v.toFixed(2)}`;
const differs = (a: number, b: number) => Math.abs(a - b) > 0.001;

export function describeInvoiceChanges(before: InvoiceSnapshot, after: InvoiceSnapshot): string[] {
  const out: string[] = [];
  const compareText = (label: string, a: string, b: string) => { if (a !== b) out.push(`${label}: ${a || "—"} → ${b || "—"}`); };
  const compareMoney = (label: string, a: number, b: number) => { if (differs(a, b)) out.push(`${label}: ${money(a)} → ${money(b)}`); };
  compareText("Title", before.title, after.title);
  compareText("Client name", before.client_name, after.client_name);
  compareText("Issue date", before.issue_date, after.issue_date);
  compareText("Due date", before.due_date, after.due_date);
  if (differs(before.tax_rate, after.tax_rate)) out.push(`Tax rate: ${before.tax_rate}% → ${after.tax_rate}%`);
  compareMoney("Shipping", before.shipping_amount, after.shipping_amount);
  compareMoney("Discount", before.discount_amount, after.discount_amount);
  compareMoney("Total", before.total, after.total);
  if (before.notes !== after.notes) out.push("Notes were updated");
  for (let i = 0; i < Math.max(before.items.length, after.items.length); i++) {
    const a = before.items[i], b = after.items[i];
    if (a && !b) out.push(`Removed item: ${a.description} (${a.quantity} × ${money(a.unit_price)})`);
    else if (!a && b) out.push(`Added item: ${b.description} (${b.quantity} × ${money(b.unit_price)})`);
    else if (a.description !== b.description || differs(a.quantity, b.quantity) || differs(a.unit_price, b.unit_price)) {
      out.push(`Item: ${a.description} (${a.quantity} × ${money(a.unit_price)}) → ${b.description} (${b.quantity} × ${money(b.unit_price)})`);
    }
  }
  return out;
}

/** Addresses this invoice was already emailed to, from server-written history. */
export function priorInvoiceRecipients(rows: { action: string; description: string | null; metadata: unknown }[]): Set<string> {
  const found = new Set<string>();
  for (const row of rows) {
    if (row.action !== "sent") continue;
    const saved = (row.metadata as { recipients?: unknown } | null)?.recipients;
    const list = Array.isArray(saved) ? saved.map(String) : (row.description ?? "").match(/[^\s,@<>]+@[^\s,@<>]+\.[^\s,@<>]+/g) ?? [];
    for (const email of list) found.add(email.trim().toLowerCase());
  }
  return found;
}
