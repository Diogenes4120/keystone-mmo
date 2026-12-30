CREATE TABLE `player_logins` (
	`subject` text PRIMARY KEY NOT NULL,
	`player` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `player_logins_player_unique` ON `player_logins` (`player`);