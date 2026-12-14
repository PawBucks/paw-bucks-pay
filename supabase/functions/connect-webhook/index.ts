import "../_shared/redact-console.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { resolveWalletUserId } from "../_shared/wallet-owner.ts";
import { insertTransactionItems } from "../_shared/transaction-items.ts";
import { sendPosReceipts } from "../_shared/pos-receipts.ts";
import { posCheckoutTotals } from "../_shared/pos-checkout-totals.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import {
  getSpendableSources,
  planPawBucksDebit,
  applyPawBucksDebit,
} from "../_shared/pet-fund-debit.ts";
import { resolveUserEarnTier } from "../_shared/resolve-tier.ts";
import {
  commitTaxCalculation,
  linkTaxCalculation,
  reverseTaxForRefund,
} from "../_shared/tax.ts";
import { applyReferralCreditToCollectedFee } from "../_shared/referral-credit.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, stripe-signature',
};

const logStep = (step: string, details?: Record<string, unknown>) => {
  console.log(`[CONNECT-WEBHOOK] ${step}`, details ? JSON.stringify(details) : "");
};

// Helper function to send receipt email (for non-invoice payments)
async function sendReceiptEmail(params: {
  email: string;
  customerName?: string;
  transactionDate: string;
  receiptId: string;
  merchantName: string;
  items: { name: string; price: number }[];
  subtotal: number;
  pawbucksApplied: number;
  cardAmount: number;
  totalPaid: number;
  pawbucksEarned?: number;
  tierInfo?: { tierName: string; multiplier: number };
}): Promise<void> {
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    
    if (!supabaseUrl || !supabaseAnonKey) {
      logStep("Skipping receipt email: config not available");
      return;
    }

    const response = await fetch(`${supabaseUrl}/functions/v1/send-receipt-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${supabaseAnonKey}`,
        'x-internal-secret': Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '',
      },
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Failed to send receipt email:", errorText);
    } else {
      logStep(`Receipt email sent to ${params.email}`);
    }
  } catch (error) {
    console.error("Error sending receipt email:", error);
  }
}

