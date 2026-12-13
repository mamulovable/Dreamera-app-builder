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
 * Adds columns/tables this build expects that an older CloudHike database may not have.
 * Safe to call often: `IF NOT EXISTS` and a process-wide promise.
 */
export function ensureProjectSchema() {
  ensuring ??= db
    .execute(sql`ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "icon_storage_key" text`)
    .then(() =>
      db.execute(sql`
        DO $$ BEGIN
          CREATE TYPE "public"."power_state" AS ENUM ('disconnected', 'needs_project', 'connected', 'error');
        EXCEPTION
          WHEN duplicate_object THEN null;
        END $$;
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE TABLE IF NOT EXISTS "project_powers" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
          "power_id" text NOT NULL,
          "state" "public"."power_state" DEFAULT 'disconnected' NOT NULL,
          "credentials" text,
          "access_token" text,
          "refresh_token" text,
          "token_expires_at" timestamp,
          "oauth_client_id" text,
          "oauth_client_secret" text,
          "mcp_url" text,
          "config" jsonb DEFAULT '{}'::jsonb NOT NULL,
          "error" text,
          "connected_at" timestamp,
          "created_at" timestamp DEFAULT now() NOT NULL,
          "updated_at" timestamp DEFAULT now() NOT NULL
        );
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS "project_powers_project_id_power_id_idx"
          ON "project_powers" ("project_id", "power_id");
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE INDEX IF NOT EXISTS "project_powers_project_id_idx"
          ON "project_powers" ("project_id");
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE TABLE IF NOT EXISTS "app_push_tokens" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
          "token" text NOT NULL,
          "app_user_id" text,
          "email" text,
          "platform" text,
          "last_seen_at" timestamp DEFAULT now() NOT NULL,
          "created_at" timestamp DEFAULT now() NOT NULL
        );
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE TABLE IF NOT EXISTS "app_push_campaigns" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
          "title" text NOT NULL,
          "body" text NOT NULL,
          "total" integer DEFAULT 0 NOT NULL,
          "accepted" integer DEFAULT 0 NOT NULL,
          "failed" integer DEFAULT 0 NOT NULL,
          "created_at" timestamp DEFAULT now() NOT NULL
        );
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS "app_push_tokens_project_token_idx"
          ON "app_push_tokens" ("project_id", "token");
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE INDEX IF NOT EXISTS "app_push_tokens_project_id_idx"
          ON "app_push_tokens" ("project_id");
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE INDEX IF NOT EXISTS "app_push_campaigns_project_id_idx"
          ON "app_push_campaigns" ("project_id");
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE TABLE IF NOT EXISTS "app_inbox_messages" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
          "title" text NOT NULL,
          "body" text NOT NULL,
          "created_at" timestamp DEFAULT now() NOT NULL
        );
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE TABLE IF NOT EXISTS "app_inbox_reads" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
          "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
          "message_id" uuid NOT NULL REFERENCES "app_inbox_messages"("id") ON DELETE cascade,
          "app_user_id" text NOT NULL,
          "read_at" timestamp DEFAULT now() NOT NULL
        );
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE INDEX IF NOT EXISTS "app_inbox_messages_project_id_idx"
          ON "app_inbox_messages" ("project_id");
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS "app_inbox_reads_unique_idx"
          ON "app_inbox_reads" ("project_id", "message_id", "app_user_id");
      `)
    )
    .then(() =>
      db.execute(sql`
        CREATE INDEX IF NOT EXISTS "app_inbox_reads_project_id_idx"
          ON "app_inbox_reads" ("project_id");
      `)
    )
    .then(() => undefined)
    .catch((error) => {
      ensuring = null
      throw error
    })
  return ensuring
}
