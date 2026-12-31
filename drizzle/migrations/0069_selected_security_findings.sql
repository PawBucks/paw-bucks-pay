-- New businesses always start unapproved.
DROP POLICY IF EXISTS "Merchants can insert their own info" ON public.merchants;
CREATE POLICY "Merchants can insert their own info" ON public.merchants FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND approval_status = 'pending'::public.approval_status
  AND approved_at IS NULL AND approved_by IS NULL
  AND NOT COALESCE(is_sponsored, false) AND sponsored_until IS NULL
);

-- Brand campaign join requests: merchants create pending, or cancel pending. Decisions run in the RPC.
DROP POLICY IF EXISTS "Merchants cancel own pending requests" ON public.brand_campaign_join_requests;
CREATE POLICY "Merchants cancel own pending requests" ON public.brand_campaign_join_requests FOR UPDATE TO authenticated
USING (public.user_owns_merchant(merchant_id) AND status = 'pending')
WITH CHECK (public.user_owns_merchant(merchant_id) AND status = 'cancelled');
DROP POLICY IF EXISTS "Merchants create own join requests" ON public.brand_campaign_join_requests;
CREATE POLICY "Merchants create own join requests" ON public.brand_campaign_join_requests FOR INSERT TO authenticated
WITH CHECK (
  public.user_owns_merchant(merchant_id) AND requested_by = auth.uid()
  AND status = 'pending' AND responded_at IS NULL AND responded_by IS NULL AND response_message IS NULL
);
REVOKE UPDATE ON public.brand_campaign_join_requests FROM anon, authenticated;
GRANT UPDATE (status) ON public.brand_campaign_join_requests TO authenticated;

-- Accountant notes: the expense must belong to the inviting business.
DROP POLICY IF EXISTS "Accountants can add notes to assigned expenses" ON public.accountant_expense_notes;
CREATE POLICY "Accountants can add notes to assigned expenses" ON public.accountant_expense_notes FOR INSERT TO authenticated
WITH CHECK (public.current_user_email_confirmed() AND EXISTS (
  SELECT 1 FROM public.accountant_invitations ai
  JOIN public.merchant_tax_expenses e ON e.merchant_id = ai.merchant_id
  WHERE ai.id = accountant_expense_notes.invitation_id AND e.id = accountant_expense_notes.expense_id
    AND ai.accountant_email = public.get_current_user_email() AND ai.status = 'accepted' AND ai.expires_at > now()
));
DROP POLICY IF EXISTS "Accountants can update their own notes" ON public.accountant_expense_notes;
CREATE POLICY "Accountants can update their own notes" ON public.accountant_expense_notes FOR UPDATE TO authenticated
USING (public.current_user_email_confirmed() AND invitation_id IN (
  SELECT ai.id FROM public.accountant_invitations ai
  WHERE ai.accountant_email = public.get_current_user_email() AND ai.status = 'accepted' AND ai.expires_at > now()
))
WITH CHECK (public.current_user_email_confirmed() AND EXISTS (
  SELECT 1 FROM public.accountant_invitations ai
  JOIN public.merchant_tax_expenses e ON e.merchant_id = ai.merchant_id
  WHERE ai.id = accountant_expense_notes.invitation_id AND e.id = accountant_expense_notes.expense_id
    AND ai.accountant_email = public.get_current_user_email() AND ai.status = 'accepted' AND ai.expires_at > now()
));

-- Promotion product links follow the parent promotion's visibility.
DROP POLICY IF EXISTS "Everyone can view promotion items" ON public.badge_promotion_items;
CREATE POLICY "Everyone can view items of live promotions" ON public.badge_promotion_items FOR SELECT TO anon, authenticated
USING (EXISTS (
  SELECT 1 FROM public.badge_promotions p
  WHERE p.id = badge_promotion_items.promotion_id AND p.is_active
    AND (p.start_date IS NULL OR p.start_date <= now())
    AND (p.end_date IS NULL OR p.end_date > now())
));

-- Shared access stops while either side is banned.
CREATE OR REPLACE FUNCTION public.is_shared_member_of(owner_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM shared_account_members
    WHERE member_id = auth.uid() AND owner_id = owner_user_id AND status = 'accepted'
  ) AND NOT public.is_user_banned(auth.uid())
    AND NOT EXISTS (SELECT 1 FROM profiles WHERE id = owner_user_id AND is_banned)
