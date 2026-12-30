CREATE TABLE `castle_events` (
	`id` text PRIMARY KEY NOT NULL,
	`action` text NOT NULL,
	`origin` text NOT NULL,
	`sender` integer NOT NULL,
	`destination` text NOT NULL,
	`target` integer NOT NULL,
	`happened` integer NOT NULL,
	`returned` integer NOT NULL,
	`kind` text NOT NULL,
	`quantity` integer NOT NULL,
	`attack` integer NOT NULL,
	`defense` integer NOT NULL,
	`hp` integer NOT NULL,
	`damage` integer NOT NULL,
	`good` text NOT NULL,
	`amount` integer NOT NULL,
	`stone` integer NOT NULL,
	`lumber` integer NOT NULL,
	CONSTRAINT "castle_action" CHECK("castle_events"."action" IN ('siege','loot','repair')),
	CONSTRAINT "loot_blocked" CHECK("castle_events"."amount"=0 OR ("castle_events"."action"='loot' AND "castle_events"."hp"=0 AND "castle_events"."attack">"castle_events"."defense"))
);
--> statement-breakpoint
CREATE INDEX `castle_home` ON `castle_events` (`origin`,`sender`,`returned`);--> statement-breakpoint
CREATE INDEX `castle_target` ON `castle_events` (`destination`,`target`,`happened`);