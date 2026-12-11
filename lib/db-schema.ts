import { sql } from "drizzle-orm"

import { db } from "@/db"

let ensuring: Promise<void> | null = null

/** True when Postgres rejected a query because `icon_storage_key` is not on `projects` yet. */
export function missingIconStorageColumn(error: unknown) {
  const cause = error && typeof error === "object" && "cause" in error ? (error as { cause?: { code?: string } }).cause : undefined
  const message = error instanceof Error ? error.message : String(error ?? "")
  return cause?.code === "42703" && message.includes("icon_storage_key")
}

/**
 * Adds columns this build expects that an older CloudHike database may not have.
 * Safe to call often: `IF NOT EXISTS` and a process-wide promise.
 */
export function ensureProjectSchema() {
  ensuring ??= db
    .execute(sql`ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "icon_storage_key" text`)
    .then(() => undefined)
    .catch((error) => {
      ensuring = null
      throw error
    })
  return ensuring
}
