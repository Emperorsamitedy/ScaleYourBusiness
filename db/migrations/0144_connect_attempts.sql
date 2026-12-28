CREATE TABLE "connect_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"nonce_hash" text NOT NULL,
	"target" text,
	"encrypted_handoff" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "connect_attempts_used_is_empty" CHECK ("connect_attempts"."used_at" IS NULL OR "connect_attempts"."encrypted_handoff" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "connect_attempts" ADD CONSTRAINT "connect_attempts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connect_attempts_account_idx" ON "connect_attempts" USING btree ("account_id","provider");--> statement-breakpoint
CREATE INDEX "connect_attempts_expires_idx" ON "connect_attempts" USING btree ("expires_at");