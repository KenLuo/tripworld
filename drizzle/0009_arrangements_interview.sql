ALTER TYPE "public"."booking_kind" ADD VALUE 'ticket';--> statement-breakpoint
ALTER TYPE "public"."booking_kind" ADD VALUE 'transport';--> statement-breakpoint
ALTER TABLE "trip_draft" ALTER COLUMN "content" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "start_date" date;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "start_time" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "end_date" date;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "end_time" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "from_name" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "to_name" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "reviewed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "trip_draft" ADD COLUMN "arrangements" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "trip_draft" ADD COLUMN "interview" jsonb DEFAULT '[]'::jsonb NOT NULL;