CREATE TYPE "public"."daily_batch_segment_status" AS ENUM('pending', 'running', 'done', 'failed', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."daily_batch_status" AS ENUM('active', 'finished');--> statement-breakpoint
CREATE TABLE "daily_batch_segment" (
	"batch_id" uuid NOT NULL,
	"segment_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"status" "daily_batch_segment_status" DEFAULT 'pending' NOT NULL,
	"proposal_id" uuid,
	"error" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "daily_batch_segment_batch_id_segment_id_pk" PRIMARY KEY("batch_id","segment_id")
);
--> statement-breakpoint
CREATE TABLE "daily_batch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"requested_by" text,
	"preferences" text DEFAULT '' NOT NULL,
	"status" "daily_batch_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_batch_segment" ADD CONSTRAINT "daily_batch_segment_batch_id_daily_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."daily_batch"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_batch_segment" ADD CONSTRAINT "daily_batch_segment_segment_id_trip_segment_id_fk" FOREIGN KEY ("segment_id") REFERENCES "public"."trip_segment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_batch_segment" ADD CONSTRAINT "daily_batch_segment_proposal_id_proposal_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposal"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_batch" ADD CONSTRAINT "daily_batch_trip_id_trip_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trip"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_batch" ADD CONSTRAINT "daily_batch_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "daily_batch_one_active_per_trip" ON "daily_batch" USING btree ("trip_id") WHERE "daily_batch"."status" = 'active';