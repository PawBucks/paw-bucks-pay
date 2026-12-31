import { describe, expect, it } from "vitest";
import { describeInvoiceChanges, invoiceSnapshot, priorInvoiceRecipients } from "../../supabase/functions/_shared/invoice-changes";

describe("invoice update emails", () => {
  const before = invoiceSnapshot({ title: "Walks", client_name: "Ana", due_date: "2026-12-01", total: "50.00" }, [{ description: "Walk", quantity: 2, unit_price: "25" }]);
  it("lists only differences between the saved and current invoice", () => {
    const after = invoiceSnapshot({ title: "Walks", client_name: "Ana", due_date: "2026-12-08", total: 75 }, [{ description: "Walk", quantity: 3, unit_price: 25 }]);
    expect(describeInvoiceChanges(before, after)).toEqual([
      "Due date: 2026-12-01 → 2026-12-08",
      "Total: $50.00 → $75.00",
      "Item: Walk (2 × $25.00) → Walk (3 × $25.00)",
    ]);
  });
  it("reports nothing when the invoice did not change", () => {
    expect(describeInvoiceChanges(before, before)).toEqual([]);
  });
  it("trusts only addresses the invoice was already sent to", () => {
    const prior = priorInvoiceRecipients([
      { action: "sent", description: "Invoice sent to Ana@example.com, cc@example.com", metadata: null },
      { action: "sent", description: null, metadata: { recipients: ["new@example.com"] } },
      { action: "modified", description: "Changes: stranger@example.com", metadata: null },
    ]);
    expect([...prior].sort()).toEqual(["ana@example.com", "cc@example.com", "new@example.com"]);
  });
});
