import { and, asc, desc, eq, gt, gte, inArray, lt, ne, sql } from "drizzle-orm";
import {
  enrollmentPeriods,
  electives,
  enrollments,
  schoolYears,
  students,
  auditLogs,
  type InsertEnrollmentPeriod,
  type EnrollmentPeriod,
  type InsertElective,
} from "../drizzle/schema";
import { anoAtual, getDb, turmaDoAluno } from "./db";

// ─── School Year Functions ───────────────────────────────────────────────────
/**
 * Abre o ano seguinte ao atual. Nada é apagado: o que está no banco continua no ano em que foi feito.
 * Quem chama informa o ano, para dois cliques seguidos não abrirem dois anos.
 */
export async function abrirAnoLetivo(year: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível");
  return db.transaction(async tx => {
    const [atual] = await tx.select().from(schoolYears).orderBy(desc(schoolYears.year)).limit(1).for("update");
    if (atual && year !== atual.year + 1) return "fora_de_ordem" as const;
    if (year > new Date().getFullYear() + 1) return "cedo_demais" as const;

    const agora = new Date();
    const [aberto] = await tx.select().from(enrollmentPeriods).where(and(
      eq(enrollmentPeriods.schoolYear, anoAtual),
      eq(enrollmentPeriods.isActive, true),
      lt(enrollmentPeriods.startDate, agora),
      gt(enrollmentPeriods.endDate, agora)
    )).limit(1);
    if (aberto) return "inscricoes_abertas" as const;

    const [resultado] = await tx.insert(schoolYears).ignore().values({ year });
    return resultado.affectedRows === 1 ? ("aberto" as const) : ("fora_de_ordem" as const);
  });
}

// ─── Enrollment Period Functions ─────────────────────────────────────────────
export async function getEnrollmentPeriodByYear(year: number): Promise<EnrollmentPeriod | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(enrollmentPeriods)
    .where(and(
      eq(enrollmentPeriods.schoolYear, anoAtual),
      eq(enrollmentPeriods.year, year),
      eq(enrollmentPeriods.isActive, true),
      gte(enrollmentPeriods.endDate, new Date())
    ))
    .orderBy(asc(enrollmentPeriods.startDate))
    .limit(1);
  return result[0] ?? undefined;
}

export async function isEnrollmentPeriodActive(year: number): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const now = new Date();
  const period = await db
    .select()
    .from(enrollmentPeriods)
    .where(
      and(
        eq(enrollmentPeriods.schoolYear, anoAtual),
        eq(enrollmentPeriods.year, year),
        eq(enrollmentPeriods.isActive, true),
        lt(enrollmentPeriods.startDate, now),
        gt(enrollmentPeriods.endDate, now)
      )
    )
    .limit(1);
  return period.length > 0;
}

export async function getAllEnrollmentPeriods(schoolYear?: number): Promise<EnrollmentPeriod[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(enrollmentPeriods).where(eq(enrollmentPeriods.schoolYear, schoolYear ?? anoAtual));
}

type AlteracaoPeriodo = Partial<Pick<EnrollmentPeriod, "startDate" | "endDate" | "isActive">>;
type Periodo = { novo: Omit<InsertEnrollmentPeriod, "schoolYear"> } | { id: number; dados: AlteracaoPeriodo };

export async function salvarPeriodo(input: Periodo) {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível");

  // A tabela é pequena. Trave os períodos na mesma ordem até concluir a gravação.
  const gravar = () => db.transaction(async tx => {
    const todos = await tx.select().from(enrollmentPeriods)
      .where(eq(enrollmentPeriods.schoolYear, anoAtual)).orderBy(asc(enrollmentPeriods.id)).for("update");
    const atual = "id" in input ? todos.find(p => p.id === input.id) : undefined;
    if ("id" in input && !atual) return "ausente" as const;
    const periodo = "novo" in input ? input.novo : { ...atual!, ...input.dados };
    if (periodo.startDate >= periodo.endDate) return "invalido" as const;
    if (periodo.isActive !== false && todos.some(p =>
      p.id !== atual?.id && p.isActive && p.year === periodo.year &&
      p.startDate < periodo.endDate && p.endDate > periodo.startDate
    )) return "conflito" as const;

    if ("novo" in input) await tx.insert(enrollmentPeriods).values({ ...input.novo, schoolYear: anoAtual });
    else await tx.update(enrollmentPeriods).set(input.dados).where(eq(enrollmentPeriods.id, input.id));
    return "salvo" as const;
  }, { isolationLevel: "repeatable read" });

  try {
    return await gravar();
  } catch (erro) {
    // Na primeira inserção duas transações podem travar a mesma lacuna do índice.
    const falha = erro as { code?: string; cause?: { code?: string } };
    if ((falha.cause?.code ?? falha.code) !== "ER_LOCK_DEADLOCK") throw erro;
    return gravar();
  }
}

// ─── Elective Extended Functions ─────────────────────────────────────────────
export async function createElectiveExtended(data: Omit<InsertElective, "schoolYear">): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not initialized");
  const result = await db.insert(electives).values({ ...data, schoolYear: anoAtual });
  return result[0].insertId;
}

