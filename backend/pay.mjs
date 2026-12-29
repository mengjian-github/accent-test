// Stripe fulfillment shared by /api/pay/webhook (direct, signature verified
// here) and /api/pay/relay (signature verified by lib/shipsite-relay.mjs).
// fulfillStripeEvent receives an ALREADY VERIFIED event and never checks
// Stripe-Signature or OWNER_RELAY_SECRET itself. Sales are paused on this
// site (publicSalesAllowed: false): no checkout is started, but a buyer who
// paid before the pause, or through any path that reaches the webhook, is
// still fulfilled by these rules.

const encoder = new TextEncoder();

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Verify a Stripe-Signature header (t=...,v1=...) against the raw body. */
export async function verifyStripeSignature(request, rawBody, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (typeof secret !== "string" || !secret) return false;
  const header = request.headers.get("stripe-signature") || "";
  const parts = Object.fromEntries(
    header.split(",").map((piece) => {
      const eq = piece.indexOf("=");
      return eq < 0 ? ["", ""] : [piece.slice(0, eq).trim(), piece.slice(eq + 1).trim()];
    }),
  );
  const ts = Number(parts.t);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > 300) return false;
  if (!parts.v1 || typeof parts.v1 !== "string") return false;
  const expected = await hmacHex(secret, `${ts}.${rawBody}`);
  if (expected.length !== parts.v1.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ parts.v1.charCodeAt(i);
  return diff === 0;
}

async function seenBefore(env, eventId) {
  for (const table of ["shipsite_pay_events", "shipsite_relay_events"]) {
    try {
      const row = await env.DB.prepare(`SELECT event_id FROM ${table} WHERE event_id=?`).bind(eventId).first();
      if (row) return true;
    } catch { /* table not created yet */ }
  }
  return false;
}

