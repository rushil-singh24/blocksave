ALTER TABLE `homeowner` ADD `emails_stopped` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `homeowner` ADD `confirm_asked_at` integer;--> statement-breakpoint
ALTER TABLE `homeowner` ADD `confirm_alerts` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `homeowner` SET `emails_stopped` = true WHERE (SELECT `granted` FROM `consent` WHERE `consent`.`homeowner_id` = `homeowner`.`id` ORDER BY `created_at` DESC, `rowid` DESC LIMIT 1) = 0;
