CREATE TYPE "public"."source_subject" AS ENUM('this_event', 'earlier_event');--> statement-breakpoint
CREATE TABLE "document_review" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"event_id" uuid NOT NULL,
	"context" text,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"finished_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "document_review_source" (
	"upload_id" uuid PRIMARY KEY NOT NULL,
	"review_id" uuid NOT NULL,
	"subject" "source_subject" NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "document_review" ADD CONSTRAINT "document_review_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_review" ADD CONSTRAINT "document_review_event_id_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_review" ADD CONSTRAINT "document_review_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_review" ADD CONSTRAINT "document_review_finished_by_user_id_user_id_fk" FOREIGN KEY ("finished_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_review_source" ADD CONSTRAINT "document_review_source_upload_id_upload_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."upload"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_review_source" ADD CONSTRAINT "document_review_source_review_id_document_review_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."document_review"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "document_review_event_uidx" ON "document_review" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "document_review_source_review_idx" ON "document_review_source" USING btree ("review_id");