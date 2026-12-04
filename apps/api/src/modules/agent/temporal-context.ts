export const DEFAULT_TIME_ZONE = "Asia/Shanghai";

export type TemporalContext = {
  timeZone: string;
  nowIso: string;
  today: string;
  tomorrow: string;
  yesterday: string;
  todayLabel: string;
  tomorrowLabel: string;
  weekday: string;
  weatherAvailable: false;
};

type TemporalMessage = {
  role: "user" | "assistant";
  content: string;
};

function dateParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
  };
}

function dateKey(date: Date, timeZone: string) {
  const parts = dateParts(date, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function shiftDateKey(key: string, days: number) {
  const [year = 0, month = 1, day = 1] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function dateLabel(key: string) {
  const [year = 0, month = 1, day = 1] = key.split("-").map(Number);
  return `${year}年${month}月${day}日`;
}

function weekdayLabel(key: string) {
  const [year = 0, month = 1, day = 1] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("zh-CN", {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function buildTemporalContext(
  nowMs = Date.now(),
  timeZone = DEFAULT_TIME_ZONE,
): TemporalContext {
  const now = new Date(nowMs);
  const today = dateKey(now, timeZone);
  const tomorrow = shiftDateKey(today, 1);
  const yesterday = shiftDateKey(today, -1);
  return {
    timeZone,
    nowIso: now.toISOString(),
    today,
    tomorrow,
    yesterday,
    todayLabel: dateLabel(today),
    tomorrowLabel: dateLabel(tomorrow),
    weekday: weekdayLabel(today),
    weatherAvailable: false,
  };
}

function resolveRelativeDate(
  value: string,
  temporal: TemporalContext,
) {
  if (value === "今天") return temporal.today;
  if (value === "明天") return temporal.tomorrow;
  if (value === "昨天") return temporal.yesterday;
  return null;
}

function extractDate(value: string, temporal: TemporalContext) {
  const relative = resolveRelativeDate(value, temporal);
  if (relative) return relative;
  const explicit = /^(\d{4})年(\d{1,2})月(\d{1,2})日?$/u.exec(value);
  if (!explicit) return null;
  const [, year, month, day] = explicit;
  if (!year || !month || !day) return null;
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

/**
 * Extract only high-confidence facts whose speaker is the current user.
 * This prevents "我的生日" from being reassigned to the companion.
 */
export function extractUserTemporalFacts(
  messages: TemporalMessage[],
  temporal: TemporalContext,
) {
  const facts: string[] = [];
  for (const message of messages.filter((item) => item.role === "user")) {
    const text = message.content.replace(/\s+/gu, " ").trim();
    const birthday =
      /(?:我的生日|我生日)\s*(?:是|在)?\s*(今天|明天|昨天|\d{4}年\d{1,2}月\d{1,2}日?)/u.exec(text) ??
      /(今天|明天|昨天|\d{4}年\d{1,2}月\d{1,2}日?)\s*(?:是|为)?\s*(?:我的生日|我生日)/u.exec(text);
    if (birthday) {
      const value = extractDate(
        birthday[1] ?? birthday[2] ?? "",
        temporal,
      );
      if (value) facts.push(`当前用户（爸爸）的生日是 ${value}。`);
    }
  }
  return Array.from(new Set(facts));
}
