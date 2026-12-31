-- Store the transition time once. New cities use the new rate from founding.
ALTER TABLE cities ADD COLUMN workers_since INTEGER;
--> statement-breakpoint
UPDATE cities SET workers_since=unixepoch();
