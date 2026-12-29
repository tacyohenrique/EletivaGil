import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  classrooms, electiveClassrooms, electives, enrollments, schoolYears, studentSessions, students,
  type Classroom,
} from "../drizzle/schema";
import { anoAtual, getDb } from "./db";
import { haInscricoesAbertas } from "./db-extended";

type Banco = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Transacao = Parameters<Parameters<Banco["transaction"]>[0]>[0];
export type DadosDaSala = Pick<Classroom, "number" | "year" | "track" | "section" | "name" | "color" | "colorHex" | "canEnroll">;

export const rotuloDaSala = (s: Pick<Classroom, "year" | "section" | "track">) => `${s.year}° ${s.section} ${s.track}`;

async function banco() {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível");
  return db;
}

// ─── Salas ───────────────────────────────────────────────────────────────────
/** `usada` trava o ano, o curso e a letra: os relatórios antigos mostram a sala da época. */
export async function listarSalas() {
  const db = await getDb();
  if (!db) return [];
  const salas = await db.select().from(classrooms)
    .orderBy(asc(classrooms.year), asc(classrooms.track), asc(classrooms.section), asc(classrooms.id));
  const alunos = await db.select({
    id: students.classroomId,
    total: sql<number>`count(*)`,
    admins: sql<number>`sum(case when ${students.isAdmin} then 1 else 0 end)`,
  }).from(students).groupBy(students.classroomId);
  const inscritas = await db.selectDistinct({ id: enrollments.classroomId }).from(enrollments);

  const porSala = new Map(alunos.map(a => [a.id, a]));
  const comInscricao = new Set(inscritas.map(i => i.id));
  return salas.map(sala => {
    const studentCount = Number(porSala.get(sala.id)?.total ?? 0);
    return {
      ...sala,
      studentCount,
      adminCount: Number(porSala.get(sala.id)?.admins ?? 0),
      usada: studentCount > 0 || comInscricao.has(sala.id),
    };
  });
}

/** Aparecem na tela de entrada, que é pública: só ano, letra e curso. */
export async function salasQueNaoParticipam(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const salas = await db.select().from(classrooms).where(eq(classrooms.canEnroll, false))
    .orderBy(asc(classrooms.year), asc(classrooms.track), asc(classrooms.section));
  return Array.from(new Set(salas.map(rotuloDaSala)));
}

async function salaUsada(tx: Transacao, id: number) {
  const [aluno] = await tx.select({ id: students.id }).from(students).where(eq(students.classroomId, id)).limit(1);
  if (aluno) return true;
  const [inscricao] = await tx.select({ id: enrollments.id }).from(enrollments).where(eq(enrollments.classroomId, id)).limit(1);
  return !!inscricao;
}

const mesmaSala = (a: DadosDaSala, b: DadosDaSala) =>
  a.year === b.year && a.track === b.track && a.section === b.section;

/** Sem `id`, cria a sala. */
export async function salvarSala(dados: DadosDaSala, id?: number) {
  const db = await banco();
  return db.transaction(async tx => {
    // Uma gravação por vez: impede duas salas iguais criadas ao mesmo tempo
    await tx.execute(sql`lock table ${classrooms} in share row exclusive mode`);
    const todas = await tx.select().from(classrooms).orderBy(asc(classrooms.id)).for("update");
    const atual = todas.find(s => s.id === id);
    if (id !== undefined && !atual) return { status: "ausente" } as const;
    const mudou = !atual || !mesmaSala(atual, dados);
    if (mudou && todas.some(s => s.id !== id && mesmaSala(s, dados))) return { status: "repetida" } as const;

    if (!atual) {
      const [{ id: nova }] = await tx.insert(classrooms).values(dados).returning({ id: classrooms.id });
      return { status: "salva", id: nova } as const;
    }
    if (mudou && (await salaUsada(tx, atual.id))) return { status: "usada" } as const;
    await tx.update(classrooms).set(dados).where(eq(classrooms.id, atual.id));
    return { status: "salva", id: atual.id } as const;
  });
}

export async function excluirSala(id: number) {
  const db = await banco();
  return db.transaction(async tx => {
    const [sala] = await tx.select().from(classrooms).where(eq(classrooms.id, id)).for("update");
    if (!sala) return { status: "ausente" } as const;
    if (await salaUsada(tx, id)) return { status: "usada" } as const;
    await tx.delete(electiveClassrooms).where(eq(electiveClassrooms.classroomId, id));
    await tx.delete(classrooms).where(eq(classrooms.id, id));
    return { status: "excluida", sala } as const;
  });
}

