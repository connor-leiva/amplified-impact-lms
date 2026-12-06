-- D-289: the pre-checkout page in front of every Payment Link. Additive only: one new nullable column and its index on
-- `sms_form_consents` (0055). No existing column, constraint or row changes, and nothing is dropped.
--
-- `stripe_session_id`: the Checkout Session a pre-checkout row led to, set once by the webhook from the session's
-- `pck_` reference, for every product the page sells. A cart's session also sets `order_id` (as since D-288); a $37
-- skill's makes a skill purchase, not an order, and is found from here through `skill_purchases.stripe_session_id`.
ALTER TABLE "sms_form_consents" ADD COLUMN "stripe_session_id" text;
--> statement-breakpoint
CREATE INDEX "sms_form_consents_stripe_session_idx" ON "sms_form_consents" USING btree ("stripe_session_id");
