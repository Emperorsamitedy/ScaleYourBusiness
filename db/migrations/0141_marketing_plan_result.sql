ALTER TYPE "public"."decision_kind" ADD VALUE 'marketing_plan_result';--> statement-breakpoint
ALTER TABLE "marketing_plans" ADD COLUMN "result" jsonb;