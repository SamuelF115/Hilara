"use client";

export async function api<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");

  const res = await fetchRetry(url, { ...init, headers, credentials: "same-origin" });
  if (res.status === 401 && !url.startsWith("/api/auth/")) {
    window.location.href = "/login";
    throw new Error("Sesión expirada");
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? `Error ${res.status}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const NETWORK_MSG = "Sin conexión con Hilara. Revisa tu internet e inténtalo de nuevo.";

/**
 * En el celular la red se corta a ratos (cambio de antena, pestaña que vuelve de segundo plano,
 * túnel que tarda un instante). Las lecturas (GET) se reintentan solas; los cambios no, para no
 * repetirlos. Un fallo de red se muestra en español en vez de «Failed to fetch».
 */
async function fetchRetry(url: string, init: RequestInit) {
  const method = (init.method ?? "GET").toUpperCase();
  const tries = method === "GET" ? 3 : 1;
  for (let i = 1; ; i++) {
    try {
      return await fetch(url, init);
    } catch (err) {
      if ((err as Error).name === "AbortError") throw err;
      if (i >= tries) throw new Error(NETWORK_MSG);
      await new Promise((r) => setTimeout(r, i * 800));
    }
  }
}

export function isOverdue(dueDate: string | null, status: string) {
  if (!dueDate || status === "DONE") return false;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return dueDate.slice(0, 10) < today;
}

export function formatDate(d: string | null) {
  if (!d) return "";
  return new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-CO", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export function timeAgo(d: string) {
  const s = Math.floor((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "hace un momento";
  const m = Math.floor(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h} h`;
  const days = Math.floor(h / 24);
  if (days < 30) return `hace ${days} d`;
  return new Date(d).toLocaleDateString("es-CO");
}

/** Duración legible a partir de horas. */
export function fmtHours(h: number | null | undefined) {
  if (h === null || h === undefined) return "—";
  if (h < 1) return "< 1 h";
  if (h < 24) return `${Math.round(h)} h`;
  const d = h / 24;
  return `${d < 10 ? d.toFixed(1).replace(".", ",") : Math.round(d)} días`;
}

export const fmtPct = (r: number | null | undefined) => (r === null || r === undefined ? "—" : `${Math.round(r * 100)}%`);
