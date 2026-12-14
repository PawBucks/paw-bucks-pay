import "../_shared/redact-console.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { resolveWalletUserId } from "../_shared/wallet-owner.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import {
  getSpendableSources,
  planPawBucksDebit,
  applyPawBucksDebit,
} from "../_shared/pet-fund-debit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const PAWBUCKS_TO_USD = 0.001; // 1 PawBuck = $0.001
const PLATFORM_FEE_PERCENT = 0.03; // 3% platform fee

const logStep = (step: string, details?: Record<string, unknown>) => {
  console.log(`[PROCESS-INVOICE-PAWBUCKS-PAYMENT] ${step}`, details ? JSON.stringify(details) : "");
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    logStep("Function started");

    const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") || "", {
      apiVersion: "2025-08-27.basil",
    });

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } }
    );

    const { 
      invoiceId, 
      totalAmountCents, 
      pawbucksAmountCents, 
      pawbucksUsed: pawbucksUsedFromClient,
      tipAmountCents,
      userId: requestedUserId,
      accessToken,
      isGuestCheckout,
    } = await req.json();

    if (!invoiceId || totalAmountCents === undefined) {
      throw new Error("Invoice ID and total amount are required");
    }
    
    // Validate: Guest checkout cannot use PawBucks
    if (isGuestCheckout && pawbucksAmountCents > 0) {
      throw new Error("Guest checkout cannot use PawBucks. Please sign in to use PawBucks.");
    }

    logStep("Request validated", { invoiceId, totalAmountCents, pawbucksAmountCents });
    // Bind the paying user to the signed-in caller; never trust a body userId.
    let userId: string | null = null;
    if (requestedUserId) {
      const authHeader = req.headers.get("Authorization") ?? "";
      const token = authHeader.replace(/^Bearer\s+/i, "");
      const { data: authData } = token ? await supabase.auth.getUser(token) : { data: { user: null } };
      if (!authData?.user || authData.user.id !== requestedUserId) {
        return new Response(JSON.stringify({ error: "Please sign in again to use your PawBucks." }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 401,
        });
      }
      userId = authData.user.id;
    }
    // Shared-account members spend from the owner wallet; the member stays the payer.
    const walletUserId = (userId ? await resolveWalletUserId(supabase, userId) : null) as string;

    // Fetch the invoice with access token validation
    const { data: invoice, error: invoiceError } = await supabase
      .from("invoices")
      .select("*")
      .eq("id", invoiceId)
      .eq("access_token", accessToken)
      .single();

    if (invoiceError || !invoice) {
      throw new Error("Invoice not found or invalid access token");
    }

    // Fetch the merchant
    const { data: merchant, error: merchantError } = await supabase
      .from("merchants")
      .select("*")
      .eq("id", invoice.merchant_id)
      .single();

    if (merchantError || !merchant) {
      throw new Error("Merchant not found");
    }

    logStep("Invoice and merchant found", { merchantId: merchant.id, businessName: merchant.business_name });

    // Check if PawBucks are allowed
    const acceptsPawbucks = invoice.accept_pawbucks || merchant.accepts_pawbucks;
    if (!acceptsPawbucks && pawbucksAmountCents > 0) {
      throw new Error("This invoice does not accept PawBucks payments");
    }

    const appUrl = Deno.env.get("APP_URL") || "https://pawbucks.app";
    // totalAmountCents from the client = base + tip (in cents).
    // Stripe will charge the invoice line item PLUS a separate tip line item,
    // so the invoice line item must NOT include the tip (otherwise tip is double-charged).
    const tipCents = Number(tipAmountCents || 0);

    // Server-side amount validation: never trust the client-supplied total.
    if (!Number.isFinite(tipCents) || tipCents < 0) {
      throw new Error("Invalid tip amount");
    }
    if (invoice.status === "paid" || invoice.status === "void" || invoice.status === "cancelled") {
      throw new Error("This invoice is no longer payable");
    }
    const amountDueCents = Math.round(Number(invoice.amount_due ?? invoice.total ?? 0) * 100);
    const baseCents = Math.round(Number(totalAmountCents)) - Math.round(tipCents);
    if (!Number.isFinite(baseCents) || baseCents <= 0) {
      throw new Error("Invalid payment amount");
    }
    if (amountDueCents <= 0) {
      throw new Error("No balance due on this invoice");
    }
    if (baseCents > amountDueCents) {
      throw new Error("Payment amount exceeds the amount due on this invoice");
    }
    if (!invoice.allow_partial_payments && baseCents !== amountDueCents) {
      throw new Error("This invoice must be paid in full");
    }
    logStep("Amount validated against invoice", { baseCents, amountDueCents, tipCents });

    // 1 PawBuck = $0.001 = 0.1¢. Prefer the explicit PawBucks count from the
    // client so we never re-derive (and inflate) it from rounded cents.
    let pawbucksUsed = Number.isFinite(pawbucksUsedFromClient) && pawbucksUsedFromClient >= 0
      ? Math.floor(Number(pawbucksUsedFromClient))
      : Math.round(pawbucksAmountCents / PAWBUCKS_TO_USD / 100);
    let pawbucksCents = Number(pawbucksAmountCents || 0);

    // Safety net: clamp to the user's actual eligible balance BEFORE we build
    // any line items, so a small client/server rounding mismatch can never
    // silently fail the entire payment.
    if (pawbucksUsed > 0 && userId) {
      const sources = await getSpendableSources(supabase, walletUserId);
      const txnTotalUsd = totalAmountCents / 100;
      const petFundEligible =
        sources.petFundAvailable > 0 &&
        (!sources.petFundMinUsd || txnTotalUsd >= sources.petFundMinUsd)
          ? sources.petFundAvailable
          : 0;
      const totalEligible =
        sources.walletBalance + petFundEligible + sources.legacyCreditBalance;
      if (pawbucksUsed > totalEligible) {
        logStep("Clamping pawbucksUsed to eligible balance", {
          requested: pawbucksUsed,
          eligible: totalEligible,
        });
        pawbucksUsed = Math.max(0, totalEligible);
      }
      // Snap to a multiple of 10 PB so the cent value is exact.
      pawbucksUsed = Math.floor(pawbucksUsed / 10) * 10;
      pawbucksCents = pawbucksUsed / 10;
    } else if (!userId) {
      // Guest / unauth flow: no PawBucks allowed.
      pawbucksUsed = 0;
      pawbucksCents = 0;
    }

    const invoiceLineCents = Math.max(0, totalAmountCents - pawbucksCents - tipCents);
    const stripeAmountCents = invoiceLineCents; // backwards-compat alias
    // Keep downstream code referencing the canonical (clamped) cent value.
    const pawbucksAmountCentsFinal = pawbucksCents;

    // Validate Stripe Connect account if merchant has one
    const connectedAccountId = merchant.stripe_account_id;
    let isConnectValid = false;
    
    if (connectedAccountId && merchant.stripe_account_status === "active" && merchant.onboarding_complete) {
      try {
        const account = await stripe.accounts.retrieve(connectedAccountId);
        isConnectValid = account && (account.charges_enabled || account.payouts_enabled);
        logStep(`Stripe Connect account validation: ${connectedAccountId} - valid: ${isConnectValid}`);
      } catch (accountError: any) {
        console.error(`Stripe Connect account ${connectedAccountId} not found or invalid:`, accountError.message);
        isConnectValid = false;
        
        await supabase
          .from("merchants")
          .update({ 
            stripe_account_status: "needs_reconnect",
            updated_at: new Date().toISOString()
          })
          .eq("id", merchant.id);
      }
    }

    // If paying entirely with PawBucks (no tip — tips can't be paid with PawBucks)
    if (stripeAmountCents <= 0 && tipCents <= 0 && pawbucksCents > 0) {
      logStep("Processing full PawBucks payment");
      
      if (!userId) {
        throw new Error("User ID is required for PawBucks payments");
      }

      // Plan debit across wallet → Pet Fund → legacy welcome credit.
      // Throws if combined eligible balance is insufficient or Pet Fund min spend not met.
      const sources = await getSpendableSources(supabase, walletUserId);
      const invoiceTotalUsd = totalAmountCents / 100;
      const debitPlan = planPawBucksDebit(sources, pawbucksUsed, invoiceTotalUsd);
      await applyPawBucksDebit(supabase, walletUserId, debitPlan, {
        merchantId: merchant.id,
        transactionTotalCents: totalAmountCents,
      });
      logStep("PawBucks debit applied", debitPlan);

      // Log user PawBucks activity
      await supabase.from("pawbucks_activity").insert({
        user_id: walletUserId,
        type: "redeem",
        amount: pawbucksUsed,
        description: `Payment for Invoice #${invoice.invoice_number}`,
        merchant_id: merchant.id,
      });

      // Credit merchant's PawBucks wallet
      const { data: merchantWallet } = await supabase
        .from("merchant_pawbucks_wallet")
        .select("*")
        .eq("merchant_id", merchant.id)
        .single();

      if (merchantWallet) {
        const { error: creditError } = await supabase
          .from("merchant_pawbucks_wallet")
          .update({ 
            balance: merchantWallet.balance + pawbucksUsed,
            last_updated: new Date().toISOString()
          })
          .eq("merchant_id", merchant.id);
        if (creditError) {
          console.error("Merchant wallet credit error:", creditError);
          throw new Error(`Failed to credit merchant PawBucks: ${creditError.message}`);
        }
      } else {
        const { error: createError } = await supabase.from("merchant_pawbucks_wallet").insert({
          merchant_id: merchant.id,
          balance: pawbucksUsed,
        });
        if (createError) {
          console.error("Merchant wallet create error:", createError);
          throw new Error(`Failed to create merchant PawBucks wallet: ${createError.message}`);
        }
      }

      // Log merchant PawBucks activity
      await supabase.from("merchant_pawbucks_activity").insert({
        merchant_id: merchant.id,
        type: "earn",
        amount: pawbucksUsed,
        description: `Invoice #${invoice.invoice_number} payment received`,
        user_id: userId,
      });

      // Record payment
      const paymentAmountUSD = (pawbucksCents + (tipAmountCents || 0)) / 100;
      const { data: payment, error: paymentError } = await supabase
        .from("invoice_payments")
        .insert({
          invoice_id: invoiceId,
          amount: paymentAmountUSD,
          payment_method: "pawbucks",
          payment_date: new Date().toISOString(),
          status: "completed",
          notes: `Paid with ${pawbucksUsed} PawBucks${tipAmountCents > 0 ? ` (includes $${(tipAmountCents / 100).toFixed(2)} tip)` : ''}`,
        })
        .select()
        .single();

      if (paymentError) {
        console.error("Error recording payment:", paymentError);
      }

      // Update invoice status
      const newAmountPaid = (invoice.amount_paid || 0) + paymentAmountUSD;
      const newAmountDue = invoice.total - newAmountPaid;
      const newStatus = newAmountDue <= 0 ? "paid" : invoice.status;

      await supabase
        .from("invoices")
        .update({
          amount_paid: newAmountPaid,
          status: newStatus,
          paid_at: newStatus === "paid" ? new Date().toISOString() : invoice.paid_at,
          updated_at: new Date().toISOString(),
        })
        .eq("id", invoiceId);

      // Log activity
      await supabase.from("invoice_activity").insert({
        invoice_id: invoiceId,
        action: "payment_completed",
        description: `Payment of $${paymentAmountUSD.toFixed(2)} completed using ${pawbucksUsed} PawBucks`,
        metadata: {
          pawbucks_used: pawbucksUsed,
          payment_id: payment?.id,
        },
      });

      // Create transaction record - NO platform fee on PawBucks-only payments
      const { data: transaction, error: transactionError } = await supabase
        .from("transactions")
        .insert({
          user_id: userId,
          merchant_id: merchant.id,
          amount: paymentAmountUSD,
          stripe_amount: 0,
          pawbucks_used: pawbucksUsed,
          application_fee: 0, // No platform fee on PawBucks payments
          cashback_earned: 0,
          rewards_earned: 0,
          description: `Invoice #${invoice.invoice_number}${tipAmountCents > 0 ? ` (includes $${(tipAmountCents / 100).toFixed(2)} tip)` : ''}`,
          status: 'completed',
          stripe_payment_intent_id: `pawbucks_invoice_${invoiceId}`,
        })
        .select()
        .single();

      if (transactionError) {
        console.error("Error creating transaction:", transactionError);
      } else {
        logStep("Transaction recorded", { transactionId: transaction.id });
      }

      // Track Branded PawBucks redemption (FIFO across active campaigns at this merchant)
      if (pawbucksUsed > 0 && transaction?.id) {
        try {
          const { buildInvoiceLineItems } = await import("../_shared/branded-line-items.ts");
          const brandedLineItems = await buildInvoiceLineItems(supabase, invoiceId);
          const { error: brandedRedeemErr } = await supabase.rpc("redeem_branded_pawbucks_v2", {
            p_user_id: walletUserId,
            p_merchant_id: merchant.id,
            p_amount: pawbucksUsed,
            p_line_items: brandedLineItems,
            p_transaction_id: transaction.id,
            p_description: `Branded PawBucks redeemed on Invoice #${invoice.invoice_number}`,
          });
          if (brandedRedeemErr) console.error("Branded redemption tracking failed (non-fatal):", brandedRedeemErr.message);
        } catch (e) {
          console.error("Branded redemption tracking exception (non-fatal):", (e as Error).message);
        }
      }

      // Send receipt and notification emails
      try {
        const { data: profile } = await supabase
          .from("profiles")
          .select("full_name, email")
          .eq("id", userId)
          .single();

        await supabase.functions.invoke("send-receipt-email", {
          headers: { "x-internal-secret": Deno.env.get("INTERNAL_TRIGGER_SECRET") ?? "" },
          body: {
            userEmail: profile?.email || invoice.client_email,
            userName: profile?.full_name || invoice.client_name,
            merchantName: merchant.business_name,
            merchantAddress: merchant.address,
            transactionId: payment?.id || invoiceId,
            amount: paymentAmountUSD,
            pawbucksEarned: 0,
            pawbucksUsed: pawbucksUsed,
            description: `Invoice #${invoice.invoice_number}`,
          },
        });
      } catch (emailError) {
        console.error("Error sending receipt email:", emailError);
      }

      // In-app notifications (bell, history, push relay)
      try {
        const amt = `$${Number(paymentAmountUSD).toFixed(2)}`;
        const rows: any[] = [];
        if (merchant.user_id) {
          rows.push({
            user_id: merchant.user_id,
            title: "New Payment Received",
            message: `${invoice.client_name || "A customer"} paid ${amt} in PawBucks for Invoice #${invoice.invoice_number}.`,
            category: "transactional",
            link_url: transaction?.id ? `/merchant/transactions?transaction=${encodeURIComponent(transaction.id)}` : "/merchant/invoicing",
          });
        }
        if (userId && userId !== merchant.user_id) {
          rows.push({
            user_id: userId,
            title: "Payment confirmed",
            message: `Your ${amt} PawBucks payment for Invoice #${invoice.invoice_number} to ${merchant.business_name || "the business"} went through.`,
            category: "transactional",
            link_url: "/wallet",
          });
        }
        if (rows.length) {
          const { error: nErr } = await supabase.from("notifications").insert(rows);
          if (nErr) console.error("In-app notification insert failed:", nErr);
        }
      } catch (e) {
        console.error("In-app notification error:", e);
      }

      // Send merchant notification
      try {
        const { data: merchantProfile } = await supabase
          .from("profiles")
          .select("email, full_name")
          .eq("id", merchant.user_id)
          .single();

        if (merchantProfile?.email) {
          await supabase.functions.invoke("send-invoice-paid-notification", {
            headers: { "x-internal-secret": Deno.env.get("INTERNAL_TRIGGER_SECRET") ?? "" },
            body: {
              merchantEmail: merchantProfile.email,
              merchantName: merchantProfile.full_name || merchant.business_name || "Merchant",
              invoiceNumber: invoice.invoice_number,
              invoiceTitle: invoice.title || undefined,
              clientName: invoice.client_name,
              clientEmail: invoice.client_email,
              amountPaid: 0,
              tipAmount: tipAmountCents > 0 ? tipAmountCents / 100 : 0,
              pawbucksUsed: pawbucksUsed,
              paymentMethod: "pawbucks" as const,
              paymentDate: new Date().toISOString(),
              invoiceTotal: invoice.total,
              amountDue: invoice.total - paymentAmountUSD - (invoice.amount_paid || 0),
              invoiceId: invoiceId,
            },
          });
          logStep("Merchant notification sent", { email: merchantProfile.email });
        }
      } catch (notifError) {
        console.error("Error sending merchant notification:", notifError);
      }

      return new Response(
        JSON.stringify({ 
          success: true, 
          paymentMethod: "pawbucks",
          pawbucksUsed,
          amountPaid: paymentAmountUSD,
          pawbucksEarned: 0,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Mixed payment or Stripe-only: Need Stripe checkout
    // ============================================================
    // DIRECT CHARGE ARCHITECTURE
    // ============================================================
    // For merchants with valid Connect accounts, we create a PaymentIntent
    // directly on the connected account. This ensures:
    // - Stripe fees are paid by the merchant
    // - Platform only receives 3% application fee
    // - Zero negative balance risk for platform
    // ============================================================

    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];

    if (stripeAmountCents > 0) {
      lineItems.push({
        price_data: {
          currency: invoice.currency || "usd",
          product_data: {
            name: `Invoice #${invoice.invoice_number}`,
            description: pawbucksCents > 0 
              ? `Payment after ${pawbucksUsed} PawBucks credit applied` 
              : invoice.title || `Payment for invoice from ${merchant.business_name}`,
          },
          unit_amount: stripeAmountCents,
        },
        quantity: 1,
      });
    }

    if (tipAmountCents && tipAmountCents > 0) {
      lineItems.push({
        price_data: {
          currency: invoice.currency || "usd",
          product_data: {
            name: "Tip",
            description: "Optional gratuity",
          },
          unit_amount: tipAmountCents,
        },
        quantity: 1,
      });
    }

    let session: Stripe.Checkout.Session;
    const metadata = {
      invoice_id: invoiceId,
      merchant_id: merchant.id,
      type: "invoice_payment",
      tip_amount: String(tipAmountCents || 0),
      pawbucks_used: String(pawbucksUsed || 0),
      pawbucks_amount_cents: String(pawbucksCents || 0),
      user_id: userId || "",
      is_guest_checkout: String(isGuestCheckout || false),
      charge_type: "direct",
    };

    if (isConnectValid && connectedAccountId) {
      // ============================================================
      // DIRECT CHARGE via Checkout Session on Connected Account
      // ============================================================
      const totalStripeAmount = stripeAmountCents + (tipAmountCents || 0);
      // Success Fee: 3% applies ONLY to the non-tip Stripe portion.
      // Tips are always passed through 100% to the merchant.
      const applicationFee = Math.round(stripeAmountCents * PLATFORM_FEE_PERCENT);

      logStep(`Creating Direct Charge checkout for merchant ${merchant.id}`, { 
        connectedAccountId, 
        totalStripeAmount, 
        applicationFee 
      });
      
      // Create Checkout Session ON the connected account (Direct Charge)
      session = await stripe.checkout.sessions.create(
        {
          payment_method_types: ["card"],
          line_items: lineItems,
          mode: "payment",
          success_url: `${appUrl}/invoice/${invoiceId}/success?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${appUrl}/invoice/${invoiceId}/pay?token=${invoice.access_token}`,
          customer_email: invoice.client_email,
          metadata,
          payment_intent_data: {
            application_fee_amount: applicationFee, // 3% platform fee
            metadata: {
              invoice_id: invoiceId,
              merchant_id: merchant.id,
              pawbucks_used: String(pawbucksUsed || 0),
              pawbucks_amount_cents: String(pawbucksCents || 0),
              user_id: userId || "",
              charge_type: "direct",
              type: "invoice_payment",
              tip_amount: String(tipAmountCents || 0),
            },
          },
          billing_address_collection: "auto",
        },
        {
          stripeAccount: connectedAccountId, // DIRECT CHARGE: Session on connected account
        }
      );

      logStep("Direct Charge checkout session created", { sessionId: session.id });
    } else {
      // Standard checkout without Connect (platform-only)
      logStep(`Creating platform checkout for merchant ${merchant.id} (no valid Connect account)`);
      
      const brandedLineItems = lineItems.map(item => ({
        ...item,
        price_data: {
          ...item.price_data,
          product_data: {
            ...item.price_data?.product_data,
            name: item.price_data?.product_data?.name === "Tip" 
              ? `Tip for ${merchant.business_name}`
              : `${item.price_data?.product_data?.name} - ${merchant.business_name}`,
            description: item.price_data?.product_data?.description || `Payment to ${merchant.business_name}`,
          },
        },
      }));

      session = await stripe.checkout.sessions.create({
        payment_method_types: ["card"],
        line_items: brandedLineItems as Stripe.Checkout.SessionCreateParams.LineItem[],
        mode: "payment",
        success_url: `${appUrl}/invoice/${invoiceId}/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${appUrl}/invoice/${invoiceId}/pay?token=${invoice.access_token}`,
        customer_email: invoice.client_email,
        metadata,
        billing_address_collection: "auto",
      });

      logStep("Platform checkout session created", { sessionId: session.id });
    }

    // NOTE: For split invoice payments (PawBucks + card), we DO NOT debit PawBucks here.
    // The Stripe Checkout Session has just been created — the user has not yet paid.
    // If they abandon checkout or the card fails, debiting now would lose their PawBucks.
    //
    // The actual PawBucks debit + merchant credit happens in `stripe-webhook` once
    // `checkout.session.completed` fires for `metadata.type === 'invoice_payment'`,
    // guaranteeing Stripe has confirmed the payment first.
    //
    // We pre-validate balance up front so we can fail fast before sending the user to
    // Stripe if they don't have enough PawBucks.
    if (pawbucksCents > 0 && userId) {
      // Include wallet + Pet Fund + legacy welcome credit, and enforce Pet Fund minimum spend.
      const sources = await getSpendableSources(supabase, walletUserId);
      const txnTotalUsd = totalAmountCents / 100;
      try {
        planPawBucksDebit(sources, pawbucksUsed, txnTotalUsd);
        logStep("PawBucks split invoice queued (debit deferred until Stripe success)", { pawbucksUsed });
      } catch (e) {
        // Hard-fail so the user isn't sent to a Stripe session that the webhook will reject.
        throw new Error((e as Error).message);
      }
    }

    return new Response(
      JSON.stringify({ 
        success: true, 
        checkoutUrl: session.url,
        sessionId: session.id,
        connectedAccountId: isConnectValid ? connectedAccountId : null, // Frontend may need this
        pawbucksUsed: pawbucksUsed || 0,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logStep("ERROR", { message: errorMessage });
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
    );
  }
});
