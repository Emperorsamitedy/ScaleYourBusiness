ALTER TYPE "public"."decision_kind" ADD VALUE 'marketing_plan';--> statement-breakpoint
ALTER TYPE "public"."decision_kind" ADD VALUE 'marketing_plan_approval';--> statement-breakpoint
ALTER TYPE "public"."decision_kind" ADD VALUE 'marketing_plan_end';--> statement-breakpoint
CREATE TABLE "marketing_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"body" jsonb NOT NULL,
	"basis" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone,
	"approved_by" uuid,
	"ended_at" timestamp with time zone,
	CONSTRAINT "marketing_plans_status" CHECK ("marketing_plans"."status" IN ('draft', 'approved', 'ended', 'replaced')),
	CONSTRAINT "marketing_plans_approval_whole" CHECK (("marketing_plans"."approved_at" IS NULL) = ("marketing_plans"."approved_by" IS NULL)),
	CONSTRAINT "marketing_plans_approved_by_someone" CHECK ("marketing_plans"."status" <> 'approved' OR "marketing_plans"."approved_by" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "marketing_plans" ADD CONSTRAINT "marketing_plans_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_plans" ADD CONSTRAINT "marketing_plans_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_plans_draft_uq" ON "marketing_plans" USING btree ("profile_id") WHERE status = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_plans_approved_uq" ON "marketing_plans" USING btree ("profile_id") WHERE status = 'approved';--> statement-breakpoint
CREATE INDEX "marketing_plans_profile_idx" ON "marketing_plans" USING btree ("profile_id","created_at");--> statement-breakpoint
-- Rule 40: an idea has no marketing plan until it is launched, held where
-- no route or script can get round it (the function is migration 0124's).
CREATE TRIGGER marketing_plans_not_for_ideas BEFORE INSERT ON "marketing_plans"
  FOR EACH ROW EXECUTE FUNCTION idea_refuses_operations();
--> statement-breakpoint
-- A plan is kept as it was drawn up: its test's lines are set before it
-- starts and never moved afterwards. Only where it stands may change.
CREATE FUNCTION marketing_plans_body_fixed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.body IS DISTINCT FROM OLD.body OR NEW.basis IS DISTINCT FROM OLD.basis
     OR NEW.profile_id IS DISTINCT FROM OLD.profile_id THEN
    RAISE EXCEPTION 'a marketing plan is kept as it was drawn up' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER marketing_plans_no_rewrite BEFORE UPDATE ON "marketing_plans"
  FOR EACH ROW EXECUTE FUNCTION marketing_plans_body_fixed();
