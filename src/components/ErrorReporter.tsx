"use client";

import { useEffect } from "react";

/** Envía al servidor los errores no controlados del navegador (para el panel de monitoreo). */
export function reportClientError(message: string, detail = "") {
  try {
    void fetch("/api/errors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: message.slice(0, 500), detail: detail.slice(0, 4000), path: location.pathname }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* nunca romper la app por reportar */
  }
}

export function ErrorReporter() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      // ignorar errores de extensiones del navegador / scripts externos
      if (e.filename && !e.filename.startsWith(location.origin)) return;
      reportClientError(e.message || "Error", e.error?.stack ?? `${e.filename}:${e.lineno}:${e.colno}`);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e.reason as { message?: string; stack?: string } | undefined;
      const msg = r?.message ?? String(e.reason);
      if (msg === "Sesión expirada") return;
      reportClientError(`Promesa rechazada: ${msg}`, r?.stack ?? "");
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
