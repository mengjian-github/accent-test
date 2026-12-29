// Site fallback auth handlers, used only when lib/shipsite-auth.mjs returns
// null (no broker pair bound). They read and write the same standard tables
// the platform module uses (shipsite_sessions, shipsite_auth_identities,
// shipsite_auth_attempts), so a session created before or after binding stays
// valid, and removing the broker secrets rolls back to this direct flow.
//
// Without a configured Google client (GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET)
// sign-in is unavailable on this site: browser navigation is redirected back
// to /?sign_in=sign_in_unavailable, fetch gets a 409 JSON body.

const SESSION_COOKIE = "shipsite_session";
const HINT_COOKIE = "shipsite_session_hint";
const SESSION_TTL_SEC = 30 * 24 * 3600;
const encoder = new TextEncoder();

function json(body, status = 200, headers = {}) {
  const out = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  for (const [k, v] of Object.entries(headers)) out.set(k, v);
  return new Response(JSON.stringify(body), { status, headers: out });
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomToken(bytes = 32) {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  let binary = "";
  for (const byte of raw) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomHex(bytes = 16) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function readCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const piece of raw.split(";")) {
    const eq = piece.indexOf("=");
    if (eq < 0) continue;
    if (piece.slice(0, eq).trim() !== name) continue;
    const value = piece.slice(eq + 1).trim();
    try { return decodeURIComponent(value); } catch { return value; }
  }
  return null;
}

function wantsJson(request) {
  const mode = (request.headers.get("sec-fetch-mode") || "").toLowerCase();
  if (mode === "navigate" || mode === "nested-navigate") return false;
  const accept = (request.headers.get("accept") || "").toLowerCase();
  return accept.includes("application/json") && !accept.includes("text/html");
}

function clearCookieHeaders(request) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return [
    `${SESSION_COOKIE}=; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=0`,
    `${HINT_COOKIE}=; Path=/${secure}; Max-Age=0`,
  ];
}

function googleConfigured(env) {
  return typeof env.GOOGLE_CLIENT_ID === "string" && env.GOOGLE_CLIENT_ID.length > 0
    && typeof env.GOOGLE_CLIENT_SECRET === "string" && env.GOOGLE_CLIENT_SECRET.length > 0;
}

function unavailableResponse(request) {
  if (wantsJson(request)) return json({ sign_in_ready: false, email_link_ready: false, error: "google_auth_not_configured" }, 409);
  const target = new URL("/?sign_in=sign_in_unavailable", request.url);
  return new Response(null, { status: 302, headers: { Location: target.toString(), "Cache-Control": "no-store" } });
}

async function sessionRow(env, request) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  try {
    const row = await env.DB.prepare(
      "SELECT id, token_hash, user_sub, user_email, expires_at FROM shipsite_sessions WHERE token_hash=?",
    ).bind(tokenHash).first();
    if (!row) return null;
    const expires = new Date(row.expires_at);
    if (!(expires instanceof Date) || Number.isNaN(expires.getTime()) || expires.getTime() <= Date.now()) return null;
    return row;
  } catch {
    return null;
  }
}

async function profileFor(env, row) {
  const profile = { email: row.user_email || "", name: "", picture: "" };
  const name = row.user_email ? String(row.user_email).split("@")[0] : "";
  if (name) profile.name = name;
  for (const table of ["shipsite_auth_identities", "shipsite_bridge_identities"]) {
    try {
      const identity = await env.DB.prepare("SELECT name, picture, email FROM " + table + " WHERE user_sub=?")
        .bind(row.user_sub).first();
      if (identity) {
        if (identity.name) profile.name = identity.name;
        if (identity.picture) profile.picture = identity.picture;
        if (!profile.email && identity.email) profile.email = identity.email;
        break;
      }
    } catch { /* table not created yet */ }
  }
  return profile;
}

