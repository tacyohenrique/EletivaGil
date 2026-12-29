import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  InsertUser,
  classrooms,
  electiveClassrooms,
  electives,
  enrollments,
  schoolYears,
  studentSessions,
  students,
  users,
  type Classroom,
  type Elective,
  type Enrollment,
  type Student,
} from "../drizzle/schema";
import { ENV } from "./_core/env";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      const conexoes = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 15_000 });
      // O Neon encerra conexões paradas. Sem este aviso tratado, o servidor cairia junto
      conexoes.on("error", erro => console.warn("[Database] Conexão parada encerrada:", erro.message));
      _db = drizzle(conexoes);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// ─── School Years (Anos letivos) ─────────────────────────────────────────────
/** O maior ano aberto é o atual. Entra direto nas consultas, sem uma ida extra ao banco. */
export const anoAtual = sql<number>`(select max(${schoolYears.year}) from ${schoolYears})`;

/** Do mais novo para o mais antigo: o primeiro é o ano atual. */
export async function getSchoolYears(): Promise<number[]> {
  const db = await getDb();
  if (!db) return [];
  const anos = await db.select({ year: schoolYears.year }).from(schoolYears).orderBy(desc(schoolYears.year));
  return anos.map(({ year }) => year);
}

// ─── Users (Manus OAuth) ─────────────────────────────────────────────────────
export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;

  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};

  const textFields = ["name", "email", "loginMethod"] as const;
  for (const field of textFields) {
    const value = user[field];
    if (value === undefined) continue;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  }

  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }

  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();

  await db.insert(users).values(values).onConflictDoUpdate({ target: users.openId, set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0] ?? undefined;
}

// ─── Students ────────────────────────────────────────────────────────────────
export async function getStudentByMatricula(matricula: string): Promise<Student | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(students).where(eq(students.matricula, matricula)).limit(1);
  return result[0] ?? undefined;
}

export async function getStudentById(id: number): Promise<Student | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(students).where(eq(students.id, id)).limit(1);
  return result[0] ?? undefined;
}

/** Ordem do português: sem isso, nomes com acento iriam para o fim da lista. */
const ordemDoNome = sql`${students.name} collate "pt-BR-x-icu"`;

/** Lista os alunos com a turma e a eletiva escolhida neste ano letivo, sem a data de nascimento. */
export async function getStudentsWithEnrollment() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: students.id,
      name: students.name,
      matricula: students.matricula,
      classroomId: students.classroomId,
      classroomName: classrooms.name,
      year: classrooms.year,
      track: classrooms.track,
      section: classrooms.section,
      electiveId: electives.id,
      electiveName: electives.name,
    })
    .from(students)
    .innerJoin(classrooms, eq(students.classroomId, classrooms.id))
    .leftJoin(enrollments, and(eq(enrollments.studentId, students.id), eq(enrollments.schoolYear, anoAtual)))
    .leftJoin(electives, eq(enrollments.electiveId, electives.id))
    .orderBy(classrooms.year, classrooms.track, classrooms.section, ordemDoNome);
}

// ─── Classrooms ──────────────────────────────────────────────────────────────
export async function getAllClassrooms(): Promise<Classroom[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(classrooms).orderBy(asc(classrooms.id));
}

export async function getClassroomById(id: number): Promise<Classroom | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(classrooms).where(eq(classrooms.id, id)).limit(1);
  return result[0] ?? undefined;
}

// ─── Electives ───────────────────────────────────────────────────────────────
export async function getAllElectives(): Promise<Elective[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(electives)
    .where(and(eq(electives.isActive, true), eq(electives.schoolYear, anoAtual))).orderBy(asc(electives.id));
}

/** Inclui as eletivas desativadas, para a administração poder reativá-las. */
export async function getElectivesForAdmin(schoolYear?: number): Promise<Elective[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(electives).where(eq(electives.schoolYear, schoolYear ?? anoAtual)).orderBy(asc(electives.id));
}

export async function getElectiveById(id: number): Promise<Elective | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(electives).where(eq(electives.id, id)).limit(1);
  return result[0] ?? undefined;
}

