CREATE TABLE `vehicle_builds` (
	`id` text PRIMARY KEY NOT NULL,
	`county` text NOT NULL,
	`slot` integer NOT NULL,
	`vehicle` text NOT NULL,
	`finish` integer NOT NULL,
	`first_material` text NOT NULL,
	`first_amount` integer NOT NULL,
	`second_material` text NOT NULL,
	`second_amount` integer NOT NULL,
	CONSTRAINT "vehicle_type" CHECK("vehicle_builds"."vehicle" IN ('wagon','caravel'))
);
--> statement-breakpoint
CREATE INDEX `fleet` ON `vehicle_builds` (`county`,`slot`,`vehicle`,`finish`);