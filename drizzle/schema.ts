import {
  boolean, date, index, integer, pgEnum, pgTable, primaryKey, smallint, text, timestamp, unique, varchar,
} from "drizzle-orm/pg-core";

export const papel = pgEnum("role", ["user", "admin"]);
export const curso = pgEnum("track", ["ADM", "DS"]);
// Guarda o instante com fuso: o servidor e o banco podem estar em lugares diferentes
const momento = (nome: string) => timestamp(nome, { withTimezone: true });

// ─── Users (Manus OAuth, for admin access) ───────────────────────────────────
export const users = pgTable("users", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: papel("role").default("user").notNull(),
  createdAt: momento("createdAt").defaultNow().notNull(),
  updatedAt: momento("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
  lastSignedIn: momento("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// ─── Classrooms (Turmas) ─────────────────────────────────────────────────────
export const classrooms = pgTable("classrooms", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  number: integer("number").notNull(), // 1–12
  year: smallint("year").notNull(), // 1, 2, 3
  track: curso("track").notNull(),
  section: varchar("section", { length: 4 }).notNull(), // A, B
  name: varchar("name", { length: 64 }).notNull(), // SPARTTA, ELECTRA, etc.
  color: varchar("color", { length: 32 }).notNull(), // VERMELHA, AZUL, etc.
  colorHex: varchar("colorHex", { length: 16 }).notNull(), // #hex value
  canEnroll: boolean("canEnroll").default(true).notNull(), // Participa das eletivas
  createdAt: momento("createdAt").defaultNow().notNull(),
});

export type Classroom = typeof classrooms.$inferSelect;

// ─── School Years (Anos letivos) ─────────────────────────────────────────────
// O maior ano é o atual. Os anteriores ficam guardados só para consulta.
export const schoolYears = pgTable("schoolYears", {
  year: smallint("year").primaryKey(), // 2026, 2027...
  promotedAt: momento("promotedAt"), // Quando os alunos passaram de ano. Vazio, ainda não passaram
  createdAt: momento("createdAt").defaultNow().notNull(),
});

// ─── Students (Alunos) ───────────────────────────────────────────────────────
export const students = pgTable("students", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  matricula: varchar("matricula", { length: 20 }).notNull().unique(),
  name: varchar("name", { length: 128 }).notNull(),
  birthDate: date("birthDate", { mode: "date" }).notNull(),
  classroomId: integer("classroomId").notNull(),
  isAdmin: boolean("isAdmin").default(false).notNull(),
  createdAt: momento("createdAt").defaultNow().notNull(),
});

export type Student = typeof students.$inferSelect;
export type InsertStudent = typeof students.$inferInsert;

// ─── Electives (Eletivas) ────────────────────────────────────────────────────
export const electives = pgTable("electives", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  schoolYear: smallint("schoolYear").notNull(),
  name: varchar("name", { length: 128 }).notNull(),
  teacherName: varchar("teacherName", { length: 128 }).notNull(),
  description: text("description"),
  // Ano e curso organizam o painel. Quem pode escolher está em electiveClassrooms
  year: smallint("year").notNull(), // 1, 2, 3
  track: curso("track").notNull(), // Track (ADM or DS)
  maxStudents: integer("maxStudents").default(45).notNull(),
  isActive: boolean("isActive").default(true).notNull(),
  createdAt: momento("createdAt").defaultNow().notNull(),
  updatedAt: momento("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export type Elective = typeof electives.$inferSelect;
export type InsertElective = typeof electives.$inferInsert;

// ─── Elective Classrooms (Salas que podem escolher cada eletiva) ─────────────
export const electiveClassrooms = pgTable("electiveClassrooms", {
  electiveId: integer("electiveId").notNull(),
  classroomId: integer("classroomId").notNull(),
}, table => [
  primaryKey({ columns: [table.electiveId, table.classroomId] }),
  index("electiveClassrooms_classroomId_idx").on(table.classroomId),
]);

// ─── Enrollment Period (Período de Inscrições) ──────────────────────────────
export const enrollmentPeriods = pgTable("enrollmentPeriods", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  schoolYear: smallint("schoolYear").notNull(),
  year: smallint("year").notNull(), // 1, 2, 3
  startDate: momento("startDate").notNull(),
  endDate: momento("endDate").notNull(),
  isActive: boolean("isActive").default(true).notNull(),
  createdAt: momento("createdAt").defaultNow().notNull(),
  updatedAt: momento("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export type EnrollmentPeriod = typeof enrollmentPeriods.$inferSelect;
export type InsertEnrollmentPeriod = typeof enrollmentPeriods.$inferInsert;

// ─── Enrollments (Matrículas em Eletivas) ────────────────────────────────────
export const enrollments = pgTable("enrollments", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  studentId: integer("studentId").notNull(),
  electiveId: integer("electiveId").notNull(),
  schoolYear: smallint("schoolYear").notNull(),
  classroomId: integer("classroomId").notNull(), // Turma no dia da inscrição
  enrolledAt: momento("enrolledAt").defaultNow().notNull(),
}, table => [
  index("enrollments_electiveId_idx").on(table.electiveId),
  unique("enrollments_student_year_unique").on(table.studentId, table.schoolYear), // Uma eletiva por ano letivo
]);

export type Enrollment = typeof enrollments.$inferSelect;
export type InsertEnrollment = typeof enrollments.$inferInsert;

// ─── Admin Sessions (JWT-based for student admin) ────────────────────────────
export const studentSessions = pgTable("studentSessions", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  studentId: integer("studentId").notNull(),
  token: varchar("token", { length: 256 }).notNull().unique(),
  expiresAt: momento("expiresAt").notNull(),
  createdAt: momento("createdAt").defaultNow().notNull(),
});

export type StudentSession = typeof studentSessions.$inferSelect;

// ─── Audit Log (Log de Auditoria para Admin) ────────────────────────────────
export const auditLogs = pgTable("auditLogs", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  action: varchar("action", { length: 64 }).notNull(), // e.g., "create_elective", "delete_elective", "move_student"
  adminId: integer("adminId"), // Manus user ID (if admin)
  targetId: integer("targetId"), // ID of the affected resource (elective, student, etc.)
  targetType: varchar("targetType", { length: 32 }).notNull(), // e.g., "elective", "student"
  details: text("details"), // JSON details
  createdAt: momento("createdAt").defaultNow().notNull(),
});

export type AuditLog = typeof auditLogs.$inferSelect;