export async function updateElective(
  id: number,
  data: Partial<Pick<Elective, "name" | "teacherName" | "description" | "maxStudents" | "isActive">>,
  salas?: number[]
) {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível");
  return db.transaction(async tx => {
    const [atual] = await tx.select().from(electives)
      .where(and(eq(electives.id, id), eq(electives.schoolYear, anoAtual))).for("update");
    if (!atual) return { status: "ausente" } as const;
    if (data.maxStudents !== undefined) {
      const inscritos = await tx.select({ id: enrollments.id }).from(enrollments)
        .where(eq(enrollments.electiveId, id)).for("update");
      if (inscritos.length > data.maxStudents) {
        return { status: "lotada", inscritos: inscritos.length } as const;
      }
    }
    if (salas) {
      const antes = await tx.select().from(electiveClassrooms).where(eq(electiveClassrooms.electiveId, id));
      const saem = antes.map(s => s.classroomId).filter(s => !salas.includes(s));
      const [preso] = saem.length === 0 ? [] : await tx.select({ sala: classrooms }).from(enrollments)
        .innerJoin(students, eq(students.id, enrollments.studentId))
        .innerJoin(classrooms, eq(classrooms.id, students.classroomId))
        .where(and(eq(enrollments.electiveId, id), inArray(students.classroomId, saem))).limit(1);
      if (preso) return { status: "sala_com_inscritos", sala: preso.sala } as const;
      await tx.delete(electiveClassrooms).where(eq(electiveClassrooms.electiveId, id));
      if (salas.length > 0) {
        await tx.insert(electiveClassrooms).values(salas.map(classroomId => ({ electiveId: id, classroomId })));
      }
    }
    if (Object.keys(data).length > 0) await tx.update(electives).set(data).where(eq(electives.id, id));
    return { status: "salva" } as const;
  }, { isolationLevel: "read committed" });
}

// ─── Enrollments ─────────────────────────────────────────────────────────────
/** Inscrição do aluno neste ano letivo. */
export async function getEnrollmentsByStudent(studentId: number): Promise<Enrollment[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(enrollments)
    .where(and(eq(enrollments.studentId, studentId), eq(enrollments.schoolYear, anoAtual)));
}

export async function getEnrollmentsByElective(electiveId: number): Promise<Enrollment[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(enrollments).where(eq(enrollments.electiveId, electiveId));
}

export async function countEnrollmentsByElective(electiveId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  const result = await db
    .select({ count: sql<number>`count(*)` })
    .from(enrollments)
    .where(eq(enrollments.electiveId, electiveId));
  return Number(result[0]?.count ?? 0);
}

export async function getAllEnrollmentCounts(): Promise<Record<number, number>> {
  const db = await getDb();
  if (!db) return {};
  const result = await db
    .select({
      electiveId: enrollments.electiveId,
      count: sql<number>`count(*)`,
    })
    .from(enrollments)
    .groupBy(enrollments.electiveId);
  const counts: Record<number, number> = {};
  for (const row of result) {
    counts[row.electiveId] = Number(row.count);
  }
  return counts;
}

/** Guarda a turma do dia da inscrição: trocar de turma depois não muda os anos anteriores. */
export const turmaDoAluno = (studentId: number) =>
  sql<number>`(select ${students.classroomId} from ${students} where ${students.id} = ${studentId})`;

/** A eletiva precisa estar liberada para a sala em que o aluno está agora. */
export const salaPodeEscolher = (studentId: number, electiveId: number, ano: number) =>
  and(
    eq(electiveClassrooms.electiveId, electiveId),
    eq(electiveClassrooms.classroomId, turmaDoAluno(studentId)),
    eq(classrooms.year, ano),
    eq(classrooms.canEnroll, true),
  );

