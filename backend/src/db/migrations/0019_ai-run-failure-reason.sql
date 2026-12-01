CREATE TYPE "public"."ai_run_failure_reason" AS ENUM('cap_reached', 'unavailable', 'failed');--> statement-breakpoint
ALTER TABLE "ai_run" ADD COLUMN "failure_reason" "ai_run_failure_reason";--> statement-breakpoint
ALTER TABLE "ai_run" ADD CONSTRAINT "ai_run_failure_reason_when_failed" CHECK (("ai_run"."status" = 'failed') = ("ai_run"."failure_reason" is not null));