CREATE TABLE "market_reads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trade" text NOT NULL,
	"country" text NOT NULL,
	"language" text NOT NULL,
	"status" text DEFAULT 'reading' NOT NULL,
	"reason" text,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	"searches" integer DEFAULT 0 NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"left_out" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "market_reads_status" CHECK ("market_reads"."status" IN ('reading', 'read', 'failed')),
	CONSTRAINT "market_reads_reason" CHECK (("market_reads"."status" = 'failed') = ("market_reads"."reason" IS NOT NULL)),
	CONSTRAINT "market_reads_country" CHECK ("market_reads"."country" ~ '^[A-Z]{2}$')
);
--> statement-breakpoint
CREATE INDEX "market_reads_newest" ON "market_reads" USING btree ("trade","country","language","read_at");