export async function enrollStudent(studentId: number, electiveId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível");

  return db.transaction(async tx => {
    // A primeira leitura comum deve acontecer só depois de obter o bloqueio.
    const [elective] = await tx.select().from(electives)
      .where(and(eq(electives.id, electiveId), eq(electives.schoolYear, anoAtual))).for("update");
    if (!elective?.isActive) return "unavailable" as const;
    const [liberada] = await tx.select({ id: classrooms.id }).from(electiveClassrooms)
      .innerJoin(classrooms, eq(classrooms.id, electiveClassrooms.classroomId))
      .where(salaPodeEscolher(studentId, electiveId, elective.year)).limit(1).for("update");
    if (!liberada) return "other_classroom" as const;

    const inscritos = await tx.select({ id: enrollments.id })
      .from(enrollments).where(eq(enrollments.electiveId, electiveId)).for("update");
    if (inscritos.length >= elective.maxStudents) return "full" as const;

    // O índice único do aluno no ano decide quando dois cliques chegam juntos
    const gravadas = await tx.insert(enrollments).values({
      studentId, electiveId, schoolYear: elective.schoolYear, classroomId: turmaDoAluno(studentId),
    }).onConflictDoNothing().returning({ id: enrollments.id });
    return gravadas.length === 1 ? ("enrolled" as const) : ("already_enrolled" as const);
  }, { isolationLevel: "read committed" });
}

export async function unenrollStudent(studentId: number, electiveId: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db
    .delete(enrollments)
    .where(and(
      eq(enrollments.studentId, studentId),
      eq(enrollments.electiveId, electiveId),
      eq(enrollments.schoolYear, anoAtual)
    ));
}

export async function isStudentEnrolled(studentId: number, electiveId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const result = await db
    .select()
    .from(enrollments)
    .where(and(
      eq(enrollments.studentId, studentId),
      eq(enrollments.electiveId, electiveId),
      eq(enrollments.schoolYear, anoAtual)
    ))
    .limit(1);
  return result.length > 0;
}

/** Neste ano vale a turma de hoje; nos anteriores, a turma guardada na inscrição. */
const turmaNoAno = sql<number>`case when ${enrollments.schoolYear} = ${anoAtual}
  then ${students.classroomId} else ${enrollments.classroomId} end`;

export async function getEnrollmentsWithStudentsByElective(electiveId: number) {
  const db = await getDb();
  if (!db) return [];
  const result = await db
    .select({
      enrollmentId: enrollments.id,
      enrolledAt: enrollments.enrolledAt,
      studentId: students.id,
      studentName: students.name,
      studentMatricula: students.matricula,
      classroomId: turmaNoAno,
    })
    .from(enrollments)
    .innerJoin(students, eq(enrollments.studentId, students.id))
    .where(eq(enrollments.electiveId, electiveId)).orderBy(asc(enrollments.id));
  return result;
}

export async function getFullEnrollmentReport(schoolYear?: number) {
  const db = await getDb();
  if (!db) return [];
  const result = await db
    .select({
      enrollmentId: enrollments.id,
      enrolledAt: enrollments.enrolledAt,
      studentId: students.id,
      studentName: students.name,
      studentMatricula: students.matricula,
      classroomId: classrooms.id,
      classroomName: classrooms.name,
      classroomYear: classrooms.year,
      classroomTrack: classrooms.track,
      classroomSection: classrooms.section,
      electiveId: electives.id,
      electiveName: electives.name,
      teacherName: electives.teacherName,
      electiveYear: electives.year,
    })
    .from(enrollments)
    .innerJoin(students, eq(enrollments.studentId, students.id))
    .innerJoin(classrooms, eq(classrooms.id, turmaNoAno))
    .innerJoin(electives, eq(enrollments.electiveId, electives.id))
    .where(eq(enrollments.schoolYear, schoolYear ?? anoAtual)).orderBy(asc(enrollments.id));
  return result;
}

// ─── Student Sessions ────────────────────────────────────────────────────────
export async function createStudentSession(studentId: number, token: string, expiresAt: Date) {
  const db = await getDb();
  if (!db) return;
  await db.delete(studentSessions).where(lt(studentSessions.expiresAt, new Date()));
  await db.insert(studentSessions).values({ studentId, token, expiresAt });
}

export async function getStudentSessionByToken(token: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(studentSessions)
    .where(eq(studentSessions.token, token))
    .limit(1);
  return result[0] ?? undefined;
}

export async function deleteStudentSession(token: string) {
  const db = await getDb();
  if (!db) return;
  await db.delete(studentSessions).where(eq(studentSessions.token, token));
}
