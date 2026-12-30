CREATE TABLE `garrison_moves` (
	`id` text PRIMARY KEY NOT NULL,
	`county` text NOT NULL,
	`slot` integer NOT NULL,
	`kind` text NOT NULL,
	`change` integer NOT NULL,
	`happened` integer NOT NULL,
	CONSTRAINT "move_nonzero" CHECK("garrison_moves"."change"<>0)
);
--> statement-breakpoint
CREATE INDEX `fortress_roster` ON `garrison_moves` (`county`,`slot`,`happened`);--> statement-breakpoint
ALTER TABLE `castle_events` ADD `escort` text;--> statement-breakpoint
ALTER TABLE `deployments` ADD `escort` text;--> statement-breakpoint
ALTER TABLE `deployments` ADD `march` integer DEFAULT 0 NOT NULL;