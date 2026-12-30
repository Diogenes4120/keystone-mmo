CREATE TABLE `civic_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`county` text NOT NULL,
	`slot` integer NOT NULL,
	`action` text NOT NULL,
	`subject` text NOT NULL,
	`amount` integer NOT NULL,
	`gold` integer NOT NULL,
	`started` integer NOT NULL,
	`finish` integer NOT NULL,
	`actor` text NOT NULL,
	`note` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `civic_city` ON `civic_orders` (`county`,`slot`,`started`);--> statement-breakpoint
CREATE INDEX `civic_group` ON `civic_orders` (`subject`,`action`);--> statement-breakpoint
CREATE TABLE `mail` (
	`id` text PRIMARY KEY NOT NULL,
	`sender` text NOT NULL,
	`recipient` text,
	`guild` text,
	`message` text NOT NULL,
	`sent` integer NOT NULL,
	`opened` integer
);
--> statement-breakpoint
CREATE INDEX `mail_guild` ON `mail` (`guild`,`sent`);--> statement-breakpoint
CREATE INDEX `mail_to` ON `mail` (`recipient`,`sent`);--> statement-breakpoint
CREATE INDEX `mail_from` ON `mail` (`sender`,`sent`);--> statement-breakpoint
CREATE TABLE `relations` (
	`first` text NOT NULL,
	`second` text NOT NULL,
	`status` text NOT NULL,
	`proposal` text,
	`proposer` text,
	`expires` integer,
	`changed` integer NOT NULL,
	`revision` text NOT NULL,
	PRIMARY KEY(`first`, `second`)
);
--> statement-breakpoint
CREATE INDEX `relations_second` ON `relations` (`second`);--> statement-breakpoint
ALTER TABLE `cities` ADD `protected_until` integer DEFAULT 0 NOT NULL;