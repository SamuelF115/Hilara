import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, requireActor } from "@/lib/api";
import { EMAIL_PREFS, mailConfig, parsePrefs } from "@/lib/mail";
import { isLeaderRole } from "@/lib/constants";

/** Qué correos quiero recibir */
export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const row = await db.select({ p: schema.users.emailPrefs }).from(schema.users).where(eq(schema.users.id, actor.id)).get();
    const prefs = parsePrefs(row?.p);
    return NextResponse.json({
      enabled: mailConfig().enabled,
      email: actor.email,
      options: EMAIL_PREFS.filter(([k]) => k !== "review" || isLeaderRole(actor.role)).map(([key, label]) => ({ key, label, on: prefs[key] })),
    });
  } catch (err) {
    return handleError(err);
  }
}

const bodySchema = z.record(z.string(), z.boolean());

export async function PUT(req: Request) {
  try {
    const actor = await requireActor(req);
    const body = bodySchema.parse(await req.json());
    const keys = new Set(EMAIL_PREFS.map(([k]) => k as string));
    const row = await db.select({ p: schema.users.emailPrefs }).from(schema.users).where(eq(schema.users.id, actor.id)).get();
    const next = { ...parsePrefs(row?.p), ...Object.fromEntries(Object.entries(body).filter(([k]) => keys.has(k))) };
    await db.update(schema.users).set({ emailPrefs: JSON.stringify(next) }).where(eq(schema.users.id, actor.id));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
