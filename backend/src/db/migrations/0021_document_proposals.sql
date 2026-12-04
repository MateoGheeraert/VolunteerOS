ALTER TYPE "public"."ai_feature" ADD VALUE 'document_review';--> statement-breakpoint
ALTER TYPE "public"."ai_suggestion_kind" ADD VALUE 'document_proposal';--> statement-breakpoint
ALTER TABLE "document_review" ADD COLUMN "result" jsonb;