ALTER TABLE "proposal" ADD COLUMN "accepted_operations" integer[];--> statement-breakpoint
ALTER TABLE "proposal" ADD COLUMN "decided_by" text;--> statement-breakpoint
ALTER TABLE "proposal" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "proposal" ADD COLUMN "undone_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "proposal" ADD CONSTRAINT "proposal_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;