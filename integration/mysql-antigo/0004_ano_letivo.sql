CREATE TABLE `schoolYears` (
	`year` smallint NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `schoolYears_year` PRIMARY KEY(`year`)
);
--> statement-breakpoint
-- O ano dos dados que já existem vem da última inscrição, e não do dia da atualização
INSERT INTO `schoolYears` (`year`) SELECT COALESCE(
	(SELECT YEAR(MAX(`enrolledAt`)) FROM `enrollments`),
	(SELECT YEAR(MAX(`startDate`)) FROM `enrollmentPeriods`),
	(SELECT YEAR(MAX(`createdAt`)) FROM `electives`),
	YEAR(NOW())
);--> statement-breakpoint
ALTER TABLE `electives` ADD `schoolYear` smallint NOT NULL;--> statement-breakpoint
UPDATE `electives` SET `schoolYear` = (SELECT MAX(`year`) FROM `schoolYears`), `updatedAt` = `updatedAt`;--> statement-breakpoint
ALTER TABLE `enrollmentPeriods` ADD `schoolYear` smallint NOT NULL;--> statement-breakpoint
UPDATE `enrollmentPeriods` SET `schoolYear` = (SELECT MAX(`year`) FROM `schoolYears`), `updatedAt` = `updatedAt`;--> statement-breakpoint
ALTER TABLE `enrollments` ADD `schoolYear` smallint NOT NULL;--> statement-breakpoint
ALTER TABLE `enrollments` ADD `classroomId` int NOT NULL;--> statement-breakpoint
UPDATE `enrollments` INNER JOIN `students` ON `students`.`id` = `enrollments`.`studentId` SET `enrollments`.`schoolYear` = (SELECT MAX(`year`) FROM `schoolYears`), `enrollments`.`classroomId` = `students`.`classroomId`;--> statement-breakpoint
ALTER TABLE `enrollments` ADD CONSTRAINT `enrollments_student_year_unique` UNIQUE(`studentId`,`schoolYear`);--> statement-breakpoint
ALTER TABLE `enrollments` DROP INDEX `enrollments_studentId_unique`;
