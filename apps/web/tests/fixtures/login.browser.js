(() => {
  const originalFetch = window.fetch.bind(window);
  const audit = window.__loginAudit = {
    requests: [],
    holdLogin: false,
    holdProfile: false,
  };

  const json = (data, status = 200) => new Response(JSON.stringify(
    status >= 400
      ? { ok: false, error: { code: "TEST.FAILURE", message: String(data) } }
      : { ok: true, data, meta: { requestId: "login-synthetic", timestamp: new Date().toISOString() } },
  ), {
    status,
    headers: { "content-type": "application/json" },
  });

  const waitForRelease = async (flag) => {
    while (audit[flag]) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  window.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    audit.requests.push({ path: url.pathname, method: request.method });

    if (url.pathname.endsWith("/auth/web/password/login")) {
      await waitForRelease("holdLogin");
      return json({
        tokenType: "Bearer",
        expiresInSec: 900,
        refreshExpiresInSec: 2592000,
        session: {
          sessionId: "synthetic-session",
          userId: "synthetic-user",
          app: "web",
          roles: ["web_user"],
          expiresAtMs: Date.now() + 3_600_000,
        },
      });
    }

    if (url.pathname.endsWith("/rpc/user/profile")) {
      await waitForRelease("holdProfile");
      return json({
        id: "synthetic-user",
        displayName: "Synthetic QA",
      });
    }

    if (url.pathname.endsWith("/rpc/chat/conversations")) {
      return json({ conversations: [], nextCursor: null });
    }

    return originalFetch(input, init);
  };
})();
