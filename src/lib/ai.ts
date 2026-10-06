import "server-only";
import { HttpError } from "./api";

/**
 * IA con la API de Claude (Anthropic). Se activa poniendo ANTHROPIC_API_KEY en .env.
 * Opcional: ANTHROPIC_MODEL (por defecto claude-sonnet-5-5).
 */
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY?.trim();
const MODEL = () => process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5";
const BASE = () => (process.env.ANTHROPIC_BASE_URL?.trim() || "https://api.anthropic.com").replace(/\/$/, "");

// límite simple por persona para evitar gastos por clics repetidos: 30 consultas por hora
const usage = new Map<string, number[]>();
export function checkAiQuota(userId: string) {
  const now = Date.now();
  const recent = (usage.get(userId) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= 30) throw new HttpError(429, "Llegaste al límite de 30 consultas de IA por hora. Intenta más tarde.");
  recent.push(now);
  usage.set(userId, recent);
}

type Tool = { name: string; description: string; input_schema: Record<string, unknown> };

/** Llama a Claude obligándolo a responder con la herramienta indicada (JSON con forma fija). */
export async function askClaude<T>(opts: { system: string; prompt: string; tool: Tool; maxTokens?: number }): Promise<T> {
  if (!aiEnabled()) throw new HttpError(503, "La IA no está configurada (falta ANTHROPIC_API_KEY en el archivo .env)");
  let res: Response;
  try {
    res = await fetch(`${BASE()}/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY!.trim(),
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL(),
        max_tokens: opts.maxTokens ?? 2000,
        system: opts.system,
        messages: [{ role: "user", content: opts.prompt }],
        tools: [opts.tool],
        tool_choice: { type: "tool", name: opts.tool.name },
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new HttpError(502, "No se pudo conectar con el servicio de IA. Revisa la conexión a internet.");
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    if (res.status === 401 || res.status === 403) throw new HttpError(502, "La clave de IA (ANTHROPIC_API_KEY) no es válida o no tiene permisos");
    if (res.status === 429) throw new HttpError(429, "El servicio de IA está ocupado o se alcanzó el límite de la cuenta. Intenta en un minuto.");
    if (res.status === 400 && /credit|billing/i.test(detail)) throw new HttpError(502, "La cuenta de IA no tiene saldo. Revisa la facturación en console.anthropic.com");
    if (res.status === 404 && /model/i.test(detail)) throw new HttpError(502, `El modelo «${MODEL()}» no existe. Revisa ANTHROPIC_MODEL en .env`);
    throw new Error(`Anthropic API ${res.status}: ${detail.slice(0, 300)}`);
  }
  const data = (await res.json()) as { content?: { type: string; name?: string; input?: unknown }[] };
  const block = data.content?.find((c) => c.type === "tool_use" && c.name === opts.tool.name);
  if (!block?.input) throw new HttpError(502, "La IA no devolvió una respuesta válida. Intenta de nuevo.");
  return block.input as T;
}
