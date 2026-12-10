import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

// First-party auth bridge for the existing SODFA Neon project.
const SODFA_AUTH_HOSTS = new Set([
  "sodfa-dashbord-y1wn.vercel.app",
  "sodfa-dashbord-y1wn-git-fix-ios-auth-hossam-zahwos-projects.vercel.app",
]);
const SODFA_AUTH_UPSTREAM =
  "https://ep-bold-heart-b9ktjsoe.neonauth.c-7.eu-central-1.aws.neon.tech/neondb/auth";
const AUTH_PREFIX = "/api/sodfa-auth";
const AUTH_ROUTES: Record<string, string> = {
  "/sign-in/email": "POST",
  "/sign-out": "POST",
  "/get-session": "GET",
  "/token": "GET",
  "/request-password-reset": "POST",
  "/forget-password": "POST",
  "/reset-password": "POST",
};
const AUTH_COOKIE = /^(?:__Secure-|__Host-)?(?:neon-auth|better-auth)\.[^=;\s]+=/;

function authError(status: number, message: string) {
  return Response.json({ message }, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

async function proxySodfaAuth(request: Request, url: URL): Promise<Response> {
  if (url.protocol !== "https:" || !SODFA_AUTH_HOSTS.has(url.hostname)) {
    return authError(404, "Not found");
  }
  const path = url.pathname.slice(AUTH_PREFIX.length);
  if (!Object.hasOwn(AUTH_ROUTES, path)) return authError(404, "Not found");
  if (AUTH_ROUTES[path] !== request.method) return authError(405, "Method not allowed");

  // Do not turn the proxy into a CSRF bypass. Preserve the real browser origin.
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if ((origin && origin !== url.origin) ||
      (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") ||
      (request.method === "POST" && origin !== url.origin)) {
    return authError(403, "Invalid origin");
  }

  const headers = new Headers();
  for (const name of ["accept", "accept-language", "content-type", "user-agent",
    "authorization", "x-neon-auth-client", "x-neon-auth", "x-better-auth"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set("origin", url.origin);
  const forwardedIp = request.headers.get("x-vercel-forwarded-for");
  if (forwardedIp) headers.set("x-forwarded-for", forwardedIp);
  const cookies = (request.headers.get("cookie") ?? "").split(";")
    .map((cookie) => cookie.trim()).filter((cookie) => AUTH_COOKIE.test(cookie));
  if (cookies.length) headers.set("cookie", cookies.join("; "));

  try {
    let body: ArrayBuffer | undefined;
    if (request.method === "POST" && request.body) {
      if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
        return authError(415, "JSON required");
      }
      if (Number(request.headers.get("content-length") ?? 0) > 65536) {
        return authError(413, "Request too large");
      }
      body = await request.arrayBuffer();
      if (body.byteLength > 65536) return authError(413, "Request too large");
    }
    const upstream = await fetch(SODFA_AUTH_UPSTREAM + path + url.search, {
      method: request.method, headers, body, redirect: "manual",
      cache: "no-store", signal: AbortSignal.timeout(20000),
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return authError(502, "Unexpected authentication redirect");
    }
    const result = new Headers({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    for (const name of ["content-type", "set-auth-jwt", "set-auth-token", "retry-after"]) {
      const value = upstream.headers.get(name);
      if (value) result.set(name, value);
    }
    // Preserve signed values, expiry and HttpOnly; remove cross-site attributes
    // and use a host-only, Secure, first-party cookie on the app.
    for (const cookie of upstream.headers.getSetCookie()) {
      if (!AUTH_COOKIE.test(cookie)) continue;
      const parts = cookie.split(";").map((part) => part.trim());
      const attrs = parts.slice(1).filter((attr) =>
        !/^(?:domain|path|samesite|partitioned|secure)(?:=|$)/i.test(attr));
      result.append("set-cookie", [parts[0], ...attrs, "Path=/", "Secure", "SameSite=Lax"].join("; "));
    }
    return new Response(upstream.body, { status: upstream.status, headers: result });
  } catch {
    return authError(503, "Authentication service temporarily unavailable");
  }
}

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (url.pathname === AUTH_PREFIX || url.pathname.startsWith(AUTH_PREFIX + "/")) {
        return await proxySodfaAuth(request, url);
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
