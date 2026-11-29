import {
  clearClientSession,
  readClientSession,
  saveClientSession,
} from "@/auth/client-session";

export const tokenStore = {
  getAccessToken() {
    return readClientSession()?.accessToken ?? null;
  },
  setAccessToken(token: string | null) {
    const session = readClientSession();
    if (token && session) saveClientSession({ ...session, accessToken: token });
  },
  clear() {
    clearClientSession();
  },
};
