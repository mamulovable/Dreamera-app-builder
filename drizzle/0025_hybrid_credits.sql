ALTER TYPE "public"."credit_reason" ADD VALUE IF NOT EXISTS 'admin';--> statement-breakpoint
ALTER TYPE "public"."credit_reason" ADD VALUE IF NOT EXISTS 'plan';--> statement-breakpoint
ALTER TYPE "public"."credit_reason" ADD VALUE IF NOT EXISTS 'settle';--> statement-breakpoint
ALTER TYPE "public"."credit_reason" ADD VALUE IF NOT EXISTS 'daily';--> statement-breakpoint
ALTER TABLE "builder_calls" ADD COLUMN IF NOT EXISTS "build_id" uuid;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "builder_calls_build_id_idx" ON "builder_calls" USING btree ("build_id");--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "credits" SET DEFAULT 20;
