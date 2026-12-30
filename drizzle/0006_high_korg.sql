ALTER TABLE `cities` ADD `storage_since` integer;
--> statement-breakpoint
UPDATE cities SET storage_since=unixepoch();
