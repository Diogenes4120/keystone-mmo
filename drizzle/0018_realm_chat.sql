CREATE TABLE `realm_feed` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`actor` text NOT NULL,
	`kind` text NOT NULL,
	`body` text NOT NULL,
	`sent` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `realm_source` ON `realm_feed` (`source`);--> statement-breakpoint
CREATE INDEX `realm_kind` ON `realm_feed` (`kind`,`seq`);--> statement-breakpoint
CREATE INDEX `realm_actor` ON `realm_feed` (`actor`,`sent`);
--> statement-breakpoint
-- An ordinary holding is a player's entry point. Estates are never new arrivals.
CREATE TRIGGER realm_welcome AFTER INSERT ON cities
WHEN NEW.founded IS NOT NULL AND instr(NEW.county,' · ')=0
 AND NOT EXISTS(SELECT 1 FROM cities c WHERE c.player=NEW.player
   AND instr(c.county,' · ')=0 AND c.rowid<>NEW.rowid)
BEGIN
  INSERT OR IGNORE INTO realm_feed(source,actor,kind,body,sent)
  VALUES('welcome:'||NEW.player,NEW.player,'welcome',NEW.county,NEW.founded);
END;
--> statement-breakpoint
-- Announce the signed-over holding, never a march or an unconfirmed battle.
CREATE TRIGGER realm_succession AFTER UPDATE OF awarded ON castle_events
WHEN OLD.awarded=0 AND NEW.awarded=1 AND NEW.prize=NEW.destination
 AND NEW.target=1 AND NEW.action='siege'
 AND (NEW.prize LIKE '% · Count' OR NEW.prize LIKE '% · King')
 AND EXISTS(SELECT 1 FROM cities c WHERE c.county=NEW.prize AND c.slot=1 AND c.player=NEW.commander)
BEGIN
  INSERT OR IGNORE INTO realm_feed(source,actor,kind,body,sent)
  VALUES('title:'||NEW.id,NEW.commander,'title',NEW.prize,NEW.returned);
END;
