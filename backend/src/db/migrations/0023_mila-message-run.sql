CREATE TABLE "mila_message_run" (
	"message_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mila_message_run_message_id_run_id_pk" PRIMARY KEY("message_id","run_id")
);
--> statement-breakpoint
ALTER TABLE "mila_message_run" ADD CONSTRAINT "mila_message_run_message_id_mila_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."mila_message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mila_message_run" ADD CONSTRAINT "mila_message_run_run_id_ai_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."ai_run"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mila_message_run" ADD CONSTRAINT "mila_message_run_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mila_message_run_run_idx" ON "mila_message_run" USING btree ("run_id");