async function planFor(env, row) {
  try {
    const entitlement = await env.DB.prepare(
      `SELECT e.tier_id, e.order_id, o.provider_subscription_id FROM shipsite_entitlements e
       LEFT JOIN shipsite_pay_orders o ON o.order_id = e.order_id
       WHERE e.buyer_email=? AND e.revoked_at_ms IS NULL AND o.status='paid'
       ORDER BY e.granted_at_ms DESC LIMIT 1`,
    ).bind(row.user_email || "").first();
    if (!entitlement) return { plan: "free", subscription: false };
    return {
      plan: entitlement.tier_id || "free",
      subscription: Boolean(entitlement.provider_subscription_id),
    };
  } catch {
    return { plan: "free", subscription: false };
  }
}

/** Preserve the previous user_sub for a Google-verified email, like the
 * platform module does, so existing orders and entitlements carry over. */
async function legacyUserSub(env, email) {
  for (const table of ["shipsite_users", "site_end_users", "users"]) {
    try {
      const cols = await env.DB.prepare(`PRAGMA table_info(${table})`).all();
      const names = (cols.results || []).map((c) => String(c.name || ""));
      const emailCol = ["email", "user_email", "primary_email"].find((c) => names.includes(c));
      const keyCol = ["user_sub", "sub", "google_sub"].find((c) => names.includes(c));
      if (!emailCol || !keyCol) continue;
      const legacy = await env.DB.prepare(`SELECT ${keyCol} AS k FROM ${table} WHERE LOWER(${emailCol})=LOWER(?) LIMIT 1`)
        .bind(email).first();
      if (legacy && typeof legacy.k === "string" && legacy.k) return legacy.k;
    } catch { continue; }
  }
  return null;
}

function safeDestination(raw, origin) {
  if (typeof raw !== "string" || !raw || raw.length > 2048 || /[\u0000-\u001f\u007f\\]/.test(raw)) return origin + "/";
  try {
    const url = raw.startsWith("/") && !raw.startsWith("//") ? new URL(raw, origin) : new URL(raw);
    if (url.origin !== origin || url.protocol !== "https:") return origin + "/";
    return url.toString();
  } catch {
    return origin + "/";
  }
}

async function createSession(env, request, identity) {
  const now = Date.now();
  const userSub = (await legacyUserSub(env, identity.email)) || identity.sub;
  await env.DB.prepare(
    `INSERT INTO shipsite_auth_identities (sub, email, user_sub, name, picture, created_at_ms, updated_at_ms)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(sub) DO UPDATE SET email=excluded.email, user_sub=excluded.user_sub,
       name=excluded.name, picture=excluded.picture, updated_at_ms=excluded.updated_at_ms`,
  ).bind(identity.sub, identity.email, userSub, identity.name || null, identity.picture || null, now, now).run();
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(now + SESSION_TTL_SEC * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO shipsite_sessions (id, token_hash, user_sub, user_email, expires_at) VALUES (?,?,?,?,?)",
  ).bind(randomHex(12), tokenHash, userSub, identity.email, expiresAt).run();
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return {
    token,
    cookies: [
      `${SESSION_COOKIE}=${token}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=${SESSION_TTL_SEC}`,
      `${HINT_COOKIE}=1; Path=/${secure}; Max-Age=${SESSION_TTL_SEC}`,
    ],
  };
}

