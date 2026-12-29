// Site /api routes: auth fallbacks, payment status/plan/checkout gates.
// Mounted after the platform auth and relay modules, before static fallback.

import { handleAuthFallback } from "./auth.mjs";
import { handlePayWebhook } from "./pay.mjs";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

/** GET /api/pay/status: the pricing contract keeps this site's first version
 * free, no checkout; publicSalesAllowed is false in lib/site-config.json. */
function payStatus(env) {
  const liveSecret = typeof env.STRIPE_SECRET_KEY === "string" && env.STRIPE_SECRET_KEY.startsWith("sk_live_");
  const testSecret = typeof env.STRIPE_SECRET_KEY === "string" && env.STRIPE_SECRET_KEY.startsWith("sk_test_");
  return {
    keysBound: liveSecret || testSecret,
    mode: liveSecret ? "live" : testSecret ? "test" : "setup",
    ready: false,
    salesClosed: true,
    project: typeof env.SHIPSITE_PROJECT_ID === "string" ? env.SHIPSITE_PROJECT_ID : null,
    products: [],
  };
}

async function payPlan(request, env) {
  const row = await sessionForPlan(request, env);
  if (!row) return json({ plan: "free", subscription: false, purchaseable: false, salesClosed: true });
  try {
    const entitlement = await env.DB.prepare(
      `SELECT e.tier_id, e.order_id, o.provider_subscription_id FROM shipsite_entitlements e
       LEFT JOIN shipsite_pay_orders o ON o.order_id = e.order_id
       WHERE e.buyer_email=? AND e.revoked_at_ms IS NULL AND o.status='paid'
       ORDER BY e.granted_at_ms DESC LIMIT 1`,
    ).bind(row.user_email || "").first();
    if (!entitlement) return json({ plan: "free", subscription: false, purchaseable: false, salesClosed: true });
    return json({
      plan: entitlement.tier_id || "free",
      subscription: Boolean(entitlement.provider_subscription_id),
      order_id: entitlement.order_id,
      purchaseable: false,
      salesClosed: true,
    });
  } catch {
    return json({ plan: "free", subscription: false, purchaseable: false, salesClosed: true });
  }
}

async function sessionForPlan(request, env) {
  const raw = request.headers.get("cookie") || "";
  for (const piece of raw.split(";")) {
    const eq = piece.indexOf("=");
    if (eq < 0) continue;
    if (piece.slice(0, eq).trim() !== "shipsite_session") continue;
    const token = piece.slice(eq + 1).trim();
    if (!token) return null;
    try {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      const tokenHash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      const row = await env.DB.prepare(
        "SELECT user_email FROM shipsite_sessions WHERE token_hash=? AND expires_at > ?",
      ).bind(tokenHash, new Date().toISOString()).first();
      return row || null;
    } catch {
      return null;
    }
  }
  return null;
}

export async function handleApi(request, env) {
  const path = new URL(request.url).pathname;

  // Sales are paused: no checkout or portal is ever started.
  if (path === "/api/pay/checkout" || path === "/api/pay/portal") {
    return json({ error: "sales_closed", purchaseable: false }, 403);
  }
  if (path === "/api/pay/status") return json(payStatus(env));
  if (path === "/api/pay/plan") return payPlan(request, env);
  if (path === "/api/pay/webhook") return handlePayWebhook(request, env);
  if (path === "/api/pay/relay") return null; // owned by lib/shipsite-relay.mjs

  if (path === "/api/auth/config" || path === "/api/auth/me" || path === "/api/auth/logout" ||
      path === "/api/auth/google/start" || path === "/api/auth/google/callback") {
    const response = await handleAuthFallback(request, env);
    if (response) {
      const headers = new Headers(response.headers);
      headers.set("Cache-Control", "no-store");
      headers.set("X-Content-Type-Options", "nosniff");
      return new Response(response.body, { status: response.status, headers });
    }
  }
  return null;
}
