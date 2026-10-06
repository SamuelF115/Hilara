"use client";

import { useEffect, useState } from "react";

export type ThemePref = "auto" | "light" | "dark";
import { THEME_KEY as KEY } from "./themeScript";

function apply(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#13110e" : "#b45309");
}

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>("auto");
  useEffect(() => {
    let p: ThemePref = "auto";
    try {
      p = (localStorage.getItem(KEY) as ThemePref) || "auto";
    } catch {}
    setPref(p);
    apply(p);
    // en automático, seguir los cambios del sistema
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      let cur: ThemePref = "auto";
      try {
        cur = (localStorage.getItem(KEY) as ThemePref) || "auto";
      } catch {}
      if (cur === "auto") apply("auto");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return {
    pref,
    set(p: ThemePref) {
      try {
        localStorage.setItem(KEY, p);
      } catch {}
      setPref(p);
      apply(p);
    },
  };
}
