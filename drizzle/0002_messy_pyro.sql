ALTER TABLE `pupils` ADD `external_id` text;--> statement-breakpoint
UPDATE `pupils` SET `external_id` = 'LEGACY-' || printf('%06d', `id`) WHERE `external_id` IS NULL OR TRIM(`external_id`) = '';--> statement-breakpoint
CREATE UNIQUE INDEX `pupils_external_id_unique` ON `pupils` (`external_id` COLLATE NOCASE);
