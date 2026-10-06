import { NextResponse } from "next/server";
import { asc, count } from "drizzle-orm";
import { db, schema } from "@/db";
import { handleError, requireActor, requireLeader, tagSchema } from "@/lib/api";
import { TAG_COLORS } from "@/lib/constants";

const { tags } = schema;

export async function GET(req: Request) {
  try {
    await requireActor(req);
    return NextResponse.json(await db.select().from(tags).orderBy(asc(tags.name)));
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    requireLeader(await requireActor(req));
    const data = tagSchema.parse(await req.json());
    const [{ n }] = await db.select({ n: count() }).from(tags);
    const [tag] = await db
      .insert(tags)
      .values({ name: data.name, color: data.color ?? TAG_COLORS[n % TAG_COLORS.length] })
      .returning();
    return NextResponse.json(tag, { status: 201 });
  } catch (err) {
    return handleError(err);
  }
}
