ALTER TABLE "daily_batch_segment" DROP CONSTRAINT "daily_batch_segment_batch_id_segment_id_pk";--> statement-breakpoint
ALTER TABLE "daily_batch_segment" ADD CONSTRAINT "daily_batch_segment_batch_id_position_pk" PRIMARY KEY("batch_id","position");--> statement-breakpoint
ALTER TABLE "daily_batch_segment" ADD COLUMN "day_from" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_batch_segment" ADD COLUMN "day_count" integer;