export async function deleteElective(id: number): Promise<"deleted" | "has_students" | "missing"> {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível");
  return db.transaction(async tx => {
    const [eletiva] = await tx.select().from(electives)
      .where(and(eq(electives.id, id), eq(electives.schoolYear, anoAtual))).for("update");
    if (!eletiva) return "missing" as const;
    const [inscrito] = await tx.select().from(enrollments).where(eq(enrollments.electiveId, id)).limit(1);
    if (inscrito) return "has_students" as const;
    await tx.delete(electives).where(eq(electives.id, id));
    return "deleted" as const;
  });
}

// ─── Student Enrollment Management ───────────────────────────────────────────
/** Inclui a eletiva desativada: o aluno precisa vê-la para cancelar e escolher outra. */
export async function getStudentEnrollment(studentId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select({
      id: electives.id,
      name: electives.name,
      teacherName: electives.teacherName,
      description: electives.description,
      maxStudents: electives.maxStudents,
      isActive: electives.isActive,
      enrolledAt: enrollments.enrolledAt,
    })
    .from(enrollments)
    .innerJoin(electives, eq(enrollments.electiveId, electives.id))
    .where(and(eq(enrollments.studentId, studentId), eq(enrollments.schoolYear, anoAtual)))
    .limit(1);
  return result[0] ?? undefined;
}

export async function moveStudentToElective(studentId: number, newElectiveId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível");

  // A troca só vale por inteiro: sem vaga no destino, o aluno continua onde estava
  return db.transaction(async tx => {
    const [elective] = await tx.select().from(electives)
      .where(and(eq(electives.id, newElectiveId), eq(electives.schoolYear, anoAtual))).for("update");
    if (!elective?.isActive) return "unavailable" as const;

    const [{ total }] = await tx.select({ total: sql<number>`count(*)` }).from(enrollments)
      .where(and(eq(enrollments.electiveId, newElectiveId), ne(enrollments.studentId, studentId)));
    if (Number(total) >= elective.maxStudents) return "full" as const;

    await tx.delete(enrollments)
      .where(and(eq(enrollments.studentId, studentId), eq(enrollments.schoolYear, elective.schoolYear)));
    await tx.insert(enrollments).values({
      studentId, electiveId: newElectiveId, schoolYear: elective.schoolYear, classroomId: turmaDoAluno(studentId),
    });
    return "moved" as const;
  });
}

export async function removeStudentFromElective(studentId: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.delete(enrollments)
    .where(and(eq(enrollments.studentId, studentId), eq(enrollments.schoolYear, anoAtual)));
}

// ─── Audit Log Functions ────────────────────────────────────────────────────
export async function logAuditAction(
  action: string,
  admin: { userId?: number; studentId?: number },
  targetId: number | undefined,
  targetType: string,
  details?: any
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.insert(auditLogs).values({
    action,
    adminId: admin.userId,
    targetId,
    targetType,
    details: JSON.stringify({ ...details, adminStudentId: admin.studentId }),
  });
}

type Detalhes = { adminStudentId?: number; electiveId?: number; name?: string } & Record<string, unknown>;

/** Traduz os ids do histórico em nomes, para a coordenação entender o que mudou. */
export async function getAuditLogs(limit = 100) {
  const db = await getDb();
  if (!db) return [];
  const logs = await db.select().from(auditLogs).orderBy(desc(auditLogs.id)).limit(limit);
  const registros = logs.map(log => ({ ...log, details: JSON.parse(log.details ?? "{}") as Detalhes }));

  const idsDeAlunos = registros.flatMap(({ details, targetId, targetType }) => [
    details.adminStudentId, targetType === "student" ? targetId : undefined,
  ]).filter((id): id is number => typeof id === "number");
  const idsDeEletivas = registros.flatMap(({ details, targetId, targetType }) => [
    details.electiveId, targetType === "elective" ? targetId : undefined,
  ]).filter((id): id is number => typeof id === "number");

  const alunos = idsDeAlunos.length === 0 ? [] : await db
    .select({ id: students.id, name: students.name }).from(students).where(inArray(students.id, idsDeAlunos));
  const listaDeEletivas = idsDeEletivas.length === 0 ? [] : await db
    .select({ id: electives.id, name: electives.name }).from(electives).where(inArray(electives.id, idsDeEletivas));
  const nomeDoAluno = new Map(alunos.map(a => [a.id, a.name]));
  const nomeDaEletiva = new Map(listaDeEletivas.map(e => [e.id, e.name]));

  return registros.map(({ id, action, targetId, targetType, details, createdAt }) => ({
    id,
    action,
    createdAt,
    admin: nomeDoAluno.get(details.adminStudentId ?? 0) ?? "Conta administrativa",
    student: targetType === "student" ? nomeDoAluno.get(targetId ?? 0) ?? null : null,
    elective: nomeDaEletiva.get(details.electiveId ?? (targetType === "elective" ? targetId ?? 0 : 0)) ?? details.name ?? null,
  }));
}
