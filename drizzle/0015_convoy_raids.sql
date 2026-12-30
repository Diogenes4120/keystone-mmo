CREATE TABLE `convoy_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`shipment` text NOT NULL,
	`county` text NOT NULL,
	`slot` integer NOT NULL,
	`commander` text NOT NULL,
	`action` text NOT NULL,
	`started` integer NOT NULL,
	`returned` integer NOT NULL,
	`kind` text NOT NULL,
	`quantity` integer NOT NULL,
	`power` integer NOT NULL,
	`vehicles` integer NOT NULL,
	`cargo` integer NOT NULL,
	CONSTRAINT "convoy_role" CHECK("convoy_orders"."action" IN ('raid','escort'))
);
--> statement-breakpoint
CREATE INDEX `convoy_home` ON `convoy_orders` (`county`,`slot`,`returned`);--> statement-breakpoint
CREATE INDEX `convoy_join` ON `convoy_orders` (`shipment`);--> statement-breakpoint
CREATE UNIQUE INDEX `one_interception` ON `convoy_orders` (`shipment`) WHERE "convoy_orders"."action"='raid';--> statement-breakpoint
ALTER TABLE `castle_events` ADD `haul` text;
--> statement-breakpoint
-- Unsold inventory is still physically present. Release listings for any
-- resource taken in a siege as part of the same transaction.
CREATE TRIGGER release_looted_lots AFTER INSERT ON castle_events
WHEN NEW.haul IS NOT NULL
BEGIN
  UPDATE market_offers SET canceled=NEW.happened
  WHERE county=NEW.destination AND slot=NEW.target AND canceled IS NULL
  AND json_extract(NEW.haul,'$.'||good)>0
  AND NOT EXISTS(SELECT 1 FROM shipments WHERE id='m:'||market_offers.id);
END;
