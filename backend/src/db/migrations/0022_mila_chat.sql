CREATE TYPE "public"."mila_message_role" AS ENUM('user', 'assistant');--> statement-breakpoint
CREATE TYPE "public"."mila_message_status" AS ENUM('answering', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."mila_turn_failure" AS ENUM('cap_reached', 'unavailable', 'failed', 'rate_limited', 'step_limit');--> statement-breakpoint
ALTER TYPE "public"."ai_feature" ADD VALUE 'mila_chat';--> statement-breakpoint
CREATE TABLE "mila_conversation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "mila_message" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"organization_id" text NOT NULL,
	"role" "mila_message_role" NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" "mila_message_status" NOT NULL,
	"failure_reason" "mila_turn_failure",
	"model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mila_message_failure_reason_when_failed" CHECK (("mila_message"."status" = 'failed') = ("mila_message"."failure_reason" is not null))
);
--> statement-breakpoint
ALTER TABLE "mila_conversation" ADD CONSTRAINT "mila_conversation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mila_conversation" ADD CONSTRAINT "mila_conversation_event_id_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mila_conversation" ADD CONSTRAINT "mila_conversation_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mila_message" ADD CONSTRAINT "mila_message_conversation_id_mila_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."mila_conversation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mila_message" ADD CONSTRAINT "mila_message_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mila_conversation_owner_idx" ON "mila_conversation" USING btree ("event_id","user_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "mila_message_conversation_idx" ON "mila_message" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "mila_message_org_turns_idx" ON "mila_message" USING btree ("organization_id","created_at") WHERE "mila_message"."role" = 'assistant';