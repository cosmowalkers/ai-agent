"use client";

import type { ChatLlmConfig } from "@repo/contracts";

const storageKey = "web:local-llm-config";
const localLlmConfigChangedEventName = "web-local-llm-config-changed";

export type LocalLlmConfig = {
  enabled: boolean;
  providerName?: string;
  baseURL: string;
  apiKey: string;
  model: string;
  wireApi?: ChatLlmConfig["wireApi"];
  reasoningEffort?: ChatLlmConfig["reasoningEffort"];
};

export type EnabledLocalLlmConfig = Omit<LocalLlmConfig, "enabled">;

function getLocalStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function notifyLocalLlmConfigChanged() {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(new Event(localLlmConfigChangedEventName));
}

function normalizeConfig(input: LocalLlmConfig): LocalLlmConfig {
  return {
    enabled: input.enabled,
    providerName: input.providerName?.trim() || "OpenAI Compatible",
    baseURL: input.baseURL.trim().replace(/\/+$/, ""),
    model: input.model.trim(),
    apiKey: input.apiKey.trim(),
    wireApi: input.wireApi ?? "chat_completions",
    reasoningEffort: input.reasoningEffort,
  };
}

function isLocalLlmConfig(value: unknown): value is LocalLlmConfig {
  if (!value || typeof value !== "object") {
    return false;
  }

  const config = value as Partial<LocalLlmConfig>;

  return (
    typeof config.enabled === "boolean" &&
    (typeof config.providerName === "string" ||
      typeof config.providerName === "undefined") &&
    typeof config.baseURL === "string" &&
    config.baseURL.trim().length > 0 &&
    typeof config.apiKey === "string" &&
    config.apiKey.trim().length > 0 &&
    typeof config.model === "string" &&
    config.model.trim().length > 0 &&
    (config.wireApi === undefined || ["chat_completions", "responses"].includes(config.wireApi)) &&
    (config.reasoningEffort === undefined || ["none", "minimal", "low", "medium", "high", "xhigh"].includes(config.reasoningEffort))
  );
}

export function readLocalLlmConfig(): LocalLlmConfig | null {
  const storage = getLocalStorage();

  if (!storage) {
    return null;
  }

  let rawValue: string | null;

  try {
    rawValue = storage.getItem(storageKey);
  } catch {
    return null;
  }

  if (!rawValue) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(rawValue);

    if (!isLocalLlmConfig(parsed)) {
      storage.removeItem(storageKey);
      return null;
    }

    return normalizeConfig(parsed);
  } catch {
    try {
      storage.removeItem(storageKey);
    } catch {
      // Storage can be unavailable in private browsing contexts.
    }

    return null;
  }
}

export function readEnabledLocalLlmConfig(): EnabledLocalLlmConfig | null {
  const config = readLocalLlmConfig();

  if (!config?.enabled) {
    return null;
  }

  return {
    providerName: config.providerName,
    baseURL: config.baseURL,
    model: config.model,
    apiKey: config.apiKey,
    wireApi: config.wireApi,
    reasoningEffort: config.reasoningEffort,
  };
}

export function saveLocalLlmConfig(input: LocalLlmConfig) {
  const storage = getLocalStorage();

  if (!storage) {
    return false;
  }

  const normalizedConfig = normalizeConfig(input);

  try {
    storage.setItem(storageKey, JSON.stringify(normalizedConfig));
  } catch {
    return false;
  }

  notifyLocalLlmConfigChanged();
  return true;
}

export function clearLocalLlmConfig() {
  const storage = getLocalStorage();

  if (!storage) {
    return false;
  }

  try {
    storage.removeItem(storageKey);
  } catch {
    return false;
  }

  notifyLocalLlmConfigChanged();
  return true;
}

export { localLlmConfigChangedEventName };
