import "../_shared/redact-console.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

interface RecordPaymentRequest {
  invoice_id: string;
  amount: number;
  payment_method: string;
  payment_date: string;
  reference_number?: string;
  notes?: string;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    
    // Verify authenticated user (merchant)
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Missing authorization header" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const token = authHeader.replace("Bearer ", "");
    const supabaseAuth = createClient(supabaseUrl, supabaseAnonKey);
    const { data: { user }, error: authError } = await supabaseAuth.auth.getUser(token);
    
    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const body: RecordPaymentRequest = await req.json();
    
    const { invoice_id, amount, payment_method, payment_date, reference_number, notes } = body;

    console.log(`[record-manual-invoice-payment] Recording payment for invoice ${invoice_id}:`, { amount, payment_method });

    // Get invoice details
    const { data: invoice, error: invoiceError } = await supabase
      .from("invoices")
      .select("*, merchant_id, client_email, client_name, invoice_number, total, amount_paid, amount_due")
      .eq("id", invoice_id)
      .single();

    if (invoiceError || !invoice) {
      console.error("[record-manual-invoice-payment] Invoice not found:", invoiceError);
      return new Response(
        JSON.stringify({ error: "Invoice not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Verify the user owns this merchant
    const { data: merchant, error: merchantError } = await supabase
      .from("merchants")
      .select("id, user_id, business_name")
      .eq("id", invoice.merchant_id)
      .single();

    if (merchantError || !merchant || merchant.user_id !== user.id) {
      console.error("[record-manual-invoice-payment] Unauthorized merchant access");
      return new Response(
        JSON.stringify({ error: "Unauthorized to record payment for this invoice" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Insert the payment record
    const { data: paymentRecord, error: paymentError } = await supabase
      .from("invoice_payments")
      .insert({
        invoice_id,
        amount,
        payment_method,
        payment_date,
        reference_number: reference_number || null,
        notes: notes || null,
        status: "completed",
        recorded_by: user.id,
      })
      .select()
      .single();

    if (paymentError) {
      console.error("[record-manual-invoice-payment] Failed to insert payment:", paymentError);
      return new Response(
        JSON.stringify({ error: "Failed to record payment" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log(`[record-manual-invoice-payment] Payment recorded:`, paymentRecord.id);

    // Look up the pet owner by client_email to link the transaction
    // Try case-insensitive search first
    const { data: petOwnerProfile } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .ilike("email", invoice.client_email)
      .maybeSingle();

    let matchedUserId: string | null = null;
    
    // Only link to a registered customer who already has a relationship with
    // this business (prior booking or transaction). The invoice email is
    // merchant-editable, so it alone must not attach records to an account.
    let hasRelationship = false;
    if (petOwnerProfile) {
      const [{ count: bookingCount }, { count: txCount }] = await Promise.all([
        supabase.from("service_bookings").select("id", { count: "exact", head: true })
          .eq("merchant_id", invoice.merchant_id).eq("user_id", petOwnerProfile.id),
        supabase.from("transactions").select("id", { count: "exact", head: true })
          .eq("merchant_id", invoice.merchant_id).eq("user_id", petOwnerProfile.id),
      ]);
      hasRelationship = (bookingCount ?? 0) > 0 || (txCount ?? 0) > 0;
    }

    if (petOwnerProfile && hasRelationship) {
      matchedUserId = petOwnerProfile.id;
      console.log(`[record-manual-invoice-payment] Found pet owner: ${petOwnerProfile.id} (${petOwnerProfile.email})`);
    } else {
      console.log(`[record-manual-invoice-payment] No matching user profile found for invoice client`);
    }

    // ALWAYS create a transaction record for merchant dashboard visibility
    // If no user found, user_id will be null (allowed for manual payments)
    const { data: transaction, error: transactionError } = await supabase
      .from("transactions")
      .insert({
        user_id: matchedUserId, // Can be null for unregistered clients
        merchant_id: invoice.merchant_id,
        amount: amount,
        rewards_earned: 0, // NO REWARDS for off-platform payments
        cashback_earned: 0, // NO CASHBACK for off-platform payments
        description: `Invoice #${invoice.invoice_number} - ${payment_method.replace(/_/g, ' ')} payment${!matchedUserId ? ` (${invoice.client_name})` : ''}`,
        status: "completed",
        stripe_amount: 0, // No Stripe involved
        pawbucks_used: 0, // No PawBucks involved
        application_fee: 0, // No platform fee for off-platform payments
        payment_method: payment_method, // Store the actual payment method
      })
      .select()
      .single();

    let transactionCreated = false;
    let transactionId: string | null = null;

    if (transactionError) {
      console.error("[record-manual-invoice-payment] Failed to create transaction:", transactionError);
      // Don't fail the payment recording, just log the issue
    } else {
      transactionCreated = true;
      transactionId = transaction.id;
      console.log(`[record-manual-invoice-payment] Transaction created: ${transaction.id} (user_id: ${matchedUserId || 'null - unregistered client'})`);
    }

    // Check if invoice is now fully paid and send merchant notification
    const { data: updatedInvoice } = await supabase
      .from("invoices")
      .select("status, amount_paid, amount_due, total")
      .eq("id", invoice_id)
      .single();

    if (updatedInvoice && (updatedInvoice.status === 'paid' || updatedInvoice.amount_due <= 0)) {
      console.log(`[record-manual-invoice-payment] Invoice is now fully paid, sending merchant notification`);
      
      // Get merchant details for notification
      const { data: merchantProfile } = await supabase
        .from("profiles")
        .select("email, full_name")
        .eq("id", merchant.user_id)
        .single();

      // In-app notification for merchant (drives bell, history, and push relay)
      try {
        const { error: merchantNotifErr } = await supabase.from("notifications").insert({
          user_id: merchant.user_id,
          title: "New Payment Received",
          message: `${invoice.client_name || "A customer"} paid $${amount.toFixed(2)} for Invoice #${invoice.invoice_number} (${payment_method.replace(/_/g, " ")}).`,
          category: "transactional",
          link_url: transactionId ? `/merchant/transactions?transaction=${encodeURIComponent(transactionId)}` : "/merchant/invoicing",
        });
        if (merchantNotifErr) console.error("[record-manual-invoice-payment] Merchant in-app notification insert failed:", merchantNotifErr.message);
      } catch (e) {
        console.error("[record-manual-invoice-payment] Merchant in-app notification error:", e);
      }

      // In-app confirmation for the customer, if they have an account
      if (matchedUserId) {
        try {
          const { error: customerNotifErr } = await supabase.from("notifications").insert({
            user_id: matchedUserId,
            title: "Payment confirmed",
            message: `Your payment of $${amount.toFixed(2)} for Invoice #${invoice.invoice_number} was recorded.`,
            category: "transactional",
            link_url: "/wallet",
          });
          if (customerNotifErr) console.error("[record-manual-invoice-payment] Customer in-app notification insert failed:", customerNotifErr.message);
        } catch (e) {
          console.error("[record-manual-invoice-payment] Customer in-app notification error:", e);
        }
      }

      if (merchantProfile?.email) {
        // Format payment method for display
        const formattedPaymentMethod = payment_method.replace(/_/g, ' ');
        
        try {
          // Call the send-invoice-paid-notification function
          const notificationPayload = {
            merchantEmail: merchantProfile.email,
            merchantName: merchant.business_name || merchantProfile.full_name || "Merchant",
            invoiceNumber: invoice.invoice_number,
            invoiceTitle: invoice.description || undefined,
            clientName: invoice.client_name,
            clientEmail: invoice.client_email,
            amountPaid: amount,
            tipAmount: 0,
            pawbucksUsed: 0,
            paymentMethod: 'manual' as const,
            paymentMethodDetail: formattedPaymentMethod, // Include the specific manual method
            paymentDate: payment_date,
            invoiceTotal: invoice.total,
            amountDue: 0,
            invoiceId: invoice_id,
          };

          const notificationResponse = await fetch(
            `${supabaseUrl}/functions/v1/send-invoice-paid-notification`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${supabaseServiceKey}`,
                'x-internal-secret': Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '',
              },
              body: JSON.stringify(notificationPayload),
            }
          );

          if (notificationResponse.ok) {
            console.log(`[record-manual-invoice-payment] ✅ Merchant notification sent successfully`);
          } else {
            const errorText = await notificationResponse.text();
            console.error(`[record-manual-invoice-payment] Failed to send merchant notification:`, errorText);
          }
        } catch (notifyError) {
          console.error(`[record-manual-invoice-payment] Error sending merchant notification:`, notifyError);
          // Don't fail the payment recording for notification errors
        }
      }
    }

    // Log activity
    await supabase.from("invoice_activity").insert({
      invoice_id,
      action: "payment_recorded",
      description: `Manual payment of $${amount.toFixed(2)} via ${payment_method.replace(/_/g, ' ')}`,
      performed_by: user.id,
      metadata: {
        payment_id: paymentRecord.id,
        transaction_id: transactionId,
        payment_method,
        reference_number,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        payment_id: paymentRecord.id,
        transaction_id: transactionId,
        transaction_created: transactionCreated,
        message: transactionCreated 
          ? "Payment recorded and transaction created for pet owner visibility"
          : "Payment recorded (no matching pet owner profile found)",
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    console.error("[record-manual-invoice-payment] Error:", errorMessage);
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