// Helper function to send invoice-specific receipt email (includes line items, payment history)
async function sendInvoiceReceiptEmail(invoiceId: string): Promise<void> {
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    
    if (!supabaseUrl || !supabaseAnonKey) {
      logStep("Skipping invoice receipt email: config not available");
      return;
    }

    const response = await fetch(`${supabaseUrl}/functions/v1/send-invoice-receipt`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${supabaseAnonKey}`,
        'x-internal-secret': Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '',
      },
      body: JSON.stringify({ invoiceId, isResend: false }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Failed to send invoice receipt email:", errorText);
    } else {
      logStep(`Invoice receipt email sent for invoice ${invoiceId}`);
    }
  } catch (error) {
    console.error("Error sending invoice receipt email:", error);
  }
}

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    logStep("Webhook received", { method: req.method });

    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    // Use the dedicated Connect webhook secret for connected account events
    const webhookSecret = Deno.env.get("STRIPE_CONNECT_WEBHOOK_SECRET") || Deno.env.get("STRIPE_WEBHOOK_SECRET");
    
    if (!stripeKey) throw new Error("STRIPE_SECRET_KEY is not set");
    if (!webhookSecret) throw new Error("No webhook secret configured");
    
    logStep("Using webhook secret", { hasConnectSecret: !!Deno.env.get("STRIPE_CONNECT_WEBHOOK_SECRET") });

    const stripe = new Stripe(stripeKey, { apiVersion: "2024-12-18.acacia" });

    const signature = req.headers.get("stripe-signature");
    if (!signature) {
      throw new Error("No Stripe signature found");
    }

    const body = await req.text();
    
    let event: Stripe.Event;
    try {
      event = await stripe.webhooks.constructEventAsync(body, signature, webhookSecret);
    } catch (err) {
      // Try alternate secret
      const altSecret = Deno.env.get("STRIPE_PLATFORM_WEBHOOK_SECRET") || Deno.env.get("STRIPE_WEBHOOK_SECRET");
      if (altSecret && altSecret !== webhookSecret) {
        try {
          event = await stripe.webhooks.constructEventAsync(body, signature, altSecret);
          logStep("Verified with alternate webhook secret");
        } catch {
          logStep("Webhook signature verification failed with both secrets", { error: String(err) });
          return new Response(JSON.stringify({ error: "Invalid signature" }), { status: 400 });
        }
      } else {
        logStep("Webhook signature verification failed", { error: String(err) });
        return new Response(JSON.stringify({ error: "Invalid signature" }), { status: 400 });
      }
    }

    logStep("Event verified", { type: event.type, id: event.id });

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // IDEMPOTENCY CHECK: Skip if already processed
    const { data: existingLog } = await supabaseAdmin
      .from('webhook_logs')
      .select('id')
      .eq('event_id', event.id)
      .maybeSingle();

    if (existingLog) {
      logStep('Duplicate event, skipping', { eventId: event.id });
      return new Response(JSON.stringify({ received: true, duplicate: true }), { status: 200 });
    }

    // Log the event
    await supabaseAdmin.from('webhook_logs').insert({
      event_id: event.id,
      event_type: event.type,
      payload: event as any,
      processed: false,
    });

    // Connected account context (for Direct Charges)
    const connectedAccountId = event.account;
    if (connectedAccountId) {
      logStep("Event from connected account", { accountId: connectedAccountId });
    }

    switch (event.type) {
      case "payment_intent.succeeded": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        const metadata = paymentIntent.metadata || {};
        // Guest POS payments have no reward wallet. Complete from verified Stripe data even if the customer never returns.
        if (metadata.source === 'pos_guest_checkout' && metadata.pos_sale_id && connectedAccountId) {
          const { data: sale } = await supabaseAdmin.from('merchant_pos_sales')
            .select('id,merchant_id,total,tip,tax,status').eq('id', metadata.pos_sale_id).eq('merchant_id', metadata.merchant_id).maybeSingle();
          if (!sale || !['awaiting_payment', 'completed'].includes(sale.status)) throw new Error('Guest POS sale unavailable');
          const { data: saleMerchant } = await supabaseAdmin.from('merchants').select('stripe_account_id').eq('id', sale.merchant_id).maybeSingle();
          if (saleMerchant?.stripe_account_id !== connectedAccountId) throw new Error('Guest POS connected account mismatch');
          const totals = posCheckoutTotals(sale, Number(metadata.tip_amount ?? sale.tip));
          if (totals.amountCents !== paymentIntent.amount) throw new Error('Guest POS payment total mismatch');
          const { error: saveError } = await supabaseAdmin.from('merchant_pos_sales')
            .update({ status: 'completed', tip: totals.tip, total: totals.total, stripe_payment_intent_id: paymentIntent.id, paid_at: new Date().toISOString() })
            .eq('id', sale.id).eq('status', 'awaiting_payment');
          if (saveError) throw saveError;
          const sessions = await stripe.checkout.sessions.list({ payment_intent: paymentIntent.id, limit: 1 }, { stripeAccount: connectedAccountId });
          await sendPosReceipts(supabaseAdmin, sale.id, { email: sessions.data[0]?.customer_details?.email || undefined });
          break;
        }
        
        logStep("Processing payment_intent.succeeded", { 
          paymentIntentId: paymentIntent.id,
          amount: paymentIntent.amount,
          metadata: paymentIntent.metadata,
          connectedAccount: connectedAccountId,
        });

        // ========================================
        // HANDLE INVOICE PAYMENTS (from checkout sessions with Connect destination)
        // Also handle legacy charge_type: direct with invoice_id
        // ========================================
        const isInvoicePayment = (metadata.type === 'invoice_payment' || 
          (metadata.charge_type === 'direct' && metadata.invoice_id)) && metadata.invoice_id;
        
        if (isInvoicePayment) {
          const invoiceId = metadata.invoice_id;
          const merchantId = metadata.merchant_id;
          const invoicePayerUserId = metadata.user_id;
          const tipAmount = parseInt(metadata.tip_amount || '0');
          const pawbucksUsed = parseInt(metadata.pawbucks_used || '0');
          const pawbucksAmountCents = parseInt(metadata.pawbucks_amount_cents || '0');
          
          logStep("Processing invoice payment", {
            invoiceId,
            merchantId,
            userId: invoicePayerUserId,
            amount: paymentIntent.amount,
            tipAmount,
            pawbucksUsed,
            pawbucksAmountCents,
          });

          // Check if invoice payment already exists (idempotency)
          const { data: existingInvoicePayment } = await supabaseAdmin
            .from('invoice_payments')
            .select('id')
            .eq('stripe_payment_intent_id', paymentIntent.id)
            .maybeSingle();

          if (existingInvoicePayment) {
            logStep('Invoice payment already exists, skipping', { paymentId: existingInvoicePayment.id });
            await supabaseAdmin.from('webhook_logs')
              .update({ processed: true })
              .eq('event_id', event.id);
            return new Response(JSON.stringify({ received: true, skipped: 'invoice_already_processed' }), { status: 200 });
          }

          const cardPaymentAmount = paymentIntent.amount / 100;
          const pawbucksPaymentAmount = pawbucksAmountCents / 100; // Convert cents to dollars
          const totalPaymentAmount = cardPaymentAmount + pawbucksPaymentAmount;
          const stripeAmountForRewards = cardPaymentAmount - (tipAmount / 100); // Exclude tip from rewards

          // Record card payment in invoice_payments table
          const { data: cardPayment, error: cardPaymentError } = await supabaseAdmin
            .from('invoice_payments')
            .insert({
              invoice_id: invoiceId,
              amount: cardPaymentAmount,
              payment_method: 'credit_card',
              payment_date: new Date().toISOString(),
              status: 'completed',
              stripe_payment_intent_id: paymentIntent.id,
              notes: tipAmount > 0 ? `Includes $${(tipAmount / 100).toFixed(2)} tip` : null,
            })
            .select()
            .single();

          if (cardPaymentError) {
            logStep("Error recording card payment", { error: cardPaymentError.message });
          } else {
            logStep("Card payment recorded", { paymentId: cardPayment.id, amount: cardPaymentAmount });
          }

          // IMPORTANT: Record PawBucks payment as a separate entry if PawBucks were used
          // This ensures the invoice shows fully paid when combining card + PawBucks
          let pawbucksPayment = null;
          if (pawbucksUsed > 0 && pawbucksPaymentAmount > 0) {
            const { data: pbPayment, error: pbPaymentError } = await supabaseAdmin
              .from('invoice_payments')
              .insert({
                invoice_id: invoiceId,
                amount: pawbucksPaymentAmount,
                payment_method: 'pawbucks',
                payment_date: new Date().toISOString(),
                status: 'completed',
                notes: `Paid with ${pawbucksUsed} PawBucks`,
              })
              .select()
              .single();

            if (pbPaymentError) {
              logStep("Error recording PawBucks payment", { error: pbPaymentError.message });
            } else {
              pawbucksPayment = pbPayment;
              logStep("PawBucks payment recorded", { paymentId: pbPayment.id, amount: pawbucksPaymentAmount, pawbucksUsed });
            }
          }

          // Log activity with full payment details
          await supabaseAdmin
            .from('invoice_activity')
            .insert({
              invoice_id: invoiceId,
              action: 'payment_completed',
              description: pawbucksUsed > 0 
                ? `Payment of $${totalPaymentAmount.toFixed(2)} completed ($${cardPaymentAmount.toFixed(2)} card + $${pawbucksPaymentAmount.toFixed(2)} PawBucks)`
                : `Payment of $${cardPaymentAmount.toFixed(2)} completed via Stripe`,
              metadata: {
                payment_intent_id: paymentIntent.id,
                tip_amount: tipAmount,
                pawbucks_used: pawbucksUsed,
                card_payment_id: cardPayment?.id,
                pawbucks_payment_id: pawbucksPayment?.id,
              },
            });

          // Resolve payer + merchant BEFORE any downstream work. Public invoice links
          // carry no logged-in user in metadata, so fall back to the invoice's
          // client_email. Merchant id also falls back to the invoice record so a
          // missing metadata field can never drop the transaction or notifications.
          const { data: invoiceForResolve } = await supabaseAdmin
            .from('invoices')
            .select('invoice_number, client_name, client_email, merchant_id')
            .eq('id', invoiceId)
            .maybeSingle();

          const resolvedMerchantId: string | null = merchantId || invoiceForResolve?.merchant_id || null;

          let resolvedPayerUserId: string | null = invoicePayerUserId || null;
          if (!resolvedPayerUserId && invoiceForResolve?.client_email) {
            const email = String(invoiceForResolve.client_email).trim().toLowerCase();
            // Bound lookups only (no filter-string interpolation of merchant-written text).
            let payerProfile: { id: string } | null = null;
            if (/^[^\s@,()]+@[^\s@,()]+\.[^\s@,()]+$/.test(email) && email.length <= 255) {
              const byNormalized = await supabaseAdmin
                .from('profiles').select('id').eq('normalized_email', email).limit(2);
              const rows = byNormalized.data?.length ? byNormalized.data
                : (await supabaseAdmin.from('profiles').select('id').eq('email', email).limit(2)).data;
              payerProfile = rows && rows.length === 1 ? rows[0] : null;
            }
            if (payerProfile?.id) {
              resolvedPayerUserId = payerProfile.id;
              logStep("Resolved payer user_id from client_email", { resolvedPayerUserId });
            } else {
              logStep("No profile matched client_email — PawBucks cannot be credited", { email });
            }
          }
          // Shared-account members spend from / earn into the owner wallet.
          const walletPayerUserId = await resolveWalletUserId(supabaseAdmin, resolvedPayerUserId);

          // Award PawBucks to invoice payer
          let pawbucksEarned = 0;
          let tierName = 'Free';
          let pawbucksMultiplier = 10;

          if (resolvedPayerUserId && stripeAmountForRewards > 0) {

            try {
              const { data: platformSub } = await supabaseAdmin
                .from('subscriptions')
                .select('stripe_subscription_id, subscription_tier, is_manual_upgrade, expires_at, status')
                .eq('user_id', resolvedPayerUserId)
                .in('status', ['active', 'trialing'])
                .maybeSingle();

              const resolvedTier = await resolveUserEarnTier(stripe, platformSub);
              pawbucksMultiplier = resolvedTier.multiplier;
              tierName = resolvedTier.label;
            } catch (tierError) {
              logStep("Error determining tier", { error: String(tierError) });
            }

            pawbucksEarned = Math.floor(stripeAmountForRewards * pawbucksMultiplier);
            {
              const { isPetOwnerPawBucksEarningEnabled } = await import("../_shared/pet-owner-earning-kill-switch.ts");
              const earnEnabled = await isPetOwnerPawBucksEarningEnabled(supabaseAdmin);
              if (!earnEnabled) {
                logStep("Pet-owner PawBucks earning disabled platform-wide (invoice); overriding to 0");
                pawbucksEarned = 0;
              }
            }

            if (pawbucksEarned > 0) {
              // Get or create wallet
              let { data: wallet } = await supabaseAdmin
                .from('pawbucks_wallet')
                .select('balance')
                .eq('user_id', walletPayerUserId)
                .single();

              if (!wallet) {
                const { data: newWallet } = await supabaseAdmin
                  .from('pawbucks_wallet')
                  .insert({ user_id: walletPayerUserId, balance: 0 })
                  .select()
                  .single();
                wallet = newWallet;
              }

              if (wallet) {
                await supabaseAdmin
                  .from('pawbucks_wallet')
                  .update({ balance: wallet.balance + pawbucksEarned })
                  .eq('user_id', walletPayerUserId);

                // Get invoice number for proper description
                const { data: invoiceForActivity } = await supabaseAdmin
                  .from('invoices')
                  .select('invoice_number')
                  .eq('id', invoiceId)
                  .single();
                const invoiceNumber = invoiceForActivity?.invoice_number || 'Invoice';

                await supabaseAdmin.from('pawbucks_activity').insert({
                  user_id: walletPayerUserId,
                  amount: pawbucksEarned,
                  type: 'earn',
                  source: 'Invoice Payment',
                  partner_id: resolvedMerchantId || null,
                  description: `Earned ${pawbucksEarned} PawBucks (${tierName} ${pawbucksMultiplier}x) from $${stripeAmountForRewards.toFixed(2)} payment on Invoice #${invoiceNumber}`,
                  pawbucks_status: 'available',
                  stripe_payment_intent_id: paymentIntent.id,
                });

                logStep("PawBucks awarded", { pawbucksEarned, tierName });
              }
            }
          }

          // Create transaction record
          let transaction: { id: string } | null = null;
          if (resolvedMerchantId) {
            const invoiceForTx = invoiceForResolve;

            const totalTransactionAmount = cardPaymentAmount + pawbucksPaymentAmount;
            const platformFee = cardPaymentAmount * 0.03; // 3% fee on Stripe portion only

            const { data: txData, error: transactionError } = await supabaseAdmin
              .from('transactions')
              .insert({
                user_id: resolvedPayerUserId,
                merchant_id: resolvedMerchantId,
                amount: totalTransactionAmount,
                stripe_amount: cardPaymentAmount,
                pawbucks_used: pawbucksUsed,
                application_fee: platformFee,
                cashback_earned: pawbucksEarned,
                rewards_earned: pawbucksEarned,
                description: `Invoice #${invoiceForTx?.invoice_number || 'Payment'}${tipAmount > 0 ? ` (includes $${(tipAmount / 100).toFixed(2)} tip)` : ''}`,
                status: 'completed',
                stripe_payment_intent_id: paymentIntent.id,
              })
              .select()
              .single();

            if (transactionError) {
              logStep("Error creating transaction", { error: transactionError.message });
            } else {
              transaction = txData as { id: string } | null;
              logStep("Transaction created", { transactionId: transaction?.id });
            }

            // Pet Pro referral credit offsets the Success Fee on this payment.
            const invoiceCreditApplied = await applyReferralCreditToCollectedFee(stripe, supabaseAdmin, {
              merchantId: resolvedMerchantId,
              paymentIntent,
              feeCents: Math.round(platformFee * 100),
              context: 'invoice_payment_success_fee',
            });

            // Record the fee Stripe actually kept, not the pre-credit amount.
            if (invoiceCreditApplied > 0 && transaction?.id) {
              const netFee = Math.max(0, Math.round((platformFee - invoiceCreditApplied / 100) * 100) / 100);
              const { error: feeUpdateError } = await supabaseAdmin
                .from('transactions')
                .update({ application_fee: netFee })
                .eq('id', transaction.id);
              if (feeUpdateError) {
                logStep("Error updating transaction fee after referral credit", { error: feeUpdateError.message });
              } else {
                logStep("Transaction fee reduced by referral credit", { netFee, creditApplied: invoiceCreditApplied });
              }
            }


            // ========================================
            // CREDIT PAWBUCKS TO MERCHANT (when customer uses PawBucks for invoice)
            // ========================================
            if (pawbucksUsed > 0 && resolvedMerchantId) {
              const { data: merchantWallet } = await supabaseAdmin
                .from('merchant_pawbucks_wallet')
                .select('balance')
                .eq('merchant_id', resolvedMerchantId)
                .single();

              if (merchantWallet) {
                await supabaseAdmin
                  .from('merchant_pawbucks_wallet')
                  .update({ balance: merchantWallet.balance + pawbucksUsed })
                  .eq('merchant_id', resolvedMerchantId);
              } else {
                await supabaseAdmin.from('merchant_pawbucks_wallet').insert({
                  merchant_id: resolvedMerchantId,
                  balance: pawbucksUsed,
                });
              }

              await supabaseAdmin.from('merchant_pawbucks_activity').insert({
                merchant_id: resolvedMerchantId,
                type: 'earn',
                amount: pawbucksUsed,
                source: 'Invoice Payment',
                customer_user_id: resolvedPayerUserId,
                description: `Received ${pawbucksUsed} PawBucks from invoice payment`,
              });

              logStep("PawBucks credited to merchant from invoice payment", { merchantId: resolvedMerchantId, pawbucksUsed });
            }

            // ========================================
            // DEDUCT PAWBUCKS FROM USER WALLET (when customer uses PawBucks for invoice)
            // ========================================
            if (pawbucksUsed > 0 && resolvedPayerUserId) {
              try {
                const sources = await getSpendableSources(supabaseAdmin, walletPayerUserId);
                const debitPlan = planPawBucksDebit(sources, pawbucksUsed, totalPaymentAmount);
                await applyPawBucksDebit(supabaseAdmin, walletPayerUserId, debitPlan, {
                  merchantId: resolvedMerchantId,
                  transactionId: transaction?.id || null,
                  transactionTotalCents: Math.round(totalPaymentAmount * 100),
                });
                logStep("PawBucks debited from canonical sources", debitPlan);

                // Record debit activity
                const { data: invoiceForDebit } = await supabaseAdmin
                  .from('invoices')
                  .select('invoice_number')
                  .eq('id', invoiceId)
                  .single();

                await supabaseAdmin.from('pawbucks_activity').insert({
                  user_id: walletPayerUserId,
                  type: 'redeem',
                  amount: pawbucksUsed,
                  source: 'invoice_payment',
                  description: `Used ${pawbucksUsed} PawBucks on Invoice #${invoiceForDebit?.invoice_number || 'Payment'}`,
                  partner_id: resolvedMerchantId || null,
                  pawbucks_status: 'available',
                });

                logStep("PawBucks debit activity recorded", { pawbucksUsed });
              } catch (deductionError) {
                logStep("Error in PawBucks deduction flow", { error: String(deductionError) });
              }
            }

            // NOTE: Merchants only earn PawBucks when customers USE PawBucks in payment
            // No commission on card-only payments

            // Send invoice-specific receipt email to customer (includes line items, payment history)
            await sendInvoiceReceiptEmail(invoiceId);

            // Send merchant notification
            try {
              const { data: invoiceForNotif } = await supabaseAdmin
                .from('invoices')
                .select('invoice_number, title, client_name, client_email, total, amount_due')
                .eq('id', invoiceId)
                .single();

              const { data: merchantForNotif } = await supabaseAdmin
                .from('merchants')
                .select('business_name, user_id')
                .eq('id', resolvedMerchantId)
                .maybeSingle();

              if (merchantForNotif?.user_id) {
                const { data: merchantProfile } = await supabaseAdmin
                  .from('profiles')
                  .select('email, full_name')
                  .eq('id', merchantForNotif.user_id)
                  .single();

                if (merchantProfile?.email) {
                  const supabaseUrl = Deno.env.get('SUPABASE_URL');
                  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');

                  if (supabaseUrl && supabaseAnonKey) {
                    await fetch(`${supabaseUrl}/functions/v1/send-invoice-paid-notification`, {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${supabaseAnonKey}`,
                        'x-internal-secret': Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '',
                      },
                      body: JSON.stringify({
                        merchantEmail: merchantProfile.email,
                        merchantName: merchantForNotif.business_name || merchantProfile.full_name || 'Merchant',
                        invoiceNumber: invoiceForNotif?.invoice_number || 'N/A',
                        invoiceTitle: invoiceForNotif?.title || undefined,
                        clientName: invoiceForNotif?.client_name || 'Customer',
                        clientEmail: invoiceForNotif?.client_email || '',
                        amountPaid: totalPaymentAmount,
                        tipAmount: tipAmount > 0 ? tipAmount / 100 : 0,
                        pawbucksUsed: pawbucksUsed,
                        paymentMethod: pawbucksUsed > 0 ? 'mixed' : 'credit_card',
                        paymentDate: new Date().toISOString(),
                        invoiceTotal: invoiceForNotif?.total || totalPaymentAmount,
                        amountDue: invoiceForNotif?.amount_due || 0,
                        invoiceId: invoiceId,
                      }),
                    });
                  }
                }
              }
              // In-app notification for merchant (drives bell, history, and push relay)
              if (merchantForNotif?.user_id) {
                const { error: merchantNotifErr } = await supabaseAdmin.from('notifications').insert({
                  user_id: merchantForNotif.user_id,
                  title: 'New Payment Received',
                  message: `${invoiceForNotif?.client_name || 'A customer'} paid $${totalPaymentAmount.toFixed(2)} for Invoice #${invoiceForNotif?.invoice_number || 'N/A'}.`,
                  category: 'transactional',
                  link_url: `/merchant/transactions?transaction=${encodeURIComponent(transaction?.id || paymentIntent.id)}`,
                });
                if (merchantNotifErr) logStep("Merchant in-app notification insert failed", { error: merchantNotifErr.message });
              }

              // In-app confirmation for the customer, if they have an account
              if (resolvedPayerUserId) {
                const { error: customerNotifErr } = await supabaseAdmin.from('notifications').insert({
                  user_id: resolvedPayerUserId,
                  title: 'Payment confirmed',
                  message: `Your payment of $${totalPaymentAmount.toFixed(2)} for Invoice #${invoiceForNotif?.invoice_number || 'N/A'} was successful.`,
                  category: 'transactional',
                  link_url: '/wallet',
                });
                if (customerNotifErr) logStep("Customer in-app notification insert failed", { error: customerNotifErr.message });
              }
            } catch (notifError) {
              logStep("Error sending merchant notification", { error: String(notifError) });
            }
          }

          // Trigger loyalty punch card advancement for invoice payment
          if (transaction?.id && resolvedPayerUserId && resolvedMerchantId) {
            const supabaseUrl = Deno.env.get('SUPABASE_URL');
            fetch(`${supabaseUrl}/functions/v1/loyalty-punch-advance`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
                'x-internal-secret': Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '',
              },
              body: JSON.stringify({
                transaction_id: transaction.id,
                user_id: resolvedPayerUserId,
                merchant_id: resolvedMerchantId,
              }),
            }).catch(err => logStep("Loyalty punch error", { error: String(err) }));

            // Trigger loyalty milestone advancement for invoice payment
            fetch(`${supabaseUrl}/functions/v1/advance-loyalty-milestones`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
                'x-internal-secret': Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '',
              },
              body: JSON.stringify({
                transaction_id: transaction.id,
                user_id: resolvedPayerUserId,
                merchant_id: resolvedMerchantId,
                cash_amount: paymentIntent.amount / 100,
              }),
            }).catch(err => logStep("Loyalty milestone error", { error: String(err) }));
          }

          logStep("Invoice payment processing complete");
          
          await supabaseAdmin.from('webhook_logs')
            .update({ processed: true })
            .eq('event_id', event.id);

          return new Response(JSON.stringify({ received: true, type: 'invoice_payment' }), { status: 200 });
        }

        // Skip ALL merchant subscription payments (initial signup AND renewals).
        // Initial signups are fully handled by create-merchant-subscription
        // (transaction row, PawBucks earn, SUB-xxx merchant email).
        // Renewals are handled by process-merchant-subscriptions (RENEWAL-xxx email).
        // Without this guard, connect-webhook would fire a duplicate PAY-xxx
        // "Payment Received" email and duplicate PawBucks earn row for the same charge.
        if (
          metadata.subscription_type === "merchant_recurring" ||
          metadata.merchant_subscription_id ||
          metadata.billing_type === "renewal"
        ) {
          logStep("Merchant subscription payment - handled elsewhere, skipping connect-webhook processing", {
            subscriptionId: metadata.merchant_subscription_id,
            billingType: metadata.billing_type,
          });

          await supabaseAdmin.from('webhook_logs')
            .update({ processed: true })
            .eq('event_id', event.id);

          return new Response(JSON.stringify({ received: true, skipped: 'merchant_subscription_handled_elsewhere' }), { status: 200 });
        }

        // DB-based fallback guard: if a merchant_subscriptions row already tracks
        // this PaymentIntent (initial signup or cron renewal), skip regardless of
        // metadata. Metadata can be stripped by Stripe replays, edited by mistake,
        // or missing when this webhook is invoked outside the normal flow.
        {
          const { data: existingMerchSub } = await supabaseAdmin
            .from('merchant_subscriptions')
            .select('id')
            .eq('last_payment_intent_id', paymentIntent.id)
            .maybeSingle();
          if (existingMerchSub) {
            logStep("Merchant subscription payment detected via DB lookup - skipping", {
              paymentIntentId: paymentIntent.id,
              subscriptionId: existingMerchSub.id,
            });
            await supabaseAdmin.from('webhook_logs')
              .update({ processed: true })
              .eq('event_id', event.id);
            return new Response(JSON.stringify({ received: true, skipped: 'merchant_subscription_db_guard' }), { status: 200 });
          }
        }

        // Check if transaction already exists (idempotency)
        const { data: existingTx } = await supabaseAdmin
          .from('transactions')
          .select('id')
          .eq('stripe_payment_intent_id', paymentIntent.id)
          .maybeSingle();

        if (existingTx) {
          logStep('Transaction already exists, skipping', { transactionId: existingTx.id });
          
          // Mark webhook as processed
          await supabaseAdmin.from('webhook_logs')
            .update({ processed: true })
            .eq('event_id', event.id);
            
          return new Response(JSON.stringify({ received: true, skipped: 'already_processed' }), { status: 200 });
        }

        const userId = metadata.user_id;
        const walletUserId = (metadata.effective_user_id as string) || (await resolveWalletUserId(supabaseAdmin, userId)) || userId;
        const merchantId = metadata.merchant_id;
        // Direct-payment path merchant id (mirrors the invoice path's variable name,
        // which is scoped to the invoice branch above).
        const resolvedMerchantId: string | null = merchantId || null;
        const businessName = metadata.business_name || "Merchant";
        const description = metadata.description || `Payment to ${businessName}`;
        const chargeType = metadata.charge_type || "direct";
        const pawbucksAmount = parseInt(metadata.pawbucks_amount || metadata.pawbucks_used || "0", 10);
        const totalAmount = parseFloat(
          metadata.total_amount ||
            (metadata.original_amount_cents ? (parseInt(metadata.original_amount_cents, 10) / 100).toFixed(2) : "0")
        );

        // Update direct_payments status
        const { error: updateError } = await supabaseAdmin
          .from("direct_payments")
          .update({ status: "succeeded" })
          .eq("stripe_payment_intent_id", paymentIntent.id);

        if (updateError) {
          logStep("Error updating direct_payment status", { error: updateError.message });
        } else {
          logStep("Direct payment status updated to succeeded");
        }

        // Calculate amounts
        const amountInDollars = paymentIntent.amount / 100;
        const platformFee = metadata.pos_sale_id ? Number(metadata.success_fee_cents || 0) / 100 : amountInDollars * 0.03;
        // Referral credit refunded back out of the collected Success Fee, in cents.
        let referralCreditApplied = 0;

        // Determine PawBucks multiplier based on subscription tier
        let pawbucksMultiplier = 10;
        let tierName = 'Free';

        if (userId) {
          try {
            // Check for manual subscription first
            const { data: platformSub } = await supabaseAdmin
              .from('subscriptions')
              .select('stripe_subscription_id, subscription_tier, is_manual_upgrade, expires_at, status')
              .eq('user_id', userId)
              .in('status', ['active', 'trialing'])
              .maybeSingle();

            const resolvedTier = await resolveUserEarnTier(stripe, platformSub);
            pawbucksMultiplier = resolvedTier.multiplier;
            tierName = resolvedTier.label;
            logStep("Subscription tier determined", { tierName, pawbucksMultiplier });
          } catch (subError) {
            logStep("Error determining subscription tier", { error: String(subError) });
          }
        }

        // PawBucks earned on Stripe amount only
        const posEarnableAmount = Math.max(0, amountInDollars - Number(metadata.tip_amount || 0) - Number(metadata.tax_amount || 0) - Number(metadata.pos_tax_remitted_cents || 0) / 100);
        let pawbucksEarned = Math.floor((metadata.pos_sale_id ? posEarnableAmount : amountInDollars) * pawbucksMultiplier);
        {
          const { isPetOwnerPawBucksEarningEnabled } = await import("../_shared/pet-owner-earning-kill-switch.ts");
          const earnEnabled = await isPetOwnerPawBucksEarningEnabled(supabaseAdmin);
          if (!earnEnabled) {
            logStep("Pet-owner PawBucks earning disabled platform-wide (direct PI); overriding to 0");
            pawbucksEarned = 0;
          }
        }

        // Create transaction record
        if (userId && merchantId) {
          const { data: transaction, error: txError } = await supabaseAdmin
            .from("transactions")
            .insert({
              user_id: userId,
              merchant_id: resolvedMerchantId,
              amount: totalAmount > 0 ? totalAmount : amountInDollars,
              stripe_amount: amountInDollars,
              pawbucks_used: pawbucksAmount,
              application_fee: platformFee,
              status: "completed",
              rewards_earned: pawbucksEarned,
              cashback_earned: pawbucksEarned,
              stripe_payment_intent_id: paymentIntent.id,
              description: description,
              tax_amount: Number(paymentIntent.metadata?.tax_amount || 0),
              tax_calculation_id: paymentIntent.metadata?.tax_calculation_id || null,
            })
            .select()
            .single();

          if (txError) {
            logStep("Error creating transaction", { error: txError.message });
          } else {
            logStep("Transaction created", { transactionId: transaction?.id, pawbucksEarned });
          }

          if (transaction?.id) {
            try {
              const { data: dpItems } = await supabaseAdmin.from('direct_payments').select('metadata')
                .eq('stripe_payment_intent_id', paymentIntent.id).maybeSingle();
              const raw = (dpItems as any)?.metadata?.items;
              if (Array.isArray(raw) && raw.length > 0) {
                const { count } = await supabaseAdmin.from('transaction_items')
                  .select('id', { count: 'exact', head: true }).eq('transaction_id', transaction.id);
                if (!count) {
                  await insertTransactionItems(supabaseAdmin, { transactionId: transaction.id, merchantId: resolvedMerchantId, items: raw });
                }
              }
            } catch (e) { logStep("Line item save failed (non-fatal)", { error: String(e) }); }
          }

          // POS receipts are independent of rewards and fee bookkeeping.
          const { data: posSale } = await supabaseAdmin.from('merchant_pos_sales')
            .select('id').eq('stripe_payment_intent_id', paymentIntent.id).eq('merchant_id', merchantId).maybeSingle();
          if (posSale && transaction?.id) {
            try {
              const { error: posError } = await supabaseAdmin.from('merchant_pos_sales')
                .update({ status: 'completed', transaction_id: transaction.id, paid_at: new Date().toISOString(), ...(metadata.pos_sale_id ? { tip: Number(metadata.tip_amount || 0), total: Number(metadata.total_amount) } : {}) })
                .eq('id', posSale.id).eq('status', 'awaiting_payment');
              if (posError) throw posError;
              const receipts = await sendPosReceipts(supabaseAdmin, posSale.id);
              if (!receipts.success) logStep('POS receipt delivery incomplete', { saleId: posSale.id, receipts });
            } catch (error) { logStep('POS receipt delivery failed', { saleId: posSale.id, error: String(error) }); }
          }

          // Pet Pro referral credit offsets the Success Fee on this payment.
          referralCreditApplied = await applyReferralCreditToCollectedFee(stripe, supabaseAdmin, {
            merchantId: resolvedMerchantId,
            paymentIntent,
            feeCents: Math.round(platformFee * 100),
            context: 'direct_payment_success_fee',
          });

          // Record the fee Stripe actually kept, not the pre-credit amount.
          if (referralCreditApplied > 0 && transaction?.id) {
            const netFee = Math.max(0, Math.round((platformFee - referralCreditApplied / 100) * 100) / 100);
            const { error: feeUpdateError } = await supabaseAdmin
              .from('transactions')
              .update({ application_fee: netFee })
              .eq('id', transaction.id);
            if (feeUpdateError) {
              logStep("Error updating transaction fee after referral credit", { error: feeUpdateError.message });
            } else {
              logStep("Transaction fee reduced by referral credit", { netFee, creditApplied: referralCreditApplied });
            }
          }


          // Commit the Stripe Tax calculation into a permanent tax transaction
          // now that the payment succeeded, and link it to this transaction row.
          const taxCalculationId = paymentIntent.metadata?.tax_calculation_id || null;
          if (taxCalculationId) {
            try {
              await linkTaxCalculation(supabaseAdmin, taxCalculationId, {
                transactionId: transaction?.id ?? null,
                stripePaymentIntentId: paymentIntent.id,
              });
              await commitTaxCalculation(stripe, supabaseAdmin, {
                taxCalculationId,
                stripePaymentIntentId: paymentIntent.id,
              });
            } catch (taxErr) {
              logStep("Tax commit failed (non-fatal)", { error: String(taxErr) });
            }
          }

          // Debit storefront PawBucks only after Stripe has confirmed payment.
          // Never reserve/debit during Checkout Session creation: abandoned sessions must not consume PB.
          if (pawbucksAmount > 0 && transaction?.id) {
            try {
              const debitSources = await getSpendableSources(supabaseAdmin, walletUserId);
              const debitPlan = planPawBucksDebit(debitSources, pawbucksAmount, totalAmount > 0 ? totalAmount : amountInDollars);
              await applyPawBucksDebit(supabaseAdmin, walletUserId, debitPlan, {
                merchantId,
                transactionId: transaction.id,
                transactionTotalCents: Math.round((totalAmount > 0 ? totalAmount : amountInDollars) * 100),
              });

              if (debitPlan.walletDeduction > 0) {
                await supabaseAdmin.from("pawbucks_activity").insert({
                  user_id: walletUserId,
                  amount: debitPlan.walletDeduction,
                  type: "redeem",
                  source: "merchant_payment",
                  description: `Payment to ${businessName}`,
                  partner_id: merchantId,
                  transaction_id: transaction.id,
                });
              }

              logStep("PawBucks debited after Stripe confirmation", {
                transactionId: transaction.id,
                pawbucksAmount,
                ...debitPlan,
              });
            } catch (debitError) {
              logStep("ERROR: PawBucks debit failed after Stripe confirmation", {
                transactionId: transaction.id,
                pawbucksAmount,
                error: (debitError as Error).message,
              });
            }
          }

          // Award PawBucks to user
          if (pawbucksEarned > 0) {
            // Store Rewards Pro: route earnings to store-locked PB instead of regular wallet
            let issuedAsStoreLocked = false;
            if (merchantId) {
              const { data: hasSrp } = await supabaseAdmin
                .rpc('merchant_has_store_rewards_pro', { p_merchant_id: merchantId });
              if (hasSrp) {
                const { data: issueResult, error: issueErr } = await supabaseAdmin
                  .rpc('issue_store_locked_pawbucks', {
                    p_merchant_id: resolvedMerchantId,
                    p_user_id: walletUserId,
                    p_amount_pb: pawbucksEarned,
                    p_transaction_id: transaction?.id ?? null,
                    p_description: `Earned ${pawbucksEarned} in-store PawBucks (${tierName} ${pawbucksMultiplier}x) from $${amountInDollars.toFixed(2)} payment to ${businessName}`,
                  });
                if (issueErr) {
                  logStep("Store Rewards Pro issuance FAILED — falling back to regular PB", { error: issueErr.message });
                } else if ((issueResult as any)?.success) {
                  issuedAsStoreLocked = true;
                  logStep("Store-locked PawBucks issued", issueResult as Record<string, unknown>);
                } else {
                  logStep("Store Rewards Pro issuance returned error — funding may be depleted; NOT falling back to regular PB", issueResult as Record<string, unknown>);
                  // Acquisition-only merchants explicitly do not award regular PB; skip silently.
                  issuedAsStoreLocked = true;
                }
              }
            }

            if (!issuedAsStoreLocked) {
              // Log activity - MUST be 'earn' type for wallet display
              await supabaseAdmin.from("pawbucks_activity").insert({
                user_id: walletUserId,
                amount: pawbucksEarned,
                type: "earn",
                source: "direct_payment",
                description: `Earned ${pawbucksEarned} PawBucks (${tierName} ${pawbucksMultiplier}x) from $${amountInDollars.toFixed(2)} payment to ${businessName}`,
                pawbucks_status: "available",
                partner_id: merchantId,
                transaction_id: transaction?.id,
                stripe_payment_intent_id: paymentIntent.id,
              });

              // Update wallet balance
              const { data: wallet } = await supabaseAdmin
                .from('pawbucks_wallet')
                .select('balance')
                .eq('user_id', walletUserId)
                .single();

              if (wallet) {
                await supabaseAdmin
                  .from('pawbucks_wallet')
                  .update({ balance: wallet.balance + pawbucksEarned })
                  .eq('user_id', walletUserId);
                
                logStep("PawBucks wallet updated", { 
                  previousBalance: wallet.balance, 
                  newBalance: wallet.balance + pawbucksEarned 
                });
              } else {
                // Create wallet if doesn't exist
                await supabaseAdmin.from('pawbucks_wallet').insert({
                  user_id: walletUserId,
                  balance: pawbucksEarned,
                });
                logStep("PawBucks wallet created with initial balance");
              }
            }
          }

          // ========================================
          // CREDIT PAWBUCKS TO MERCHANT (when customer uses PawBucks)
          // ========================================
          if (pawbucksAmount > 0 && merchantId) {
            // Credit merchant's PawBucks wallet with the PawBucks customer used
            const { data: merchantWallet } = await supabaseAdmin
              .from('merchant_pawbucks_wallet')
              .select('balance')
              .eq('merchant_id', merchantId)
              .single();

            if (merchantWallet) {
              await supabaseAdmin
                .from('merchant_pawbucks_wallet')
                .update({ balance: merchantWallet.balance + pawbucksAmount })
                .eq('merchant_id', merchantId);
            } else {
              await supabaseAdmin.from('merchant_pawbucks_wallet').insert({
                merchant_id: resolvedMerchantId,
                balance: pawbucksAmount,
              });
            }

            // Log merchant activity for receiving PawBucks
            await supabaseAdmin.from('merchant_pawbucks_activity').insert({
              merchant_id: resolvedMerchantId,
              type: 'earn',
              amount: pawbucksAmount,
              source: 'Customer Payment',
              customer_user_id: userId,
              description: `Received ${pawbucksAmount} PawBucks from customer payment`,
            });

            logStep("PawBucks credited to merchant", { merchantId, pawbucksAmount });
          }

          // NOTE: Merchants only earn PawBucks when customers USE PawBucks in payment
          // No commission on card-only payments

          // Auto-log platform fee AND Stripe processing fee as separate Tax Vault expenses
          if (merchantId && amountInDollars > 0) {
            const expenseDate = new Date().toISOString().split('T')[0];
            const taxYear = new Date().getFullYear();

            // Retrieve actual Stripe processing fee from charge's balance_transaction
            let stripeProcessingFee = 0;
            try {
              const chargeId = typeof paymentIntent.latest_charge === 'string' 
                ? paymentIntent.latest_charge 
                : paymentIntent.latest_charge?.id;
              
              if (chargeId) {
                const charge = await stripe.charges.retrieve(chargeId, {
                  expand: ['balance_transaction'],
                }, { stripeAccount: connectedAccountId });
                
                if (charge.balance_transaction && typeof charge.balance_transaction === 'object') {
                  const totalStripeFee = (charge.balance_transaction as Stripe.BalanceTransaction).fee / 100;
                  stripeProcessingFee = Math.max(0, totalStripeFee - platformFee);
                }
              }
            } catch (feeError) {
              logStep("Could not retrieve Stripe processing fee, estimating", { error: String(feeError) });
              stripeProcessingFee = Math.round((amountInDollars * 0.029 + 0.30) * 100) / 100;
            }

            const expenseRows = [];

            // PawBucks Success Fee (3%), less any Pet Pro referral credit that
            // was refunded back out of the collected fee.
            const netPlatformFee = Math.max(
              0,
              Math.round((platformFee - referralCreditApplied / 100) * 100) / 100,
            );
            if (netPlatformFee > 0) {
              expenseRows.push({
                merchant_id: resolvedMerchantId,
                category: "platform_fees" as const,
                amount: netPlatformFee,
                description: referralCreditApplied > 0
                  ? `PawBucks Success Fee (3%) on $${amountInDollars.toFixed(2)} sale (less $${(referralCreditApplied / 100).toFixed(2)} referral credit)`
                  : `PawBucks Success Fee (3%) on $${amountInDollars.toFixed(2)} sale`,
                vendor_name: "PawBucks Network",
                expense_date: expenseDate,
                tax_year: taxYear,
                is_auto_logged: true,
                source_purchase_id: paymentIntent.id,
              });
            }

            // Stripe Processing Fee
            if (stripeProcessingFee > 0) {
              expenseRows.push({
                merchant_id: resolvedMerchantId,
                category: "processing_fees" as const,
                amount: stripeProcessingFee,
                description: `Stripe Processing Fee on $${amountInDollars.toFixed(2)} sale`,
                vendor_name: "Stripe",
                expense_date: expenseDate,
                tax_year: taxYear,
                is_auto_logged: true,
                source_purchase_id: `${paymentIntent.id}_processing`,
              });
            }

            if (expenseRows.length > 0) {
              await supabaseAdmin.from("merchant_tax_expenses").insert(expenseRows);
              logStep("Fees auto-logged to Tax Vault", { platformFee, stripeProcessingFee });
            }
          }

          // Send receipt email
          const { data: userProfile } = await supabaseAdmin
            .from('profiles')
            .select('email, full_name')
            .eq('id', userId)
            .single();

          let receiptItems: { name: string; price: number }[] | null = null;
          try {
            const { data: dpRow } = await supabaseAdmin.from('direct_payments').select('metadata')
              .eq('stripe_payment_intent_id', paymentIntent.id).maybeSingle();
            const raw = (dpRow as any)?.metadata?.items;
            if (Array.isArray(raw) && raw.length > 0) {
              receiptItems = raw.map((i: any) => ({
                name: Number(i.quantity) > 1 ? `${i.quantity} × ${i.name}` : String(i.name),
                price: Math.round(Number(i.quantity) * Number(i.unit_price) * 100) / 100,
              }));
            }
          } catch (_) { /* fall back to generic line */ }

          if (userProfile?.email && !posSale) {
            await sendReceiptEmail({
              email: userProfile.email,
              customerName: userProfile.full_name || undefined,
              transactionDate: new Date().toISOString(),
              receiptId: transaction?.id || paymentIntent.id,
              merchantName: businessName,
              items: receiptItems ?? [{ name: `Payment to ${businessName}`, price: totalAmount > 0 ? totalAmount : amountInDollars }],
              subtotal: totalAmount > 0 ? totalAmount : amountInDollars,
              pawbucksApplied: pawbucksAmount,
              cardAmount: amountInDollars,
              totalPaid: totalAmount > 0 ? totalAmount : amountInDollars,
              pawbucksEarned,
              tierInfo: {
                tierName,
                multiplier: pawbucksMultiplier,
              },
            });
          }

          // Send in-app notification and email to merchant
          if (merchantId) {
            try {
              const { data: merchantForNotif } = await supabaseAdmin
                .from('merchants')
                .select('business_name, user_id')
                .eq('id', merchantId)
                .single();

              if (merchantForNotif?.user_id) {
                // In-app notification
                await supabaseAdmin.from("notifications").insert({
                  user_id: merchantForNotif.user_id,
                  title: "New Payment Received",
                  message: `${userProfile?.full_name || 'A customer'} paid $${(totalAmount > 0 ? totalAmount : amountInDollars).toFixed(2)} for ${description}.`,
                  category: "transactional",
                  link_url: `/merchant/transactions?transaction=${encodeURIComponent(transaction?.id || paymentIntent.id)}`,
                });

                // Email notification
                const { data: merchantProfile } = await supabaseAdmin
                  .from('profiles')
                  .select('email, full_name')
                  .eq('id', merchantForNotif.user_id)
                  .single();

                if (merchantProfile?.email && !posSale) {
                  const supabaseUrl = Deno.env.get('SUPABASE_URL');
                  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');

                  if (supabaseUrl && supabaseAnonKey) {
                    fetch(`${supabaseUrl}/functions/v1/send-invoice-paid-notification`, {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${supabaseAnonKey}`,
                        'x-internal-secret': Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '',
                      },
                      body: JSON.stringify({
                        merchantEmail: merchantProfile.email,
                        merchantName: merchantForNotif.business_name || merchantProfile.full_name || 'Merchant',
                        invoiceNumber: `PAY-${(transaction?.id || paymentIntent.id).substring(0, 8).toUpperCase()}`,
                        invoiceTitle: description,
                        clientName: userProfile?.full_name || 'Customer',
                        clientEmail: userProfile?.email || '',
                        amountPaid: totalAmount > 0 ? totalAmount : amountInDollars,
                        pawbucksUsed: pawbucksAmount,
                        paymentMethod: pawbucksAmount > 0 ? 'mixed' : 'credit_card',
                        paymentDate: new Date().toISOString(),
                        invoiceTotal: totalAmount > 0 ? totalAmount : amountInDollars,
                        amountDue: 0,
                      }),
                    }).catch(err => logStep("Merchant notification error", { error: String(err) }));
                  }
                }
              }
            } catch (notifError) {
              logStep("Error sending merchant notification", { error: String(notifError) });
            }
          }

          // Trigger loyalty punch card advancement for direct charge
          if (transaction?.id && userId && merchantId) {
            const supabaseUrlForLoyalty = Deno.env.get('SUPABASE_URL');
            fetch(`${supabaseUrlForLoyalty}/functions/v1/loyalty-punch-advance`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
                'x-internal-secret': Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '',
              },
              body: JSON.stringify({
                transaction_id: transaction.id,
                user_id: userId,
                merchant_id: resolvedMerchantId,
              }),
            }).catch(err => logStep("Loyalty punch error", { error: String(err) }));

            // Trigger loyalty milestone advancement for direct charge
            fetch(`${supabaseUrlForLoyalty}/functions/v1/advance-loyalty-milestones`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
                'x-internal-secret': Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '',
              },
              body: JSON.stringify({
                transaction_id: transaction.id,
                user_id: userId,
                merchant_id: resolvedMerchantId,
                cash_amount: paymentIntent.amount / 100,
              }),
            }).catch(err => logStep("Loyalty milestone error", { error: String(err) }));
          }

          // Generate Pet Timeline moment for this transaction
          if (transaction?.id) {
            try {
              // Get user's pet (first pet for now - could be enhanced to select based on merchant category)
              const { data: userPets } = await supabaseAdmin
                .from('pet_profiles')
                .select('id, name, type')
                .eq('user_id', userId)
                .limit(1);

              if (userPets && userPets.length > 0) {
                const pet = userPets[0];
                
                // Get merchant category from database
                const { data: merchantDetails } = await supabaseAdmin
                  .from('merchants')
                  .select('business_type')
                  .eq('id', merchantId)
                  .single();

                // Trigger timeline moment generation (fire and forget)
                const supabaseUrl = Deno.env.get("SUPABASE_URL");
                fetch(`${supabaseUrl}/functions/v1/generate-timeline-moment`, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
                    'x-internal-secret': Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '',
                  },
                  body: JSON.stringify({
                    transactionId: transaction.id,
                    petId: pet.id,
                    userId,
                    petName: pet.name,
                    petType: pet.type,
                    merchantName: businessName,
                    merchantCategory: merchantDetails?.business_type || description,
                    amount: totalAmount > 0 ? totalAmount : amountInDollars,
                    pawbucksEarned,
                    description,
                  }),
                }).catch(err => console.error("[CONNECT-WEBHOOK] Timeline moment error:", err));

                logStep("Timeline moment generation triggered", { petId: pet.id });
              }
            } catch (timelineError) {
              // Don't fail the webhook for timeline errors
              console.error("[CONNECT-WEBHOOK] Error triggering timeline moment:", timelineError);
            }

            // Check for Guilt-Free Badges (gamification)
            try {
              const { data: merchantForBadge } = await supabaseAdmin
                .from('merchants')
                .select('business_type')
                .eq('id', merchantId)
                .single();

              const supabaseUrlEnv = Deno.env.get("SUPABASE_URL");
              fetch(`${supabaseUrlEnv}/functions/v1/check-guilt-badges`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
                  'x-internal-secret': Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '',
                },
                body: JSON.stringify({
                  userId,
                  transactionAmount: totalAmount > 0 ? totalAmount : amountInDollars,
                  merchantCategory: merchantForBadge?.business_type || 'other',
                  transactionId: paymentIntent.id,
                }),
              }).catch(err => console.error("[CONNECT-WEBHOOK] Badge check error:", err));

              logStep("Badge check triggered");
            } catch (badgeError) {
              console.error("[CONNECT-WEBHOOK] Error triggering badge check:", badgeError);
            }
          }
        }

        break;
      }

      case "payment_intent.payment_failed": {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        const errorMessage =
          paymentIntent.last_payment_error?.message ||
          paymentIntent.last_payment_error?.code ||
          "Card was declined. Please try a different payment method.";

        logStep("Payment failed", {
          paymentIntentId: paymentIntent.id,
          error: errorMessage,
        });

        // Persist the failure reason so the /pay UI (which polls direct_payments)
        // and the merchant dashboard can show the user why the card was declined.
        const { data: failedRow } = await supabaseAdmin
          .from("direct_payments")
          .update({ status: "failed", last_error: errorMessage })
          .eq("stripe_payment_intent_id", paymentIntent.id)
          .select("user_id, merchant_id")
          .maybeSingle();

        // Best-effort user notification — never throw if this fails.
        const failedUserId = failedRow?.user_id || paymentIntent.metadata?.user_id;
        if (failedUserId) {
          try {
            await supabaseAdmin.from("notifications").insert({
              user_id: failedUserId,
              title: "Payment didn't go through",
              message: `${errorMessage} No PawBucks were used and your card was not charged.`,
              category: "general",
            });
          } catch (notifyErr) {
            logStep("Failed to insert payment_failed notification", {
              error: (notifyErr as Error).message,
            });
          }
        }

        break;
      }

      case "charge.refunded":
      case "charge.dispute.closed": {
        // Refunds and lost disputes reverse sales tax proportionally.
        // Reversals are appended to tax_reversals; the original
        // tax_calculations row is preserved and never recomputed.
        const obj = event.data.object as Stripe.Charge | Stripe.Dispute;
        const isDispute = event.type === "charge.dispute.closed";
        const dispute = isDispute ? (obj as Stripe.Dispute) : null;

        if (isDispute && dispute?.status !== "lost") {
          logStep("Dispute closed without loss; no tax reversal", { status: dispute?.status });
          break;
        }

        const charge = isDispute ? null : (obj as Stripe.Charge);
        const paymentIntentId = typeof (isDispute ? dispute?.payment_intent : charge?.payment_intent) === "string"
          ? ((isDispute ? dispute?.payment_intent : charge?.payment_intent) as string)
          : null;

        if (!paymentIntentId) {
          logStep("No payment intent on refund/dispute event; skipping tax reversal");
          break;
        }

        const { data: taxedTx } = await supabaseAdmin
          .from("transactions")
          .select("id, amount, tax_amount, tax_calculation_id")
          .eq("stripe_payment_intent_id", paymentIntentId)
          .maybeSingle();

        const taxCents = Math.round(Number(taxedTx?.tax_amount || 0) * 100);
        const totalCents = Math.round(Number(taxedTx?.amount || 0) * 100);
        const merchandiseCents = Math.max(0, totalCents - taxCents);

        // Refund amount reported by Stripe includes tax; strip the tax share
        // so only the merchandise portion drives the proportional reversal.
        const refundedGrossCents = isDispute
          ? totalCents
          : Number(charge?.amount_refunded || 0);
        const isFull = isDispute || (totalCents > 0 && refundedGrossCents >= totalCents);
        const refundedTaxableCents = isFull
          ? merchandiseCents
          : totalCents > 0
            ? Math.round((merchandiseCents * refundedGrossCents) / totalCents)
            : 0;

        try {
          const reversal = await reverseTaxForRefund(stripe, supabaseAdmin, {
            taxCalculationId: taxedTx?.tax_calculation_id ?? null,
            stripePaymentIntentId: paymentIntentId,
            refundedTaxableCents,
            full: isFull,
            stripeRefundId: isDispute ? (dispute?.id ?? null) : (charge?.id ?? null),
            reason: isDispute ? "dispute_lost" : "stripe_refund",
          });
          if (reversal) {
            logStep("Tax reversed", {
              paymentIntentId,
              reversedTaxCents: reversal.reversedTaxCents,
              full: isFull,
            });
          }
        } catch (taxErr) {
          logStep("Tax reversal failed (non-fatal)", { error: String(taxErr) });
        }

        break;
      }

      case "account.updated": {
        const account = event.data.object as Stripe.Account;
        logStep("Account updated", { 
          accountId: account.id,
          chargesEnabled: account.charges_enabled,
          payoutsEnabled: account.payouts_enabled,
        });

        const isComplete = account.charges_enabled && account.payouts_enabled;
        const hasPendingRequirements = 
          (account.requirements?.currently_due?.length || 0) > 0 ||
          (account.requirements?.past_due?.length || 0) > 0;

        await supabaseAdmin
          .from("merchants")
          .update({
            onboarding_complete: isComplete && !hasPendingRequirements,
            stripe_account_status: isComplete ? "active" : "pending",
          })
          .eq("stripe_account_id", account.id);

        break;
      }

      case "payout.paid":
      case "payout.failed":
      case "transfer.created":
        logStep("Handled event", { type: event.type });
        break;

      default:
        logStep("Unhandled event type", { type: event.type });
    }

    // Mark as processed
    await supabaseAdmin.from('webhook_logs')
      .update({ processed: true })
      .eq('event_id', event.id);

    return new Response(JSON.stringify({ received: true }), { status: 200 });

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error("[CONNECT-WEBHOOK] Error:", errorMessage);
    return new Response(JSON.stringify({ error: errorMessage }), { status: 500 });
  }
});