export async function handleAuthFallback(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/auth/config") {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    if (!googleConfigured(env)) return unavailableResponse(request);
    return json({ sign_in_ready: true, email_link_ready: false, provider: "google" });
  }

  if (path === "/api/auth/me") {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    const row = await sessionRow(env, request);
    if (!row) return json({ signedIn: false }, 401);
    const [profile, paid] = await Promise.all([profileFor(env, row), planFor(env, row)]);
    return json({
      signedIn: true,
      user: { email: profile.email, name: profile.name, picture: profile.picture },
      plan: paid.plan,
      subscription: paid.subscription,
    });
  }

  if (path === "/api/auth/logout") {
    if (request.method !== "POST" && request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    const token = readCookie(request, SESSION_COOKIE);
    if (token && env.DB) {
      try {
        const tokenHash = await sha256Hex(token);
        await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token_hash=?").bind(tokenHash).run();
      } catch { /* table not created yet */ }
    }
    const cookies = clearCookieHeaders(request);
    if (wantsJson(request)) {
      const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
      for (const cookie of cookies) headers.append("Set-Cookie", cookie);
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
    }
    const target = new URL("/", url.origin);
    const headers = new Headers({ Location: target.toString(), "Cache-Control": "no-store" });
    for (const cookie of cookies) headers.append("Set-Cookie", cookie);
    return new Response(null, { status: 303, headers });
  }

  if (path === "/api/auth/google/start" || path === "/api/auth/google/callback") {
    if (!googleConfigured(env)) return unavailableResponse(request);
    if (path === "/api/auth/google/start") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
      const state = randomHex(16);
      const returnTo = safeDestination(url.searchParams.get("return_to"), url.origin);
      await env.DB.prepare(
        "INSERT INTO shipsite_auth_attempts (state_hash, proof_hash, return_to, expires_at_ms) VALUES (?,?,?,?)",
      ).bind(await sha256Hex(state), "direct", returnTo, Date.now() + 600_000).run();
      const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authorize.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
      authorize.searchParams.set("redirect_uri", new URL("/api/auth/google/callback", url.origin).toString());
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("scope", "openid email profile");
      authorize.searchParams.set("state", state);
      authorize.searchParams.set("prompt", "select_account");
      return new Response(null, { status: 302, headers: { Location: authorize.toString(), "Cache-Control": "no-store" } });
    }
    // callback: a failed callback must never create a session.
    const error = url.searchParams.get("error");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (error || !code || !state) {
      return new Response(null, { status: 302, headers: { Location: new URL("/?sign_in=sign_in_failed", url.origin).toString(), "Cache-Control": "no-store" } });
    }
    const attempt = await env.DB.prepare(
      "SELECT return_to, expires_at_ms FROM shipsite_auth_attempts WHERE state_hash=? AND used_at_ms IS NULL",
    ).bind(await sha256Hex(state)).first();
    if (!attempt || Number(attempt.expires_at_ms) <= Date.now()) {
      return new Response(null, { status: 302, headers: { Location: new URL("/?sign_in=sign_in_failed", url.origin).toString(), "Cache-Control": "no-store" } });
    }
    await env.DB.prepare("UPDATE shipsite_auth_attempts SET used_at_ms=? WHERE state_hash=?")
      .bind(Date.now(), await sha256Hex(state)).run();
    const redirectUri = new URL("/api/auth/google/callback", url.origin).toString();
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri, grant_type: "authorization_code",
      }).toString(),
    });
    if (!tokenRes.ok) {
      return new Response(null, { status: 302, headers: { Location: new URL("/?sign_in=sign_in_failed", url.origin).toString(), "Cache-Control": "no-store" } });
    }
    const tokens = await tokenRes.json();
    const userinfoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (!userinfoRes.ok) {
      return new Response(null, { status: 302, headers: { Location: new URL("/?sign_in=sign_in_failed", url.origin).toString(), "Cache-Control": "no-store" } });
    }
    const userinfo = await userinfoRes.json();
    if (typeof userinfo.email !== "string" || typeof userinfo.sub !== "string" || userinfo.email_verified === false) {
      return new Response(null, { status: 302, headers: { Location: new URL("/?sign_in=sign_in_failed", url.origin).toString(), "Cache-Control": "no-store" } });
    }
    const session = await createSession(env, request, {
      sub: userinfo.sub, email: userinfo.email, name: userinfo.name, picture: userinfo.picture,
    });
    const headers = new Headers({
      Location: safeDestination(attempt.return_to, url.origin),
      "Cache-Control": "no-store",
    });
    for (const cookie of session.cookies) headers.append("Set-Cookie", cookie);
    return new Response(null, { status: 303, headers });
  }

  return null;
}
