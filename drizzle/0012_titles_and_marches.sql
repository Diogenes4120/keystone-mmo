ALTER TABLE `castle_events` ADD `wiped` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `castle_events` ADD `prize` text;--> statement-breakpoint
ALTER TABLE `castle_events` ADD `commander` text;--> statement-breakpoint
ALTER TABLE `castle_events` ADD `defender` text;--> statement-breakpoint
ALTER TABLE `castle_events` ADD `awarded` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `title_awards` ON `castle_events` (`awarded`,`prize`,`returned`);--> statement-breakpoint
ALTER TABLE `deployments` ADD `land_bonus` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `deployments` ADD `commander` text;--> statement-breakpoint
ALTER TABLE `shipments` ADD `home_at` integer;--> statement-breakpoint
ALTER TABLE `shipments` ADD `merchant` text;--> statement-breakpoint
ALTER TABLE `shipments` ADD `customer` text;--> statement-breakpoint
ALTER TABLE `spy_missions` ADD `wiped` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `spy_missions` ADD `commander` text;