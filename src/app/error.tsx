"use client";

import { useEffect } from "react";
import { reportClientError } from "@/components/ErrorReporter";

/** Pantalla amable cuando una página falla; el error queda registrado para el líder. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError(error.message || "Error al mostrar la página", `${error.stack ?? ""}${error.digest ? `\ndigest: ${error.digest}` : ""}`);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="max-w-sm text-center">
        <p className="text-4xl">⚠️</p>
        <h1 className="mt-3 text-lg font-semibold">Algo salió mal</h1>
        <p className="mt-1 text-sm text-slate-500">El error quedó registrado. Puedes intentar de nuevo o volver al inicio.</p>
        <div className="mt-5 flex justify-center gap-2">
          <button onClick={reset} className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
            Reintentar
          </button>
          <a href="/" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
            Ir al inicio
          </a>
        </div>
      </div>
    </main>
  );
}
