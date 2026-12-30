CREATE TABLE `spy_missions` (
	`id` text PRIMARY KEY NOT NULL,
	`origin` text NOT NULL,
	`sender` integer NOT NULL,
	`destination` text NOT NULL,
	`target` integer NOT NULL,
	`kind` text NOT NULL,
	`skill` integer NOT NULL,
	`specialty` text NOT NULL,
	`departed` integer NOT NULL,
	`observed` integer NOT NULL,
	`returned` integer NOT NULL,
	`detected` integer NOT NULL,
	`report` text
);
--> statement-breakpoint
CREATE INDEX `spy_origin` ON `spy_missions` (`origin`,`sender`,`returned`);--> statement-breakpoint
CREATE INDEX `spy_target` ON `spy_missions` (`destination`,`target`,`observed`);--> statement-breakpoint
ALTER TABLE `upgrades` ADD `started` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `vehicle_builds` ADD `started` integer DEFAULT 0 NOT NULL;