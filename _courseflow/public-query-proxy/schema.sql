CREATE TABLE `alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`watch` text NOT NULL,
	`payload` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`due` integer NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`watch`) REFERENCES `watches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `retry` ON `alerts` (`due`);--> statement-breakpoint
CREATE TABLE `clock` (
	`id` text PRIMARY KEY NOT NULL,
	`stamp` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`endpoint` text NOT NULL,
	`subscription` text NOT NULL,
	`renewed` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `devices_endpoint_unique` ON `devices` (`endpoint`);--> statement-breakpoint
CREATE TABLE `watches` (
	`id` text PRIMARY KEY NOT NULL,
	`device` text NOT NULL,
	`term` text NOT NULL,
	`code` text NOT NULL,
	`crn` text NOT NULL,
	`threshold` integer NOT NULL,
	`mode` text NOT NULL,
	`available` integer,
	`observed` integer DEFAULT 0 NOT NULL,
	`missing` integer DEFAULT 0 NOT NULL,
	`due` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`device`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `queue` ON `watches` (`due`);--> statement-breakpoint
CREATE INDEX `grouped` ON `watches` (`term`,`code`);--> statement-breakpoint
CREATE INDEX `bydevice` ON `watches` (`device`);