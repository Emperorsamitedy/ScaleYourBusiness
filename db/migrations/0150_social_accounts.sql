ALTER TYPE "public"."support_channel" ADD VALUE 'social';--> statement-breakpoint
ALTER TYPE "public"."support_ticket_reason" ADD VALUE 'commented';--> statement-breakpoint
ALTER TYPE "public"."support_ticket_reason" ADD VALUE 'messaged';--> statement-breakpoint
CREATE TABLE "own_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"account_key" text NOT NULL,
	"platform_post_id" text NOT NULL,
	"external_post_id" text,
	"url" text,
	"words" text,
	"media_kind" text,
	"video_seconds" integer,
	"is_ad" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"gone_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "social_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"service_account_id" text NOT NULL,
	"account_key" text NOT NULL,
	"service_profile_id" text NOT NULL,
	"handle" text,
	"areas" jsonb NOT NULL,
	"areas_read_at" timestamp with time zone,
	"history_state" text DEFAULT 'waiting' NOT NULL,
	"history_from" date,
	"messages_since" text,
	"messages_failed" integer DEFAULT 0 NOT NULL,
	"messages_place" text,
	"posts_cursor" text,
	"second_sweep_at" timestamp with time zone,
	"reread_asked_at" timestamp with time zone,
	"last_read_at" timestamp with time zone,
	"read_claimed_until" timestamp with time zone,
	"last_sweep_at" timestamp with time zone,
	"sweep_claimed_until" timestamp with time zone,
	"last_event_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_accounts_connection_id_unique" UNIQUE("connection_id"),
	CONSTRAINT "social_accounts_platform" CHECK ("social_accounts"."platform" IN ('instagram', 'facebook', 'tiktok')),
	CONSTRAINT "social_accounts_history" CHECK ("social_accounts"."history_state" IN ('waiting', 'reading', 'done'))
);
--> statement-breakpoint
CREATE TABLE "social_erasures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"hash" text NOT NULL,
	"erased_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_to_erase" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"again_at" timestamp with time zone,
	"tries" integer DEFAULT 0 NOT NULL,
	"done_at" timestamp with time zone,
	CONSTRAINT "social_erasures_kind" CHECK ("social_erasures"."kind" IN ('person', 'thread', 'item', 'answers')),
	CONSTRAINT "social_erasures_hash" CHECK ("social_erasures"."hash" <> '')
);
--> statement-breakpoint
CREATE TABLE "social_events" (
	"webhook_id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"account_id" uuid,
	"outcome" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"service_id" text NOT NULL,
	"parent_service_id" text,
	"person_id" text,
	"person_name" text,
	"person_handle" text,
	"direction" text NOT NULL,
	"words" text NOT NULL,
	"has_attachment" boolean DEFAULT false NOT NULL,
	"by_scalex" boolean DEFAULT false NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"edited_at" timestamp with time zone,
	"hidden_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "social_messages_direction" CHECK ("social_messages"."direction" IN ('in', 'out'))
);
--> statement-breakpoint
CREATE TABLE "social_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"service_account_id" text NOT NULL,
	"platform_post_id" text NOT NULL,
	"published_at" timestamp with time zone,
	"count_seen" integer DEFAULT 0 NOT NULL,
	"count_read" integer,
	"cursor" text,
	"read_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "social_threads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"kind" text NOT NULL,
	"service_account_id" text NOT NULL,
	"service_id" text NOT NULL,
	"platform_post_id" text,
	"post_words" text,
	"post_url" text,
	"person_id" text,
	"service_contact_id" text,
	"url" text,
	"set_aside" text,
	"last_in_at" timestamp with time zone,
	"last_out_at" timestamp with time zone,
	"gone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_threads_kind" CHECK ("social_threads"."kind" IN ('comment', 'message')),
	CONSTRAINT "social_threads_person" CHECK ("social_threads"."kind" = 'message' OR ("social_threads"."person_id" IS NULL AND "social_threads"."service_contact_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "support_replies" ADD COLUMN "proposal_id" uuid;--> statement-breakpoint
ALTER TABLE "support_replies" ADD COLUMN "seen_message_id" uuid;--> statement-breakpoint
ALTER TABLE "support_tickets" ADD COLUMN "social_thread_id" uuid;--> statement-breakpoint
ALTER TABLE "own_posts" ADD CONSTRAINT "own_posts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "own_posts" ADD CONSTRAINT "own_posts_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_erasures" ADD CONSTRAINT "social_erasures_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_messages" ADD CONSTRAINT "social_messages_thread_id_social_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."social_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_messages" ADD CONSTRAINT "social_messages_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_threads" ADD CONSTRAINT "social_threads_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_threads" ADD CONSTRAINT "social_threads_profile_id_business_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "own_posts_post" ON "own_posts" USING btree ("profile_id","platform","platform_post_id");--> statement-breakpoint
CREATE INDEX "own_posts_recent" ON "own_posts" USING btree ("profile_id","platform","published_at");--> statement-breakpoint
CREATE UNIQUE INDEX "social_accounts_service" ON "social_accounts" USING btree ("service_account_id");--> statement-breakpoint
CREATE INDEX "social_erasures_lookup" ON "social_erasures" USING btree ("account_id","kind","hash");--> statement-breakpoint
CREATE UNIQUE INDEX "social_messages_service" ON "social_messages" USING btree ("thread_id","service_id");--> statement-breakpoint
CREATE INDEX "social_messages_person" ON "social_messages" USING btree ("profile_id","platform","person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "social_posts_post" ON "social_posts" USING btree ("service_account_id","platform_post_id");--> statement-breakpoint
CREATE UNIQUE INDEX "social_threads_service" ON "social_threads" USING btree ("service_account_id","kind","service_id");--> statement-breakpoint
ALTER TABLE "support_replies" ADD CONSTRAINT "support_replies_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_replies" ADD CONSTRAINT "support_replies_seen_message_id_social_messages_id_fk" FOREIGN KEY ("seen_message_id") REFERENCES "public"."social_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_social_thread_id_social_threads_id_fk" FOREIGN KEY ("social_thread_id") REFERENCES "public"."social_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "support_tickets_social_open" ON "support_tickets" USING btree ("social_thread_id") WHERE "support_tickets"."social_thread_id" IS NOT NULL AND "support_tickets"."status" = 'open';--> statement-breakpoint
-- TASKS-TEDI 190: answering somebody is a write. The measure-row trigger
-- (migrations 0030 and 0048) mirrors WRITE_CAPABLE in lib/connectors/scopes.ts,
-- which now also names "answer", so a measurement connection can never hold one.
-- lib/execution/connections.test.ts proves the two agree, both directions.
CREATE OR REPLACE FUNCTION connections_measure_rows_read_only() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  s text;
BEGIN
  IF NEW.purpose = 'measure' THEN
    FOR s IN SELECT jsonb_array_elements_text(NEW.granted_scopes) LOOP
      IF s ~* '(write|manage|admin|delete|create|update|modify|edit|publish|send|answer(?!ed)|full[_.-]?access)'
         OR s = '*'
         OR s ~* '^all$' THEN
        RAISE EXCEPTION 'connections: a measurement connection cannot hold the write-capable scope "%"', s
          USING ERRCODE = 'check_violation',
                HINT = 'Write access is its own consent (rule 13). Connect it through lib/execution/connections with purpose = execute.';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
