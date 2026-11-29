const REFRESH_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 14;

export interface RefreshTokenRecord {
  id: string;
  sessionId: string;
  jtiHash: string;
  issuedAtMs: number;
  expiresAtMs: number;
}

export interface RefreshTokenStore {
  insert(record: RefreshTokenRecord): Promise<void>;
}

async function sha256Hex(value: string) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);

  return Array.from(new Uint8Array(digest))
    .map((item) => item.toString(16).padStart(2, "0"))
    .join("");
}

function generateRefreshToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));

  return Array.from(bytes)
    .map((item) => item.toString(16).padStart(2, "0"))
    .join("");
}

export async function issueRefreshToken(
  sessionId: string,
  store: RefreshTokenStore,
  nowMs = Date.now(),
) {
  const token = generateRefreshToken();
  const tokenHash = await sha256Hex(token);
  const expiresAtMs = nowMs + REFRESH_TOKEN_TTL_MS;

  await store.insert({
    id: crypto.randomUUID(),
    sessionId,
    jtiHash: tokenHash,
    issuedAtMs: nowMs,
    expiresAtMs,
  });

  return token;
}
