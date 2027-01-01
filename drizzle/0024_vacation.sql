CREATE TABLE town_activity(player TEXT PRIMARY KEY, seen INTEGER NOT NULL);
INSERT INTO town_activity SELECT DISTINCT player,unixepoch() FROM cities WHERE player<>'';
CREATE TABLE holidays(county TEXT, slot INTEGER, player TEXT, started INTEGER, ended INTEGER, PRIMARY KEY(county,slot,started));
CREATE UNIQUE INDEX one_break ON holidays(county,slot) WHERE ended IS NULL;
CREATE INDEX player_break ON holidays(player,ended);
CREATE TABLE retired_towns(id INTEGER PRIMARY KEY,county TEXT,slot INTEGER,founded INTEGER,ended INTEGER,seat TEXT);
CREATE TRIGGER new_activity AFTER INSERT ON cities WHEN instr(NEW.county,' · ')=0 BEGIN
 INSERT INTO town_activity VALUES(NEW.player,unixepoch()) ON CONFLICT(player) DO UPDATE SET seen=unixepoch();
END;
CREATE TRIGGER protect_upgrades BEFORE INSERT ON upgrades
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.county AND slot=NEW.slot)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
CREATE TRIGGER protect_vehicle_builds BEFORE INSERT ON vehicle_builds
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.county AND slot=NEW.slot)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
CREATE TRIGGER protect_military_orders BEFORE INSERT ON military_orders
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.county AND slot=NEW.slot)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
CREATE TRIGGER protect_garrison_moves BEFORE INSERT ON garrison_moves
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.county AND slot=NEW.slot)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
CREATE TRIGGER protect_naval_orders BEFORE INSERT ON naval_orders
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.county AND slot=NEW.slot)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
CREATE TRIGGER protect_market_offers BEFORE INSERT ON market_offers
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.county AND slot=NEW.slot)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
CREATE TRIGGER protect_convoy_orders BEFORE INSERT ON convoy_orders
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.county AND slot=NEW.slot)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
CREATE TRIGGER protect_civic_orders BEFORE INSERT ON civic_orders
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.county AND slot=NEW.slot)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
CREATE TRIGGER protect_castle_events BEFORE INSERT ON castle_events
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.origin AND slot=NEW.sender) OR (county=NEW.destination AND slot=NEW.target)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
CREATE TRIGGER protect_deployments BEFORE INSERT ON deployments
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.origin AND slot=NEW.sender) OR (county=NEW.destination AND slot=NEW.target)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
CREATE TRIGGER protect_spy_missions BEFORE INSERT ON spy_missions
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.origin AND slot=NEW.sender) OR (county=NEW.destination AND slot=NEW.target)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
CREATE TRIGGER protect_shipments BEFORE INSERT ON shipments
WHEN EXISTS(SELECT 1 FROM holidays WHERE ended IS NULL AND ((county=NEW.origin AND slot=NEW.sender) OR (county=NEW.destination AND slot=NEW.recipient)))
BEGIN SELECT RAISE(ABORT,'Town on vacation'); END;
-- Preserve the opposite side of settled trades and battles under an unreachable key.
CREATE TRIGGER retire_home BEFORE DELETE ON cities WHEN instr(OLD.county,' · ')=0 BEGIN
 INSERT INTO retired_towns(county,slot,founded,ended,seat)
 SELECT OLD.county,OLD.slot,MAX(COALESCE(OLD.founded,0),COALESCE(OLD.gold_since,0)),unixepoch(),
 (SELECT county FROM cities WHERE player=OLD.player AND instr(county,' · ')>0 LIMIT 1);
 UPDATE market_offers SET canceled=unixepoch() WHERE seller=OLD.player AND canceled IS NULL
 AND NOT EXISTS(SELECT 1 FROM shipments WHERE id='m:'||market_offers.id);
 UPDATE cities SET player='' WHERE player=OLD.player AND instr(county,' · ')>0;
 UPDATE upgrades SET county='retired:'||(SELECT max(id) FROM retired_towns) WHERE county=OLD.county AND slot=OLD.slot;
 UPDATE vehicle_builds SET county='retired:'||(SELECT max(id) FROM retired_towns) WHERE county=OLD.county AND slot=OLD.slot;
 UPDATE military_orders SET county='retired:'||(SELECT max(id) FROM retired_towns) WHERE county=OLD.county AND slot=OLD.slot;
 UPDATE garrison_moves SET county='retired:'||(SELECT max(id) FROM retired_towns) WHERE county=OLD.county AND slot=OLD.slot;
 UPDATE naval_orders SET county='retired:'||(SELECT max(id) FROM retired_towns) WHERE county=OLD.county AND slot=OLD.slot;
 UPDATE market_offers SET county='retired:'||(SELECT max(id) FROM retired_towns) WHERE county=OLD.county AND slot=OLD.slot;
 UPDATE convoy_orders SET county='retired:'||(SELECT max(id) FROM retired_towns) WHERE county=OLD.county AND slot=OLD.slot;
 UPDATE battle_losses SET county='retired:'||(SELECT max(id) FROM retired_towns) WHERE county=OLD.county AND slot=OLD.slot;
 UPDATE civic_orders SET county='retired:'||(SELECT max(id) FROM retired_towns) WHERE county=OLD.county AND slot=OLD.slot;
 UPDATE castle_events SET origin='retired:'||(SELECT max(id) FROM retired_towns) WHERE origin=OLD.county AND sender=OLD.slot;
 UPDATE castle_events SET destination='retired:'||(SELECT max(id) FROM retired_towns) WHERE destination=OLD.county AND target=OLD.slot;
 UPDATE deployments SET origin='retired:'||(SELECT max(id) FROM retired_towns) WHERE origin=OLD.county AND sender=OLD.slot;
 UPDATE deployments SET destination='retired:'||(SELECT max(id) FROM retired_towns) WHERE destination=OLD.county AND target=OLD.slot;
 UPDATE spy_missions SET origin='retired:'||(SELECT max(id) FROM retired_towns) WHERE origin=OLD.county AND sender=OLD.slot;
 UPDATE spy_missions SET destination='retired:'||(SELECT max(id) FROM retired_towns) WHERE destination=OLD.county AND target=OLD.slot;
 UPDATE shipments SET origin='retired:'||(SELECT max(id) FROM retired_towns) WHERE origin=OLD.county AND sender=OLD.slot;
 UPDATE shipments SET destination='retired:'||(SELECT max(id) FROM retired_towns) WHERE destination=OLD.county AND recipient=OLD.slot;
 UPDATE holidays SET county='retired:'||(SELECT max(id) FROM retired_towns) WHERE county=OLD.county AND slot=OLD.slot;
END;
