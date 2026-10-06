import { NextResponse } from "next/server";
import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, requireActor, requireLeader } from "@/lib/api";
import { describeRepeat, type Repeat, type TaskPayload } from "@/lib/recurring";

export async function GET(req: Request) {
  try {
    requireLeader(await requireActor(req));
    const [rows, people] = await Promise.all([
      db.select().from(schema.recurringRules).orderBy(asc(schema.recurringRules.name)),
      db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users),
    ]);
    const names = new Map(people.map((p) => [p.id, p.name]));
    return NextResponse.json(
      rows.map((r) => {
        const p = JSON.parse(r.payload) as TaskPayload;
        return {
          id: r.id,
          name: r.name,
          frequency: r.frequency,
          weekday: r.weekday,
          monthDay: r.monthDay,
          dueInDays: r.dueInDays,
          active: r.active,
          nextRunAt: r.nextRunAt,
          lastRunAt: r.lastRunAt,
          summary: describeRepeat(r as Repeat),
          assignees: (p.assigneeIds ?? []).map((id) => names.get(id)).filter(Boolean),
          subtasks: p.subtasks?.length ?? 0,
        };
      }),
    );
  } catch (err) {
    return handleError(err);
  }
}
