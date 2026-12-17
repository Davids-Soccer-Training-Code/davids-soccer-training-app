"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

import { THEME_STORAGE_KEY } from "./themeScript";

// Light/dark switch. The choice is saved on this device and applied before
// the first paint by the script in the root layout.
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

const isDark = () => document.documentElement.classList.contains("dark");

export function ThemeToggle() {
  // null on the server: the switch renders disabled until hydrated.
  const dark = useSyncExternalStore<boolean | null>(subscribe, isDark, () => null);

  function toggle() {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next ? "dark" : "light");
    } catch {
      // Private mode: the switch still works for this visit.
    }
  }

  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-white px-4 py-3">
      <div className="flex items-center gap-3">
        {dark ? <Moon className="h-5 w-5 text-gray-600" /> : <Sun className="h-5 w-5 text-gray-600" />}
        <div>
          <p className="text-sm font-semibold text-gray-900">Dark mode</p>
          <p className="text-xs text-gray-500">Saved on this device.</p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={dark === true}
        aria-label="Dark mode"
        onClick={toggle}
        disabled={dark === null}
        className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition"
        // Inline so scoped resets (the program kit's `.dst button`) can't clear it.
        style={{ backgroundColor: dark ? "#059669" : "#9ca3af" }}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${
            dark ? "translate-x-6" : "translate-x-1"
          }`}
          style={{ backgroundColor: "#ffffff" }}
        />
      </button>
    </div>
  );
}