$function$;

-- Ticket owners cannot post as support.
DROP POLICY IF EXISTS "Users can create replies on own tickets" ON public.support_ticket_replies;
CREATE POLICY "Users can create replies on own tickets" ON public.support_ticket_replies FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id AND is_admin_reply = false AND EXISTS (
  SELECT 1 FROM public.support_tickets t WHERE t.id = support_ticket_replies.ticket_id AND t.user_id = auth.uid()
));

-- Invoice history is server-written: it proves who an invoice was actually emailed to.
DROP POLICY IF EXISTS "Merchants can insert activity to their invoices" ON public.invoice_activity;
REVOKE INSERT, UPDATE, DELETE ON public.invoice_activity FROM anon, authenticated;

-- Stock: remember what was really deducted, restore exactly that.
ALTER TABLE public.merchant_pos_sale_items ADD COLUMN IF NOT EXISTS stock_deducted integer;
COMMENT ON COLUMN public.merchant_pos_sale_items.stock_deducted IS 'Units actually removed from stock; NULL on lines saved before this was tracked.';
ALTER TABLE public.transaction_items ADD COLUMN IF NOT EXISTS stock_deducted integer;
COMMENT ON COLUMN public.transaction_items.stock_deducted IS 'Units actually removed from stock; NULL on lines saved before this was tracked.';

CREATE OR REPLACE FUNCTION public.complete_pos_sale(_merchant_id uuid, _items jsonb, _payment_method text, _discount numeric DEFAULT 0, _tax_rate numeric DEFAULT 0, _customer_name text DEFAULT NULL::text, _note text DEFAULT NULL::text, _tip numeric DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _sale_id uuid; _sub numeric := 0; _row jsonb; _item record; _qty int; _taken int; _disc numeric; _tax numeric; _t numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM merchants WHERE id = _merchant_id AND user_id = auth.uid()) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 THEN RAISE EXCEPTION 'Ticket is empty'; END IF;
  IF _tax_rate < 0 OR _tax_rate > 25 THEN RAISE EXCEPTION 'Invalid tax rate'; END IF;
  _t := round(coalesce(_tip,0), 2);
  IF _t < 0 OR _t > 10000 THEN RAISE EXCEPTION 'Invalid tip'; END IF;
  INSERT INTO merchant_pos_sales(merchant_id, created_by, subtotal, discount, tax_rate, tax, total, tip, payment_method, customer_name, note, status, paid_at)
  VALUES (_merchant_id, auth.uid(), 0, 0, _tax_rate, 0, 0, _t, _payment_method, left(_customer_name,200), left(_note,1000),
    CASE WHEN _payment_method = 'pawbucks_card' THEN 'awaiting_payment' ELSE 'completed' END,
    CASE WHEN _payment_method = 'pawbucks_card' THEN NULL ELSE now() END)
  RETURNING id INTO _sale_id;
  FOR _row IN SELECT * FROM jsonb_array_elements(_items) LOOP
    _qty := (_row->>'quantity')::int;
    IF _qty IS NULL OR _qty < 1 OR _qty > 9999 THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
    SELECT * INTO _item FROM merchant_pos_items WHERE id = (_row->>'item_id')::uuid AND merchant_id = _merchant_id AND is_active FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item not found'; END IF;
    _taken := CASE WHEN _item.stock_quantity IS NULL THEN 0 ELSE least(greatest(_item.stock_quantity, 0), _qty) END;
    INSERT INTO merchant_pos_sale_items(sale_id, item_id, name, unit_price, quantity, line_total, stock_deducted)
    VALUES (_sale_id, _item.id, _item.name, _item.price, _qty, round(_item.price * _qty, 2), _taken);
    _sub := _sub + round(_item.price * _qty, 2);
    IF _taken > 0 THEN
      UPDATE merchant_pos_items SET stock_quantity = stock_quantity - _taken, updated_at = now() WHERE id = _item.id;
    END IF;
  END LOOP;
  _disc := least(greatest(coalesce(_discount,0),0), _sub);
  _tax := round((_sub - _disc) * _tax_rate / 100, 2);
  UPDATE merchant_pos_sales SET subtotal = _sub, discount = _disc, tax = _tax, total = _sub - _disc + _tax + _t WHERE id = _sale_id;
  IF _payment_method = 'pawbucks_card' AND (_sub - _disc + _tax + _t) < 0.5 THEN RAISE EXCEPTION 'Card payments must be at least $0.50'; END IF;
  RETURN _sale_id;
