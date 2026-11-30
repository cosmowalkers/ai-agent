// Cloudflare Pages advanced mode. Next remains a static export; only /api/*
// needs a runtime. Keep this file in out/ when deploying the Pages project.
const DEFAULT_API_ORIGIN = "https://api-production.mengpangyu.workers.dev";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const path = url.pathname.slice(4);
    if (!(
      path.startsWith("/auth/web/") ||
      path.startsWith("/rpc/") ||
      path === "/health"
    )) {
      return new Response("Not found", { status: 404 });
    }
    const api = new URL(env.API_BASE_URL || DEFAULT_API_ORIGIN);
    if (api.protocol !== "https:")
      return new Response("Invalid API configuration", { status: 503 });
    api.pathname = path;
    api.search = url.search;
    const headers = new Headers(request.headers);
    headers.delete("host");
    // Site cookies unrelated to API auth never leave the web origin.
    const authCookies = (headers.get("cookie") || "")
      .split(";")
      .map((part) => part.trim())
      .filter((part) => /^cow_web_(access|refresh)=/.test(part))
      .join("; ");
    if (authCookies) headers.set("cookie", authCookies);
    else headers.delete("cookie");
    try {
      const upstreamRequest = new Request(api, request);
      const upstream = await fetch(
        new Request(upstreamRequest, {
          headers,
          redirect: "manual",
        }),
      );
      if (upstream.status >= 300 && upstream.status < 400) {
        return new Response("Unexpected API redirect", { status: 502 });
      }
      const response = new Response(upstream.body, upstream);
      response.headers.set("Cache-Control", "no-store, no-transform");
      return response;
    } catch {
      return new Response("API unavailable", { status: 502 });
    }
  },
};
