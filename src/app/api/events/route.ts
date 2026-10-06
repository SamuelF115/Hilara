import { handleError, requireActor } from "@/lib/api";
import { bus, type LiveEvent } from "@/lib/live";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Canal en vivo (Server-Sent Events). El navegador se reconecta solo si se corta. */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const enc = new TextEncoder();
    let cleanup = () => {};
    const stream = new ReadableStream({
      start(controller) {
        const send = (event: string, data: unknown) => {
          try {
            controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          } catch {
            cleanup();
          }
        };
        const onEvent = (e: LiveEvent) => {
          // los avisos personales solo a su destinatario
          if (e.kind === "notifications") {
            if (e.userIds.includes(actor.id)) send("notifications", {});
            return;
          }
          send(e.kind, e);
        };
        bus.on("event", onEvent);
        // latido para que proxies (nginx) no corten la conexión
        const ping = setInterval(() => {
          try {
            controller.enqueue(enc.encode(`: ping\n\n`));
          } catch {
            cleanup();
          }
        }, 25_000);
        cleanup = () => {
          clearInterval(ping);
          bus.off("event", onEvent);
          try {
            controller.close();
          } catch {
            /* ya cerrado */
          }
        };
        req.signal.addEventListener("abort", () => cleanup());
        controller.enqueue(enc.encode(`retry: 5000\nevent: ready\ndata: {}\n\n`));
      },
      cancel() {
        cleanup();
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
