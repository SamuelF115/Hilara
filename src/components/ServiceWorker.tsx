"use client";

import { useEffect } from "react";

/** Registra el service worker (necesario para instalar la app en el celular o el PC). */
export function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
