CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `area` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`homes` integer NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`hop_minutes` real NOT NULL,
	`boundary` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `business` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`service` text NOT NULL,
	`base_price_cents` integer NOT NULL,
	`lowest_price_cents` integer NOT NULL,
	`minutes_per_job` integer NOT NULL,
	`crew_cost_per_hour_cents` integer NOT NULL,
	`base_address` text NOT NULL,
	`base_lat` real NOT NULL,
	`base_lon` real NOT NULL,
	`service_zip` text NOT NULL,
	`service_radius_miles` real NOT NULL,
	`homes_per_day` integer NOT NULL,
	`is_simulated` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "business_price_order" CHECK("business"."lowest_price_cents" > 0 and "business"."lowest_price_cents" <= "business"."base_price_cents")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `business_owner_id_unique` ON `business` (`owner_id`);--> statement-breakpoint
CREATE TABLE `consent` (
	`id` text PRIMARY KEY NOT NULL,
	`homeowner_id` text NOT NULL,
	`granted` integer NOT NULL,
	`text_version` text NOT NULL,
	`source` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`homeowner_id`) REFERENCES `homeowner`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `deal` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`business_id` text NOT NULL,
	`area_id` text NOT NULL,
	`state` text DEFAULT 'draft' NOT NULL,
	`service_date` text NOT NULL,
	`window_start` text NOT NULL,
	`window_end` text NOT NULL,
	`min_homes` integer NOT NULL,
	`max_homes` integer NOT NULL,
	`cutoff_at` integer NOT NULL,
	`customer_share` real NOT NULL,
	`round_trip_minutes` real NOT NULL,
	`peak_homes` integer DEFAULT 0 NOT NULL,
	`published_at` integer,
	`is_simulated` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `business`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`area_id`) REFERENCES `area`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "deal_home_range" CHECK("deal"."min_homes" >= 1 and "deal"."max_homes" >= "deal"."min_homes")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deal_slug_unique` ON `deal` (`slug`);--> statement-breakpoint
CREATE INDEX `deal_business` ON `deal` (`business_id`,`state`);--> statement-breakpoint
CREATE TABLE `deal_alert` (
	`deal_id` text NOT NULL,
	`homeowner_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`deal_id`, `homeowner_id`),
	FOREIGN KEY (`deal_id`) REFERENCES `deal`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`homeowner_id`) REFERENCES `homeowner`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `deal_join` (
	`id` text PRIMARY KEY NOT NULL,
	`deal_id` text NOT NULL,
	`homeowner_id` text NOT NULL,
	`home_key` text NOT NULL,
	`name` text NOT NULL,
	`address` text NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`wants_updates` integer DEFAULT false NOT NULL,
	`channel` text NOT NULL,
	`cancelled_at` integer,
	`served_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`deal_id`) REFERENCES `deal`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`homeowner_id`) REFERENCES `homeowner`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `one_active_join_per_home` ON `deal_join` (`deal_id`,`home_key`) WHERE "deal_join"."cancelled_at" is null;--> statement-breakpoint
CREATE TABLE `deal_price` (
	`deal_id` text NOT NULL,
	`homes` integer NOT NULL,
	`price_cents` integer NOT NULL,
	`saved_minutes` real NOT NULL,
	PRIMARY KEY(`deal_id`, `homes`),
	FOREIGN KEY (`deal_id`) REFERENCES `deal`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `drive_time_cache` (
	`key` text PRIMARY KEY NOT NULL,
	`minutes` real NOT NULL,
	`is_estimate` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `engagement` (
	`klaviyo_event_id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`homeowner_id` text NOT NULL,
	`area_id` text NOT NULL,
	`deal_id` text,
	`channel` text NOT NULL,
	`occurred_at` integer NOT NULL,
	FOREIGN KEY (`homeowner_id`) REFERENCES `homeowner`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`area_id`) REFERENCES `area`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deal_id`) REFERENCES `deal`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `engagement_area` ON `engagement` (`area_id`,`kind`);--> statement-breakpoint
CREATE TABLE `flyer_batch` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`deal_id` text NOT NULL,
	`area_id` text NOT NULL,
	`handed_out` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`deal_id`) REFERENCES `deal`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`area_id`) REFERENCES `area`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `flyer_batch_code_unique` ON `flyer_batch` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `one_flyer_code_per_deal_area` ON `flyer_batch` (`deal_id`,`area_id`);--> statement-breakpoint
CREATE TABLE `geocode_cache` (
	`query` text PRIMARY KEY NOT NULL,
	`matched_address` text NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`area_id` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `homeowner` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`name` text NOT NULL,
	`email` text,
	`address` text NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`area_id` text NOT NULL,
	`signup_source` text NOT NULL,
	`alerts_on` integer DEFAULT false NOT NULL,
	`paused_until` integer,
	`is_fatigued` integer DEFAULT false NOT NULL,
	`klaviyo_profile_id` text,
	`is_simulated` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`area_id`) REFERENCES `area`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `homeowner_user_id_unique` ON `homeowner` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `homeowner_email_unique` ON `homeowner` (`email`);--> statement-breakpoint
CREATE INDEX `homeowner_area` ON `homeowner` (`area_id`);--> statement-breakpoint
CREATE TABLE `homeowner_service` (
	`homeowner_id` text NOT NULL,
	`service` text NOT NULL,
	PRIMARY KEY(`homeowner_id`, `service`),
	FOREIGN KEY (`homeowner_id`) REFERENCES `homeowner`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`metric` text NOT NULL,
	`homeowner_id` text NOT NULL,
	`deal_id` text,
	`properties` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` integer NOT NULL,
	`last_error` text,
	`sent_at` integer,
	FOREIGN KEY (`homeowner_id`) REFERENCES `homeowner`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`deal_id`) REFERENCES `deal`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `outbox_due` ON `outbox` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE TABLE `rank_snapshot` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`business_id` text NOT NULL,
	`area_id` text NOT NULL,
	`rank` integer NOT NULL,
	`engaged` integer NOT NULL,
	`joined` integer NOT NULL,
	`flyer_scans` integer NOT NULL,
	`taken_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `business`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`area_id`) REFERENCES `area`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `rank_snapshot_latest` ON `rank_snapshot` (`business_id`,`taken_at`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE TABLE `sync_cursor` (
	`metric` text PRIMARY KEY NOT NULL,
	`since` integer NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`role` text DEFAULT 'homeowner' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `visit` (
	`id` text PRIMARY KEY NOT NULL,
	`deal_id` text NOT NULL,
	`area_id` text NOT NULL,
	`channel` text NOT NULL,
	`visitor_id` text NOT NULL,
	`homeowner_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`deal_id`) REFERENCES `deal`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`area_id`) REFERENCES `area`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`homeowner_id`) REFERENCES `homeowner`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `one_visit_per_visitor` ON `visit` (`deal_id`,`channel`,`visitor_id`);