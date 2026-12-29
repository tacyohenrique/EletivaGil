CREATE TABLE `electiveClassrooms` (
	`electiveId` int NOT NULL,
	`classroomId` int NOT NULL,
	CONSTRAINT `electiveClassrooms_electiveId_classroomId_pk` PRIMARY KEY(`electiveId`,`classroomId`)
);
--> statement-breakpoint
-- Cada eletiva continua valendo para as mesmas salas de antes: todas do mesmo ano e curso
INSERT INTO `electiveClassrooms` (`electiveId`, `classroomId`) SELECT `electives`.`id`, `classrooms`.`id` FROM `electives` INNER JOIN `classrooms` ON `classrooms`.`year` = `electives`.`year` AND `classrooms`.`track` = `electives`.`track`;--> statement-breakpoint
ALTER TABLE `classrooms` ADD `canEnroll` boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- O 1º ano de DS não participava, por uma regra escrita no código
UPDATE `classrooms` SET `canEnroll` = false WHERE `year` = 1 AND `track` = 'DS';--> statement-breakpoint
ALTER TABLE `schoolYears` ADD `promotedAt` timestamp NULL;--> statement-breakpoint
CREATE INDEX `electiveClassrooms_classroomId_idx` ON `electiveClassrooms` (`classroomId`);