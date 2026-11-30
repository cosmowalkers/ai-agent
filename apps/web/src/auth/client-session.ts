import type { WebPasswordLoginResponse } from "@repo/contracts";

const sessionChangedEventName = "web-client-session-changed";

export type StoredWebSession = Pick<WebPasswordLoginResponse, "session">;

let currentSession: StoredWebSession | null = null;

function notifySessionChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(sessionChangedEventName));
  }
}

export function readClientSession(): StoredWebSession | null {
  return currentSession;
}

export function saveClientSessionMetadata(
  session: WebPasswordLoginResponse["session"],
) {
  currentSession = { session };
  notifySessionChanged();
}

export function clearClientSession() {
  currentSession = null;
  notifySessionChanged();
}

export function subscribeClientSession(listener: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(sessionChangedEventName, listener);
  return () => window.removeEventListener(sessionChangedEventName, listener);
}
