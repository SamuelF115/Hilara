import { NextResponse } from "next/server";
import { z } from "zod";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, requireActor, requireLeader, subtaskInputSchema } from "@/lib/api";
import { PRIORITIES, SIZES } from "@/lib/constants";
import { toPayload } from "@/lib/recurring";

const { taskTemplates } = schema;

const payloadSchema = z.object({
  title: z.string().trim().max(200).default(""),
  description: z.string().max(20000).default(""),
  priority: z.enum(PRIORITIES).default("MEDIUM"),
  size: z.enum(SIZES).nullable().optional(),
  assigneeIds: z.array(z.string()).max(20).default([]),
  tagIds: z.array(z.string()).max(20).default([]),
  subtasks: z.array(subtaskInputSchema).max(100).default([]),
});
const createSchema = z.object({ name: z.string().trim().min(1, "Ponle un nombre a la plantilla").max(80), task: payloadSchema });

export async function GET(req: Request) {
  try {
    requireLeader(await requireActor(req));
    const rows = await db.select().from(taskTemplates).orderBy(asc(taskTemplates.name));
    return NextResponse.json(rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.createdAt, task: JSON.parse(r.payload) })));
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requireActor(req);
    requireLeader(actor);
    const { name, task } = createSchema.parse(await req.json());
    const payload = toPayload({ ...task, title: task.title || name });
    // si ya existe una con ese nombre, se reemplaza
    const existing = await db.query.taskTemplates.findFirst({ where: eq(taskTemplates.name, name) });
    if (existing) {
      await db.update(taskTemplates).set({ payload: JSON.stringify(payload) }).where(eq(taskTemplates.id, existing.id));
      return NextResponse.json({ id: existing.id, name, task: payload, replaced: true });
    }
    const [row] = await db
      .insert(taskTemplates)
      .values({ name, payload: JSON.stringify(payload), createdById: actor.id })
      .returning();
    return NextResponse.json({ id: row.id, name, task: payload }, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}