END $function$;

CREATE OR REPLACE FUNCTION public.cancel_pos_sale(_sale_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _s record;
BEGIN
  SELECT s.* INTO _s FROM merchant_pos_sales s JOIN merchants m ON m.id = s.merchant_id WHERE s.id = _sale_id AND m.user_id = auth.uid() FOR UPDATE OF s;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF _s.status <> 'awaiting_payment' THEN RAISE EXCEPTION 'Only unpaid sales can be cancelled'; END IF;
  UPDATE merchant_pos_items i SET stock_quantity = i.stock_quantity + li.qty, updated_at = now()
  FROM (
    SELECT item_id, SUM(COALESCE(stock_deducted, quantity))::int AS qty
    FROM merchant_pos_sale_items
    WHERE sale_id = _sale_id AND item_id IS NOT NULL
    GROUP BY item_id
  ) li
  WHERE li.item_id = i.id AND i.stock_quantity IS NOT NULL AND li.qty > 0;
  UPDATE merchant_pos_sales SET status = 'cancelled' WHERE id = _sale_id;
END $function$;

CREATE OR REPLACE FUNCTION public.tg_transaction_items_decrement_inventory()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_stock integer;
BEGIN
  IF NEW.source_type = 'pet_store_item' AND NEW.source_id IS NOT NULL AND NEW.inventory_decremented = false THEN
    SELECT stock_quantity INTO v_stock FROM public.pet_store_items
    WHERE id = NEW.source_id AND stock_quantity IS NOT NULL FOR UPDATE;
    IF FOUND THEN
      NEW.stock_deducted := LEAST(GREATEST(v_stock, 0), GREATEST(NEW.quantity::int, 0));
      UPDATE public.pet_store_items SET stock_quantity = GREATEST(v_stock, 0) - NEW.stock_deducted WHERE id = NEW.source_id;
      NEW.inventory_decremented := true;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.restore_transaction_inventory(p_transaction_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  WITH released AS (
    UPDATE public.transaction_items
    SET inventory_decremented = false
    WHERE transaction_id = p_transaction_id
      AND source_type = 'pet_store_item'
      AND source_id IS NOT NULL
      AND inventory_decremented = true
    RETURNING source_id, COALESCE(stock_deducted, quantity::int) AS qty
  ), totals AS (
    SELECT source_id, SUM(qty)::int AS qty FROM released GROUP BY source_id
  )
  UPDATE public.pet_store_items psi
  SET stock_quantity = psi.stock_quantity + t.qty
  FROM totals t
  WHERE psi.id = t.source_id AND psi.stock_quantity IS NOT NULL;
END;
$function$;

-- One welcome fund and one promotion spot per person, claimed together.
CREATE OR REPLACE FUNCTION public.issue_welcome_pet_fund(p_user_id uuid, p_referred_by uuid, p_cluster_id uuid)
 RETURNS TABLE(ledger_id uuid, series_tier text, created boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE v_id uuid; v_tier text := 'standard';
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('welcome_pet_fund:' || p_user_id::text, 0));
  SELECT l.id, l.series_tier INTO v_id, v_tier FROM pet_fund_ledgers l WHERE l.user_id = p_user_id;
  IF FOUND THEN
    RETURN QUERY SELECT v_id, v_tier, false;
    RETURN;
  END IF;
  v_tier := 'standard';
  IF p_cluster_id IS NOT NULL THEN
    v_tier := COALESCE(public.claim_pet_fund_spot(p_cluster_id), 'standard');
  END IF;
  v_id := public.initialize_pet_fund(p_user_id, p_referred_by, v_tier, p_cluster_id);
  RETURN QUERY SELECT v_id, v_tier, true;
END;
$function$;
REVOKE ALL ON FUNCTION public.issue_welcome_pet_fund(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_welcome_pet_fund(uuid, uuid, uuid) TO service_role;