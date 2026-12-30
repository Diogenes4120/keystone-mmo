CREATE TABLE `shipments` (
	`id` text PRIMARY KEY NOT NULL,
	`origin` text NOT NULL,
	`sender` integer NOT NULL,
	`destination` text NOT NULL,
	`recipient` integer NOT NULL,
	`vehicle` text NOT NULL,
	`good` text NOT NULL,
	`amount` integer NOT NULL,
	`departure` integer NOT NULL,
	`arrival` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `departing` ON `shipments` (`origin`,`sender`,`departure`);--> statement-breakpoint
CREATE INDEX `arriving` ON `shipments` (`destination`,`recipient`,`arrival`);--> statement-breakpoint
ALTER TABLE `cities` ADD `founded` integer;