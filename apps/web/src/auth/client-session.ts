import type {
  WebPasswordLoginResponse,
  WebTokenRefreshResponse,
} from "@repo/contracts";

const storageKey = "web:client-session";
const sessionChangedEventName = "web-client-session-changed";

export type StoredWebSession = Pick<
  WebPasswordLoginResponse,
  "accessToken" | "refreshToken" | "session"
>;

let currentSession: StoredWebSession | null = null;

function canUseStorage() {
  return typeof window !== "undefined" && Boolean(window.localStorage);
}

function notifySessionChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(sessionChangedEventName));
  }
}

export function readClientSession(): StoredWebSession | null {
  if (currentSession) return currentSession;
  if (!canUseStorage()) return null;

  const rawValue = window.localStorage.getItem(storageKey);
  if (!rawValue) return null;

  try {
    currentSession = JSON.parse(rawValue) as StoredWebSession;
    return currentSession;
  } catch {
    window.localStorage.removeItem(storageKey);
    return null;
  }
}

export function saveClientSession(
  input: Pick<
    WebPasswordLoginResponse,
    "accessToken" | "refreshToken" | "session"
  >,
) {
  currentSession = {
    accessToken: input.accessToken,
    refreshToken: input.refreshToken,
    session: input.session,
  };

  if (canUseStorage()) {
    window.localStorage.setItem(storageKey, JSON.stringify(currentSession));
  }
  notifySessionChanged();
}

export function saveClientRefreshSession(
  input: Pick<
    WebTokenRefreshResponse,
    "accessToken" | "refreshToken" | "session"
  >,
) {
  saveClientSession(input);
}

export function clearClientSession() {
  currentSession = null;
  if (canUseStorage()) {
    window.localStorage.removeItem(storageKey);
  }
  notifySessionChanged();
}

export function subscribeClientSession(listener: () => void) {
  if (typeof window === "undefined") return () => {};

  const handleChange = () => listener();
  window.addEventListener(sessionChangedEventName, handleChange);
  window.addEventListener("storage", handleChange);

  return () => {
    window.removeEventListener(sessionChangedEventName, handleChange);
    window.removeEventListener("storage", handleChange);
  };
}
