ALTER TABLE "product_reads" ADD COLUMN "running_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "uploaded_file_removals" ADD COLUMN "bytes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "uploaded_file_removals" ADD COLUMN "purge_after" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- TASKS-TEDI 49: a grant to send can't be taken back, so bytes may land on a
-- path after its row is gone. The line waits until the grant can no longer be
-- used: an hour after it was given, twice its life (lib/uploads/files
-- UPLOAD_GRANT_MS), because a sending that began in its last minute may still
-- be under way.
CREATE OR REPLACE FUNCTION uploaded_files_queue_removal() RETURNS trigger AS $$
BEGIN
  INSERT INTO "uploaded_file_removals" ("pathname", "bytes", "purge_after")
  VALUES (OLD."pathname", OLD."bytes", OLD."created_at" + interval '1 hour')
  ON CONFLICT DO NOTHING;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
