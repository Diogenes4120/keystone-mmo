CREATE TABLE `upgrades` (
	`county` text NOT NULL,
	`slot` integer NOT NULL,
	`good` text NOT NULL,
	`level` integer NOT NULL,
	`built` integer NOT NULL,
	`increment` real NOT NULL,
	`first_material` text NOT NULL,
	`first_amount` integer NOT NULL,
	`second_material` text NOT NULL,
	`second_amount` integer NOT NULL,
	PRIMARY KEY(`county`, `slot`, `good`, `level`),
	CONSTRAINT "level_range" CHECK("upgrades"."level" BETWEEN 2 AND 50)
);
