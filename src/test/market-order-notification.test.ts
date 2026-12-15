import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

describe("Merchant Market admin order notification", () => {
  it("reaches the email sender without losing HTML escaping", async () => {
    const send = vi.fn().mockResolvedValue({ data: { id: "test-email" }, error: null });
    const log = vi.fn();
    const source = readFileSync("supabase/functions/purchase-market-service/index.ts", "utf8");
    // Execute the real notification path, without serving requests or charging payments.
    const notificationCode = source.slice(source.indexOf("const logStep"), source.indexOf('// "Attention"'));
    const compiled = ts.transpileModule(`${notificationCode}\nglobalThis.notify = sendAdminNotification;`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
    }).outputText;
    const context = {
      Resend: class { emails = { send }; },
      Deno: { env: { get: () => "test-only" } },
      console: { log },
      notify: undefined as undefined | ((merchant: unknown, purchase: unknown) => Promise<void>),
    };
    runInNewContext(compiled, context);
    await context.notify!({
      business_name: '<script>alert("test")</script>',
      business_type: "Pet care", owner_name: "Test & Owner", contact_person: null,
      email: "test@example.com", phone: null, address: null,
    }, {
      serviceName: "Test service", serviceId: "test-service", priceUSD: 10,
      pricePawBucks: 10000, billingPeriod: "one_time", paymentMethod: "PawBucks", amount: "$10.00",
    });
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0].to).toEqual(["admin@pawbucks.app"]);
    expect(send.mock.calls[0][0].html).not.toContain('<script>alert("test")</script>');
    expect(send.mock.calls[0][0].html).toContain("&lt;script&gt;");
    expect(log.mock.calls.some(([message]) => message.includes("Warning:"))).toBe(false);
  });
});