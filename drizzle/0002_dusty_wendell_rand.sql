CREATE TABLE `job` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`customer_name` text NOT NULL,
	`address` text NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`area_id` text NOT NULL,
	`service_date` text NOT NULL,
	`window_start` text NOT NULL,
	`window_end` text NOT NULL,
	`deal_id` text,
	`is_simulated` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `business`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`area_id`) REFERENCES `area`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deal_id`) REFERENCES `deal`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `job_business` ON `job` (`business_id`,`service_date`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_deal_join` (
	`id` text PRIMARY KEY NOT NULL,
	`deal_id` text NOT NULL,
	`homeowner_id` text,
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
INSERT INTO `__new_deal_join`("id", "deal_id", "homeowner_id", "home_key", "name", "address", "lat", "lon", "wants_updates", "channel", "cancelled_at", "served_at", "created_at") SELECT "id", "deal_id", "homeowner_id", "home_key", "name", "address", "lat", "lon", "wants_updates", "channel", "cancelled_at", "served_at", "created_at" FROM `deal_join`;--> statement-breakpoint
DROP TABLE `deal_join`;--> statement-breakpoint
ALTER TABLE `__new_deal_join` RENAME TO `deal_join`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `one_active_join_per_home` ON `deal_join` (`deal_id`,`home_key`) WHERE "deal_join"."cancelled_at" is null;--> statement-breakpoint
ALTER TABLE `business` ADD `custom_service` text;--> statement-breakpoint
ALTER TABLE `business` ADD `setup_minutes_saved` integer DEFAULT 0 NOT NULL;