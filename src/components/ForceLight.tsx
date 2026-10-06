"use client";

import { useEffect } from "react";

/** Fuerza el tema claro mientras esta página está abierta (informes para imprimir). */
export function ForceLight() {
  useEffect(() => {
    const html = document.documentElement;
    const had = html.classList.contains("dark");
    html.classList.remove("dark");
    return () => {
      if (had) html.classList.add("dark");
    };
  }, []);
  return null;
}
