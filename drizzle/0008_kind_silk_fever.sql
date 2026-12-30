CREATE TABLE `deployments` (
	`id` text PRIMARY KEY NOT NULL,
	`guild` text NOT NULL,
	`rally` text,
	`origin` text NOT NULL,
	`sender` integer NOT NULL,
	`destination` text NOT NULL,
	`target` integer NOT NULL,
	`kind` text NOT NULL,
	`quantity` integer NOT NULL,
	`started` integer NOT NULL,
	`expires` integer NOT NULL,
	`recalled` integer,
	CONSTRAINT "valid_detachment" CHECK("deployments"."quantity">0 AND "deployments"."expires">"deployments"."started")
);
--> statement-breakpoint
CREATE INDEX `deployed_from` ON `deployments` (`origin`,`sender`);--> statement-breakpoint
CREATE INDEX `deployed_to` ON `deployments` (`destination`,`target`);--> statement-breakpoint
CREATE INDEX `guild_orders` ON `deployments` (`guild`,`rally`);--> statement-breakpoint
CREATE TABLE `guild_members` (
	`player` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `guild_roster` ON `guild_members` (`code`);--> statement-breakpoint
ALTER TABLE `castle_events` ADD `rally` text;--> statement-breakpoint
CREATE UNIQUE INDEX `castle_events_rally_unique` ON `castle_events` (`rally`);