-- Visitor sessions (standard layout shared with lib/shipsite-auth.mjs) and
-- payment fulfillment state. Applied to preview and production D1.
CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  user_email TEXT,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipsite_sessions_token_hash ON shipsite_sessions (token_hash);

-- Processed provider events: dedupe by Stripe event id across /api/pay/webhook
-- and /api/pay/relay (shipsite_relay_events is the relay's own ledger).
CREATE TABLE IF NOT EXISTS shipsite_pay_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT,
  processed_at_ms INTEGER NOT NULL
);

-- One opaque row per checkout, bound to project, tier, amount and buyer.
CREATE TABLE IF NOT EXISTS shipsite_pay_orders (
  order_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'stripe',
  provider_session_id TEXT,
  provider_payment_intent TEXT,
  provider_subscription_id TEXT,
  provider_refund_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  tier_id TEXT,
  price_id TEXT,
  period TEXT,
  amount_usd REAL,
  currency TEXT,
  amount_total INTEGER,
  livemode INTEGER NOT NULL DEFAULT 0,
  buyer_email TEXT,
  metadata TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER
);
CREATE INDEX IF NOT EXISTS idx_shipsite_pay_orders_session ON shipsite_pay_orders (provider_session_id);
CREATE INDEX IF NOT EXISTS idx_shipsite_pay_orders_intent ON shipsite_pay_orders (provider_payment_intent);

-- Entitlements: one row per paid order (unique order_id makes the grant
-- idempotent across duplicate callbacks); revoked_at_ms marks a refund.
CREATE TABLE IF NOT EXISTS shipsite_entitlements (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE,
  buyer_email TEXT,
  tier_id TEXT,
  granted_at_ms INTEGER NOT NULL,
  revoked_at_ms INTEGER
);
