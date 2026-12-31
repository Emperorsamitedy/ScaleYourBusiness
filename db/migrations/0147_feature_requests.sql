CREATE TABLE "feature_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"asked_by" uuid,
	"words" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answer" text,
	"price_minor" bigint,
	"price_currency" text,
	"price_every" text,
	"answered_by" text,
	"answered_at" timestamp with time zone,
	"accepted" boolean,
	"decided_at" timestamp with time zone,
	CONSTRAINT "feature_requests_words" CHECK (length(trim("feature_requests"."words")) BETWEEN 1 AND 1000),
	CONSTRAINT "feature_requests_price" CHECK (("feature_requests"."price_minor" IS NULL AND "feature_requests"."price_currency" IS NULL AND "feature_requests"."price_every" IS NULL)
        OR ("feature_requests"."price_minor" >= 0 AND "feature_requests"."price_currency" IS NOT NULL AND "feature_requests"."price_every" IN ('once', 'month'))),
	CONSTRAINT "feature_requests_answer" CHECK (("feature_requests"."answer" IS NULL) = ("feature_requests"."answered_at" IS NULL)),
	CONSTRAINT "feature_requests_decision" CHECK (("feature_requests"."accepted" IS NULL) = ("feature_requests"."decided_at" IS NULL)
        AND ("feature_requests"."accepted" IS NULL OR "feature_requests"."price_minor" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "feature_requests" ADD CONSTRAINT "feature_requests_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature_requests" ADD CONSTRAINT "feature_requests_asked_by_users_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "feature_requests_account" ON "feature_requests" USING btree ("account_id","created_at");