import { sqlite } from "@/db/client";
import { count, eq, type Column } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

export async function findFirstEq<TTable extends SQLiteTable>(
  table: TTable,
  column: Column,
  value: number | string
): Promise<TTable["_"]["inferSelect"] | null> {
  const [row] = await sqlite
    .select()
    .from(table)
    .where(eq(column, value))
    .limit(1);
  return row ?? null;
}

export function firstReturningOrThrow<T>(rows: T[], message: string): T {
  const row = rows[0];
  if (!row) {
    throw new Error(message);
  }
  return row;
}

export async function countEq(
  table: SQLiteTable,
  column: Column,
  value: number
): Promise<number> {
  const [row] = await sqlite
    .select({ value: count() })
    .from(table)
    .where(eq(column, value));
  return row?.value ?? 0;
}

export function listEq<TTable extends SQLiteTable>(
  table: TTable,
  column: Column,
  value: number
): Promise<TTable["_"]["inferSelect"][]> {
  return sqlite.select().from(table).where(eq(column, value));
}

export async function updateEqReturning<TTable extends SQLiteTable>(
  table: TTable,
  column: Column,
  id: number,
  values: object,
  notFoundMessage: string
): Promise<TTable["_"]["inferSelect"]> {
  const rows = await sqlite
    .update(table)
    .set({ ...values, updatedAt: new Date() } as never)
    .where(eq(column, id))
    .returning();
  return firstReturningOrThrow(rows, notFoundMessage);
}
