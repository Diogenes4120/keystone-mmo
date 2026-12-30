CREATE TABLE `naval_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`county` text NOT NULL,
	`slot` integer NOT NULL,
	`kind` text NOT NULL,
	`started` integer NOT NULL,
	`finish` integer NOT NULL,
	`gold` integer NOT NULL,
	`iron` integer NOT NULL,
	`lumber` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `dockyard_orders` ON `naval_orders` (`county`,`slot`,`finish`);--> statement-breakpoint
CREATE TABLE `market_offers` (
	`id` text PRIMARY KEY NOT NULL,
	`county` text NOT NULL,
	`slot` integer NOT NULL,
	`seller` text NOT NULL,
	`good` text NOT NULL,
	`amount` integer NOT NULL,
	`price` integer NOT NULL,
	`vehicle` text NOT NULL,
	`posted` integer NOT NULL,
	`canceled` integer
);
--> statement-breakpoint
CREATE INDEX `seller_offers` ON `market_offers` (`county`,`slot`);--> statement-breakpoint
CREATE INDEX `public_offers` ON `market_offers` (`canceled`,`posted`);