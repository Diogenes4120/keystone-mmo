CREATE TABLE `battle_losses` (
	`event` text NOT NULL,
	`county` text NOT NULL,
	`slot` integer NOT NULL,
	`side` text NOT NULL,
	`duty` text,
	`kind` text NOT NULL,
	`quantity` integer NOT NULL,
	`effective` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `loss_home` ON `battle_losses` (`county`,`slot`,`effective`);--> statement-breakpoint
CREATE INDEX `loss_duty` ON `battle_losses` (`duty`);--> statement-breakpoint
CREATE INDEX `loss_event` ON `battle_losses` (`event`);--> statement-breakpoint
ALTER TABLE `castle_events` ADD `impact` integer;--> statement-breakpoint
ALTER TABLE `castle_events` ADD `settled` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `castle_events` ADD `force` text;--> statement-breakpoint
ALTER TABLE `castle_events` ADD `outcome` text;--> statement-breakpoint
CREATE INDEX `incoming_battles` ON `castle_events` (`settled`,`impact`);
--> statement-breakpoint
-- Commit casualties and release affected unsold goods atomically with impact.
CREATE TRIGGER resolve_battle AFTER UPDATE OF settled ON castle_events
WHEN OLD.settled=0 AND NEW.settled=1
BEGIN
  INSERT INTO battle_losses(event,county,slot,side,duty,kind,quantity,effective)
  SELECT NEW.id,value->>'$.county',value->>'$.slot',value->>'$.side',value->>'$.duty',
         value->>'$.kind',value->>'$.quantity',
         CASE WHEN value->>'$.side'='attack' THEN NEW.returned ELSE NEW.impact END
  FROM json_each(NEW.outcome,'$.fallen');
  UPDATE market_offers SET canceled=NEW.impact
  WHERE NEW.haul IS NOT NULL AND county=NEW.destination AND slot=NEW.target AND canceled IS NULL
  AND json_extract(NEW.haul,'$.'||good)>0
  AND NOT EXISTS(SELECT 1 FROM shipments WHERE id='m:'||market_offers.id);
END;
