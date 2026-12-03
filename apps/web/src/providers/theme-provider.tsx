"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/src/components/ui/tooltip";

type Theme = "system" | "light" | "dark";
const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void }>({
  theme: "system", setTheme: () => {},
});

// One short crossfade per flip. The attribute is removed again afterwards so
// the ordinary hover transitions are never overridden outside the fade window.
let themeCrossfadeTimer: number | undefined;
function startThemeCrossfade() {
  const root = document.documentElement;
  root.dataset.themeAnim = "true";
  window.clearTimeout(themeCrossfadeTimer);
  themeCrossfadeTimer = window.setTimeout(() => { delete root.dataset.themeAnim; }, 260);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, updateTheme] = useState<Theme>("system");
  useEffect(() => {
    const saved = document.documentElement.dataset.theme;
    if (saved === "light" || saved === "dark") updateTheme(saved);
    const sync = (event: StorageEvent) => {
      if (event.key !== "cow:theme") return;
      const next = event.newValue === "light" || event.newValue === "dark" ? event.newValue : "system";
      updateTheme(next);
      startThemeCrossfade();
      document.documentElement.dataset.theme = next;
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  function setTheme(next: Theme) {
    updateTheme(next);
    startThemeCrossfade();
    document.documentElement.dataset.theme = next;
    try { window.localStorage.setItem("cow:theme", next); } catch { /* Still applies for this visit. */ }
  }
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}

export function ThemeToggle() {
  const { theme, setTheme } = useContext(ThemeContext);
  const next = theme === "system" ? "light" : theme === "light" ? "dark" : "system";
  const label = theme === "system" ? "跟随系统" : theme === "light" ? "浅色" : "深色";
  const Icon = theme === "system" ? Monitor : theme === "light" ? Sun : Moon;
  const hint = `当前${label}，切换为${next === "system" ? "跟随系统" : next === "light" ? "浅色" : "深色"}`;
  return <Tooltip><TooltipTrigger asChild>
    <button type="button" className="icon-button"
      aria-label={`主题：${label}，点击切换`} onClick={() => setTheme(next)}><Icon size={18} /></button>
  </TooltipTrigger><TooltipContent side="bottom">{hint}</TooltipContent></Tooltip>;
}

export function ThemeSelector() {
  const { theme, setTheme } = useContext(ThemeContext);
  return <fieldset className="theme-options"><legend className="sr-only">外观主题</legend>
    {([{ value: "system", label: "跟随系统", icon: Monitor }, { value: "light", label: "浅色", icon: Sun }, { value: "dark", label: "深色", icon: Moon }] as const).map(({ value, label, icon: Icon }) =>
      <label className={`theme-option ${theme === value ? "selected" : ""}`} key={value}>
        <input type="radio" name="theme" checked={theme === value} onChange={() => setTheme(value)} /><Icon size={20} /><span>{label}</span>
      </label>)}
  </fieldset>;
}
