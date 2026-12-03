ALTER TABLE "platform"."tenants" ADD COLUMN "is_demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "platform"."tenants" ADD COLUMN "shop_type" text;