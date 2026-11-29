CREATE TABLE "prompt_approvals" (
	"proposal_id" uuid PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"utterance_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "prompt_approvals_profile_idx" ON "prompt_approvals" USING btree ("profile_id");--> statement-breakpoint
-- TASKS-LEX LX-O1: an approval given in the owner's words is part of the
-- audit trail, so it is append-only like decision_log (0010): a trigger,
-- which binds the table owner too.
CREATE FUNCTION prompt_approvals_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'prompt_approvals is append-only: % is not permitted', TG_OP
    USING ERRCODE = 'raise_exception',
          HINT = 'An approval given in chat is part of the audit trail.';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER prompt_approvals_no_update_delete
  BEFORE UPDATE OR DELETE ON prompt_approvals
  FOR EACH ROW EXECUTE FUNCTION prompt_approvals_append_only();
--> statement-breakpoint
CREATE TRIGGER prompt_approvals_no_truncate
  BEFORE TRUNCATE ON prompt_approvals
  FOR EACH STATEMENT EXECUTE FUNCTION prompt_approvals_append_only();