// ─── Virada de turmas ────────────────────────────────────────────────────────
export interface PedidoDeVirada {
  /** Ano letivo mostrado na tela, para uma página antiga não virar o ano errado. */
  year: number;
  destinos: { de: number; para: number }[];
  /** Quantos alunos a tela avisou que seriam apagados. */
  apagar: number;
}

/**
 * Leva o 1º ano para o 2º, o 2º para o 3º e apaga os alunos do 3º, com inscrições e acessos.
 * Quem administra não é apagado. Vale uma vez por ano letivo, e tudo acontece junto ou nada muda.
 */
export async function passarDeAno({ year, destinos, apagar }: PedidoDeVirada) {
  const db = await banco();
  return db.transaction(async tx => {
    const anos = await tx.select().from(schoolYears).orderBy(desc(schoolYears.year)).limit(2).for("update");
    const [atual] = anos;
    if (atual?.year !== year) return { status: "desatualizado" } as const;
    if (atual.promotedAt) return { status: "ja_feita" } as const;
    if (anos.length < 2) return { status: "ano_novo_fechado" } as const;

    const alunos = await tx.select({ id: students.id, classroomId: students.classroomId, isAdmin: students.isAdmin })
      .from(students).orderBy(asc(students.id)).for("update");
    const salas = new Map((await tx.select().from(classrooms)).map(s => [s.id, s]));
    if (await haInscricoesAbertas(tx)) return { status: "inscricoes_abertas" } as const;
    const [inscrito] = await tx.select({ id: enrollments.id }).from(enrollments)
      .where(eq(enrollments.schoolYear, anoAtual)).limit(1);
    if (inscrito) return { status: "ja_ha_inscritos" } as const;

    const saem = alunos.filter(a => salas.get(a.classroomId)?.year === 3 && !a.isAdmin).map(a => a.id);
    if (saem.length !== apagar) return { status: "desatualizado" } as const;

    // Os alunos já estão lidos, então quem chega ao 2º ano não sobe de novo para o 3º
    const destino = new Map(destinos.map(d => [d.de, d.para]));
    const sobem = new Map<number, number[]>();
    for (const aluno of alunos) {
      const sala = salas.get(aluno.classroomId);
      if (!sala || sala.year === 3) continue;
      const para = salas.get(destino.get(sala.id) ?? 0);
      if (para?.year !== sala.year + 1) return { status: "sem_destino", sala: rotuloDaSala(sala) } as const;
      sobem.set(para.id, [...(sobem.get(para.id) ?? []), aluno.id]);
    }

    if (saem.length > 0) {
      await tx.delete(enrollments).where(inArray(enrollments.studentId, saem));
      await tx.delete(studentSessions).where(inArray(studentSessions.studentId, saem));
      await tx.delete(students).where(inArray(students.id, saem));
    }
    let promovidos = 0;
    for (const [classroomId, ids] of Array.from(sobem)) {
      await tx.update(students).set({ classroomId }).where(inArray(students.id, ids));
      promovidos += ids.length;
    }
    await tx.update(schoolYears).set({ promotedAt: new Date() }).where(eq(schoolYears.year, year));
    return { status: "feita", promovidos, apagados: saem.length } as const;
  });
}

/** Diz ao painel se a virada deste ano letivo já foi feita. */
export async function viradaFeita(): Promise<boolean> {
  const db = await getDb();
  if (!db) return false;
  const [ano] = await db.select().from(schoolYears).orderBy(desc(schoolYears.year)).limit(1);
  return !!ano?.promotedAt;
}

// ─── Salas de cada eletiva ───────────────────────────────────────────────────
export async function salasPorEletiva(): Promise<Record<number, number[]>> {
  const db = await getDb();
  if (!db) return {};
  const mapa: Record<number, number[]> = {};
  for (const { electiveId, classroomId } of await db.select().from(electiveClassrooms)) {
    (mapa[electiveId] ??= []).push(classroomId);
  }
  return mapa;
}

/** Eletivas ativas deste ano letivo que a sala pode escolher. */
export async function eletivasDaSala(classroomId: number) {
  const db = await getDb();
  if (!db) return [];
  const linhas = await db.select({ eletiva: electives }).from(electives)
    .innerJoin(electiveClassrooms, eq(electiveClassrooms.electiveId, electives.id))
    .innerJoin(classrooms, eq(classrooms.id, electiveClassrooms.classroomId))
    .where(and(
      eq(classrooms.year, electives.year),
      eq(classrooms.canEnroll, true),
      eq(electiveClassrooms.classroomId, classroomId),
      eq(electives.schoolYear, anoAtual),
      eq(electives.isActive, true)
    )).orderBy(asc(electives.id));
  return linhas.map(l => l.eletiva);
}
