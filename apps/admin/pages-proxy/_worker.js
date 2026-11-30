const DEFAULT_RUNTIME_ORIGIN =
  "https://ai-agent-admin-runtime.mengpangyu.workers.dev";

export default {
  async fetch(request, env) {
    const publicUrl = new URL(request.url);
    const runtimeUrl = new URL(env.ADMIN_RUNTIME_ORIGIN || DEFAULT_RUNTIME_ORIGIN);
    if (runtimeUrl.protocol !== "https:") {
      return new Response("Invalid Admin runtime configuration", { status: 503 });
    }
    runtimeUrl.pathname = publicUrl.pathname;
    runtimeUrl.search = publicUrl.search;
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.set("x-forwarded-host", publicUrl.host);
    headers.set("x-forwarded-proto", publicUrl.protocol.slice(0, -1));

    try {
      const upstream = await fetch(
        new Request(new Request(runtimeUrl, request), {
          headers,
          redirect: "manual",
        }),
      );
      const response = new Response(upstream.body, upstream);
      if (response.headers.has("set-cookie")) {
        response.headers.set("cache-control", "private, no-store");
      }
      const location = response.headers.get("location");
      if (location) {
        const target = new URL(location, runtimeUrl);
        if (target.origin === runtimeUrl.origin) {
          target.host = publicUrl.host;
          response.headers.set("location", target.toString());
        }
      }
      return response;
    } catch {
      return new Response("Admin temporarily unavailable", { status: 502 });
    }
  },
};
