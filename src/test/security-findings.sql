-- Database security regression. Run as a privileged session; everything rolls back.
BEGIN;
DO $t$
DECLARE
  m record; other record; camp uuid; req uuid; pos uuid; sale uuid; n int; store uuid; tx uuid;
  stranger uuid; inv uuid; exp_ok uuid; exp_bad uuid; ticket uuid; badge uuid; promo uuid; item uuid;
  clus uuid; used0 int; r record; mail text;
BEGIN
  SELECT id, user_id INTO m FROM merchants ORDER BY created_at LIMIT 1;
  SELECT id, user_id INTO other FROM merchants WHERE user_id <> m.user_id ORDER BY created_at LIMIT 1;
  SELECT p.id INTO stranger FROM profiles p JOIN auth.users u ON u.id = p.id
   WHERE u.email_confirmed_at IS NOT NULL AND NOT coalesce(p.is_banned,false)
     AND NOT EXISTS (SELECT 1 FROM merchants x WHERE x.user_id = p.id)
     AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = p.id AND ur.role IN ('admin','superadmin'))
     AND NOT EXISTS (SELECT 1 FROM shared_account_members s WHERE s.member_id = p.id)
     AND NOT EXISTS (SELECT 1 FROM pet_fund_ledgers l WHERE l.user_id = p.id) LIMIT 1;
  IF stranger IS NULL OR other.id IS NULL THEN RAISE EXCEPTION 'fixtures missing'; END IF;
  SELECT email INTO mail FROM auth.users WHERE id = stranger;

  INSERT INTO accountant_invitations(merchant_id, accountant_email, access_token, status) VALUES (m.id, mail, 'test-' || gen_random_uuid(), 'accepted') RETURNING id INTO inv;
  INSERT INTO merchant_tax_expenses(merchant_id, category, amount, description, expense_date, tax_year) VALUES (m.id, 'other', 1, 't', current_date, 2026) RETURNING id INTO exp_ok;
  INSERT INTO merchant_tax_expenses(merchant_id, category, amount, description, expense_date, tax_year) VALUES (other.id, 'other', 1, 't', current_date, 2026) RETURNING id INTO exp_bad;
  INSERT INTO support_tickets(user_id, ticket_number, subject, description) VALUES (stranger, '', 's', 'd') RETURNING id INTO ticket;
  INSERT INTO merchant_pos_items(merchant_id, name, price, stock_quantity, is_active) VALUES (m.id, 'Test', 5, 1, true) RETURNING id INTO pos;
  INSERT INTO pet_store_items(name, category, price, stock_quantity, merchant_id, is_active) VALUES ('Test', 'toys', 5, 1, m.id, false) RETURNING id INTO store;
  SELECT id INTO badge FROM guilt_badge_definitions LIMIT 1;
  INSERT INTO badge_promotions(badge_id, name, discount_percentage, is_active) VALUES (badge, 'hidden', 10, false) RETURNING id INTO promo;
  INSERT INTO badge_promotion_items(promotion_id, item_id) VALUES (promo, store);

  -- Stock: two lines of one, one in stock, cancel gives back one.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', m.user_id, 'role', 'authenticated')::text, true);
  sale := complete_pos_sale(m.id, jsonb_build_array(jsonb_build_object('item_id',pos,'quantity',1), jsonb_build_object('item_id',pos,'quantity',1)), 'pawbucks_card');
  PERFORM cancel_pos_sale(sale);
  SELECT stock_quantity INTO n FROM merchant_pos_items WHERE id = pos;
  IF n <> 1 THEN RAISE EXCEPTION 'POS stock inflated to %', n; END IF;

  SELECT id INTO tx FROM transactions LIMIT 1;
  INSERT INTO transaction_items(transaction_id, merchant_id, source_type, source_id, name, quantity, unit_price)
    VALUES (tx, m.id, 'pet_store_item', store, 'Test', 1, 5), (tx, m.id, 'pet_store_item', store, 'Test', 1, 5);
  SELECT stock_quantity INTO n FROM pet_store_items WHERE id = store;
  IF n <> 0 THEN RAISE EXCEPTION 'store stock not taken'; END IF;
  UPDATE transaction_items SET inventory_decremented = false WHERE transaction_id = tx AND source_id <> store;
  PERFORM restore_transaction_inventory(tx); PERFORM restore_transaction_inventory(tx);
  SELECT stock_quantity INTO n FROM pet_store_items WHERE id = store;
  IF n <> 1 THEN RAISE EXCEPTION 'store stock inflated to %', n; END IF;

  -- Welcome fund: a second call neither creates nor claims.
  INSERT INTO launch_clusters(name, is_active) VALUES ('test', true) RETURNING id INTO clus;
  SELECT * INTO r FROM issue_welcome_pet_fund(stranger, NULL, clus);
  IF NOT r.created OR r.series_tier <> 'series_a' THEN RAISE EXCEPTION 'fund not created'; END IF;
  SELECT * INTO r FROM issue_welcome_pet_fund(stranger, NULL, clus);
  SELECT series_a_used INTO used0 FROM launch_clusters WHERE id = clus;
  IF r.created OR used0 <> 1 THEN RAISE EXCEPTION 'spot claimed twice'; END IF;
  IF has_function_privilege('authenticated','public.issue_welcome_pet_fund(uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'fund callable by clients'; END IF;

  -- Join requests.
  SELECT id INTO camp FROM brand_campaigns LIMIT 1;
  IF camp IS NOT NULL THEN
    INSERT INTO brand_campaign_join_requests(campaign_id, merchant_id, requested_by) VALUES (camp, m.id, m.user_id)
      ON CONFLICT (campaign_id, merchant_id) DO UPDATE SET status='pending' RETURNING id INTO req;
    SET LOCAL ROLE authenticated;
    BEGIN UPDATE brand_campaign_join_requests SET status='approved' WHERE id = req; RAISE EXCEPTION 'self approval allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN UPDATE brand_campaign_join_requests SET responded_at=now() WHERE id = req; RAISE EXCEPTION 'response editable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    UPDATE brand_campaign_join_requests SET status='cancelled' WHERE id = req; GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN RAISE EXCEPTION 'cancel broken'; END IF;
    RESET ROLE;
  ELSE RAISE NOTICE 'no campaign: join request step skipped'; END IF;

  -- Stranger: accountant, ticket owner, new business.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated', 'email', mail)::text, true);
  SET LOCAL ROLE authenticated;
  INSERT INTO accountant_expense_notes(invitation_id, expense_id, note) VALUES (inv, exp_ok, 'ok');
  BEGIN INSERT INTO accountant_expense_notes(invitation_id, expense_id, note) VALUES (inv, exp_bad, 'x'); RAISE EXCEPTION 'foreign expense note allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  INSERT INTO support_ticket_replies(ticket_id, user_id, is_admin_reply, message) VALUES (ticket, stranger, false, 'ok');
  BEGIN INSERT INTO support_ticket_replies(ticket_id, user_id, is_admin_reply, message) VALUES (ticket, stranger, true, 'x'); RAISE EXCEPTION 'forged support reply allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO merchants(user_id, business_name, business_type, storefront_slug, approval_status) VALUES (stranger, 'x', 'grooming', 'test-x-sec', 'approved'); RAISE EXCEPTION 'self approved business allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN INSERT INTO invoice_activity(invoice_id, action) SELECT gen_random_uuid(), 'sent'; RAISE EXCEPTION 'invoice history writable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SELECT count(*) INTO n FROM badge_promotion_items WHERE promotion_id = promo;
  IF n <> 0 THEN RAISE EXCEPTION 'hidden promotion visible'; END IF;
  INSERT INTO merchants(user_id, business_name, business_type, storefront_slug) VALUES (stranger, 'Pending test', 'grooming', 'test-pending-sec');
  RESET ROLE;
  UPDATE badge_promotions SET is_active = true WHERE id = promo;
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM badge_promotion_items WHERE promotion_id = promo;
  IF n <> 1 THEN RAISE EXCEPTION 'live promotion hidden'; END IF;
  RESET ROLE;

  -- Shared access follows the owner's ban.
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO shared_account_members(owner_id, member_id, member_email, status) VALUES (m.user_id, stranger, mail, 'accepted');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  IF NOT is_shared_member_of(m.user_id) THEN RAISE EXCEPTION 'shared access broken'; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE profiles SET is_banned = true WHERE id = m.user_id;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', stranger, 'role', 'authenticated')::text, true);
  IF is_shared_member_of(m.user_id) THEN RAISE EXCEPTION 'banned owner still shared'; END IF;
END $t$;
SELECT 'security findings regression passed' AS result;
ROLLBACK;
