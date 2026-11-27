CREATE TABLE "platform"."newsroom_advertisements" (
	"id" text PRIMARY KEY NOT NULL,
	"seq" bigserial NOT NULL,
	"advertisement_id" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"image" text DEFAULT '' NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsroom_advertisements_advertisementId_unique" UNIQUE("advertisement_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "newsroom_advertisements_status_index" ON "platform"."newsroom_advertisements" USING btree ("status") WHERE "platform"."newsroom_advertisements"."status" = 'live';