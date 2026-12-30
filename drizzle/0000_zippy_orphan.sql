CREATE TABLE `cities` (
	`county` text NOT NULL,
	`player` text NOT NULL,
	`slot` integer NOT NULL,
	`name` text NOT NULL,
	PRIMARY KEY(`county`, `player`),
	CONSTRAINT "five_players" CHECK("cities"."slot" IN (1,2,3,4,5))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `county_slot` ON `cities` (`county`,`slot`);