async function recordEvent(env, eventId, eventType) {
  const now = Date.now();
  for (const table of ["shipsite_pay_events", "shipsite_relay_events"]) {
    try {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO ${table} (event_id, event_type, processed_at_ms) VALUES (?,?,?)`,
      ).bind(eventId, eventType, now).run();
    } catch { /* relay ledger column layout is the platform's */ }
  }
}

function orderOfSession(session, projectId) {
  const metadata = session.metadata && typeof session.metadata === "object" ? session.metadata : {};
  if (metadata.shipsite_project_id !== projectId) return null;
  const orderId = metadata.order_id || session.client_reference_id || `stripe_${session.id}`;
  const email =
    (typeof session.customer_email === "string" && session.customer_email) ||
    (session.customer_details && session.customer_details.email) || null;
  return {
    order_id: String(orderId).slice(0, 128),
    provider_session_id: session.id,
    provider_payment_intent: typeof session.payment_intent === "string" ? session.payment_intent : null,
    provider_subscription_id: typeof session.subscription === "string" ? session.subscription : null,
    tier_id: metadata.shipsite_tier_id || null,
    price_id: Array.isArray(session.line_items?.data) && session.line_items.data[0]?.price?.id
      ? session.line_items.data[0].price.id
      : (typeof session.metadata?.price_id === "string" ? session.metadata.price_id : null),
    period: session.mode === "subscription" ? "subscription" : "one_time",
    currency: typeof session.currency === "string" ? session.currency : null,
    amount_total: Number.isFinite(session.amount_total) ? session.amount_total : null,
    amount_usd: session.currency === "usd" && Number.isFinite(session.amount_total) ? session.amount_total / 100 : null,
    livemode: session.livemode === true || session.livemode === 1 ? 1 : 0,
    buyer_email: email,
    metadata: JSON.stringify(metadata),
  };
}

/** Fulfill one verified Stripe event. Resolves {received:true} only after the
 * DB writes commit; throws on failure; resolves {received:true, ...} with an
 * explanation for events this project must not act on. */
export async function fulfillStripeEvent(event, env) {
  const projectId = typeof env.SHIPSITE_PROJECT_ID === "string" ? env.SHIPSITE_PROJECT_ID : "";
  if (!env.DB) throw new Error("pay_db_missing");
  if (!event || typeof event.id !== "string" || !/^evt_[A-Za-z0-9]+$/.test(event.id)) return { received: true, ignored: "event_id_invalid" };
  if (await seenBefore(env, event.id)) return { received: true, deduped: true };
  const type = typeof event.type === "string" ? event.type : "";
  const obj = event.data && event.data.object ? event.data.object : {};

  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    const order = orderOfSession(obj, projectId);
    if (!order) return { received: true, ignored: "project_mismatch" };
    if (obj.payment_status !== "paid") {
      // An unpaid session stays pending; async_payment_succeeded retells it.
      await upsertOrder(env, order, "pending");
      await recordEvent(env, event.id, type);
      return { received: true, pending: true };
    }
    await upsertOrder(env, order, "paid");
    await grantEntitlement(env, order);
    await recordEvent(env, event.id, type);
    return { received: true, granted: order.order_id };
  }

  if (type === "charge.refunded") {
    // A Stripe charge object does not carry the checkout session's metadata,
    // so the order itself (payment_intent / order hint) proves the match: the
    // shipsite_pay_orders row only exists for this project's checkouts.
    const metadata = obj.metadata && typeof obj.metadata === "object" ? obj.metadata : {};
    const refundId = Array.isArray(obj.refunds?.data) && obj.refunds.data[0]?.id ? obj.refunds.data[0].id : null;
    const full = Number.isFinite(obj.amount_refunded) && Number.isFinite(obj.amount) && obj.amount_refunded >= obj.amount;
    await refundOrder(env, {
      payment_intent: typeof obj.payment_intent === "string" ? obj.payment_intent : null,
      order_hint: metadata.order_id || null,
      refund_id: refundId,
      full,
    });
    await recordEvent(env, event.id, type);
    return { received: true, refunded: full ? "full" : "partial" };
  }

  if (type === "customer.subscription.deleted") {
    const metadata = obj.metadata && typeof obj.metadata === "object" ? obj.metadata : {};
    if (metadata.shipsite_project_id !== projectId) return { received: true, ignored: "project_mismatch" };
    await revokeBySubscription(env, typeof obj.id === "string" ? obj.id : null);
    await recordEvent(env, event.id, type);
    return { received: true, revoked: true };
  }

  // Unrelated notification: acknowledge without side effects.
  return { received: true, ignored: "unhandled_type" };
}

async function upsertOrder(env, order, status) {
  const now = Date.now();
  const existing = await env.DB.prepare("SELECT order_id, status FROM shipsite_pay_orders WHERE order_id=?")
    .bind(order.order_id).first();
  if (!existing) {
    await env.DB.prepare(
      `INSERT INTO shipsite_pay_orders (order_id, provider, provider_session_id, provider_payment_intent,
        provider_subscription_id, status, tier_id, price_id, period, amount_usd, currency, amount_total,
        livemode, buyer_email, metadata, created_at_ms, updated_at_ms)
       VALUES (?,'stripe',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      order.order_id, order.provider_session_id, order.provider_payment_intent, order.provider_subscription_id,
      status, order.tier_id, order.price_id, order.period, order.amount_usd, order.currency, order.amount_total,
      order.livemode, order.buyer_email, order.metadata, now, now,
    ).run();
    return;
  }
  if (existing.status === "refunded") return; // a refund is never undone by a late paid event
  await env.DB.prepare(
    `UPDATE shipsite_pay_orders SET status=?, tier_id=COALESCE(?, tier_id), buyer_email=COALESCE(?, buyer_email),
      provider_payment_intent=COALESCE(?, provider_payment_intent), provider_subscription_id=COALESCE(?, provider_subscription_id),
      updated_at_ms=? WHERE order_id=?`,
  ).bind(
    status, order.tier_id, order.buyer_email, order.provider_payment_intent, order.provider_subscription_id, now, order.order_id,
  ).run();
}

async function grantEntitlement(env, order) {
  await env.DB.prepare(
    `INSERT OR IGNORE INTO shipsite_entitlements (id, order_id, buyer_email, tier_id, granted_at_ms)
     VALUES (?,?,?,?,?)`,
  ).bind(`ent_${order.order_id}`, order.order_id, order.buyer_email, order.tier_id, Date.now()).run();
}

async function refundOrder(env, { payment_intent, order_hint, refund_id, full }) {
  const now = Date.now();
  const order = order_hint
    ? await env.DB.prepare("SELECT order_id FROM shipsite_pay_orders WHERE order_id=?").bind(order_hint).first()
    : payment_intent
      ? await env.DB.prepare("SELECT order_id FROM shipsite_pay_orders WHERE provider_payment_intent=?").bind(payment_intent).first()
      : null;
  if (!order) return;
  await env.DB.prepare("UPDATE shipsite_pay_orders SET provider_refund_id=COALESCE(?, provider_refund_id), updated_at_ms=? WHERE order_id=?")
    .bind(refund_id, now, order.order_id).run();
  if (!full) return;
  await env.DB.prepare("UPDATE shipsite_pay_orders SET status='refunded', updated_at_ms=? WHERE order_id=?")
    .bind(now, order.order_id).run();
  await env.DB.prepare(
    "UPDATE shipsite_entitlements SET revoked_at_ms=? WHERE order_id=? AND revoked_at_ms IS NULL",
  ).bind(now, order.order_id).run();
}

async function revokeBySubscription(env, subscriptionId) {
  if (!subscriptionId) return;
  const now = Date.now();
  const order = await env.DB.prepare("SELECT order_id FROM shipsite_pay_orders WHERE provider_subscription_id=?")
    .bind(subscriptionId).first();
  if (!order) return;
  await env.DB.prepare("UPDATE shipsite_pay_orders SET status='canceled', updated_at_ms=? WHERE order_id=?")
    .bind(now, order.order_id).run();
  await env.DB.prepare(
    "UPDATE shipsite_entitlements SET revoked_at_ms=? WHERE order_id=? AND revoked_at_ms IS NULL",
  ).bind(now, order.order_id).run();
}

/** POST /api/pay/webhook: verify STRIPE_WEBHOOK_SECRET, then fulfill. */
export async function handlePayWebhook(request, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let rawBody;
  try {
    rawBody = await request.text();
  } catch {
    return json({ error: "body_unreadable" }, 400);
  }
  const secret = typeof env.STRIPE_WEBHOOK_SECRET === "string" ? env.STRIPE_WEBHOOK_SECRET : "";
  if (!secret) return json({ error: "webhook_not_configured" }, 503);
  const ok = await verifyStripeSignature(request, rawBody, secret);
  if (!ok) return json({ error: "signature_invalid" }, 400);
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return json({ error: "payload_invalid" }, 400);
  }
  try {
    const outcome = await fulfillStripeEvent(event, env);
    return json(outcome && typeof outcome === "object" ? outcome : { received: true });
  } catch (err) {
    console.error("stripe_fulfillment_failed", err && err.message);
    return json({ error: "fulfillment_failed" }, 500);
  }
}
