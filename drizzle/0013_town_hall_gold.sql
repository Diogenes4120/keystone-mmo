ALTER TABLE `cities` ADD `gold_since` integer;--> statement-breakpoint
ALTER TABLE `upgrades` ADD `gold_cost` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE cities SET gold_since = unixepoch() WHERE gold_since IS NULL;
