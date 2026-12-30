CREATE TABLE `military_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`county` text NOT NULL,
	`slot` integer NOT NULL,
	`kind` text NOT NULL,
	`quantity` integer NOT NULL,
	`started` integer NOT NULL,
	`seconds` integer NOT NULL,
	`finish` integer NOT NULL,
	`first_material` text NOT NULL,
	`first_amount` integer NOT NULL,
	`second_material` text NOT NULL,
	`second_amount` integer NOT NULL,
	CONSTRAINT "military_quantity" CHECK("military_orders"."quantity" BETWEEN 1 AND 100 AND "military_orders"."seconds" > 0)
);
--> statement-breakpoint
CREATE INDEX `garrison` ON `military_orders` (`county`,`slot`,`finish`);--> statement-breakpoint
CREATE UNIQUE INDEX `one_barracks` ON `military_orders` (`county`,`slot`) WHERE kind = 'barracks';