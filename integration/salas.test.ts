import { eq, gt, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  classrooms, electiveClassrooms, electives, enrollmentPeriods, enrollments, schoolYears, studentSessions, students,
} from "../drizzle/schema";
import type { TrpcContext } from "../server/_core/context";
import { createStudentSession, getDb } from "../server/db";
import { appRouter } from "../server/routers";

vi.mock("../server/vacancies", () => ({ broadcast: vi.fn() }));

if (!process.env.DATABASE_URL?.match(/^postgresql:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\/app_test(\?|$)/)) {
  throw new Error("Use um PostgreSQL local descartável com o banco app_test");
}

const hora = 60 * 60 * 1000;
const anoNovo = new Date().getFullYear() + 1;
const sala = { number: 1, name: "Teste", color: "Azul", colorHex: "#0000ff", canEnroll: true };
type Banco = NonNullable<Awaited<ReturnType<typeof getDb>>>;
let db: Banco;
let admin: Awaited<ReturnType<typeof novoAluno>>;
let ids: { a1: number; ds1: number; a2: number; b2: number; a3: number; b3: number };

const visitante = () => appRouter.createCaller({
  user: null,
  req: { headers: {}, protocol: "http" } as TrpcContext["req"],
  res: { cookie: vi.fn(), clearCookie: vi.fn() } as unknown as TrpcContext["res"],
});

async function novoAluno(classroomId: number, isAdmin = false) {
  const matricula = nanoid(10).toUpperCase();
  const [{ id }] = await db.insert(students).values({
    matricula, name: "Pessoa Fictícia", birthDate: new Date("2008-05-10T12:00:00Z"), classroomId, isAdmin,
  }).returning();
  const token = nanoid(48);
  await createStudentSession(id, token, new Date(Date.now() + hora));
  const caller = appRouter.createCaller({
    user: null,
    req: { headers: { cookie: `student_session=${token}` } } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  });
  return { id, matricula, caller };
}

const novaEletiva = async (classroomIds?: number[], year = 2) => (await admin.caller.adminExtended.createElective({
  name: "Robótica", teacherName: "Docente", year, track: "ADM", maxStudents: 5, classroomIds,
})).electiveId;
const salaDe = async (id: number) =>
  (await db.select({ sala: students.classroomId }).from(students).where(eq(students.id, id)))[0]?.sala;

// Este arquivo mexe em todos os alunos, então começa com o banco vazio
beforeAll(async () => {
  const conexao = await getDb();
  if (!conexao) throw new Error("PostgreSQL indisponível");
  db = conexao;
  for (const tabela of [enrollments, enrollmentPeriods, studentSessions, students, electives, classrooms]) await db.delete(tabela);
  await db.delete(schoolYears).where(gt(schoolYears.year, anoNovo - 1));

  const criar = async (year: number, section: string, track: "ADM" | "DS" = "ADM") =>
    (await db.insert(classrooms).values({ ...sala, year, section, track }).returning())[0].id;
  ids = {
    a1: await criar(1, "A"), ds1: await criar(1, "A", "DS"),
    a2: await criar(2, "A"), b2: await criar(2, "B"),
    a3: await criar(3, "A"), b3: await criar(3, "B"),
  };
  admin = await novoAluno(ids.a3, true);
  await db.insert(enrollmentPeriods).values([1, 2, 3].map(year => ({
    schoolYear: new Date().getFullYear(), year, startDate: new Date(Date.now() - hora), endDate: new Date(Date.now() + hora),
  })));
});

describe("salas", () => {
  it("cria, edita e exclui, sem repetir ano, curso e letra", async () => {
    const { save, remove, list } = admin.caller.classrooms;
    const nova = { ...sala, year: 1, track: "ADM" as const, section: "c" };
    const { id } = await save(nova);
    expect((await list()).find(s => s.id === id)).toMatchObject({ section: "C", studentCount: 0, usada: false });
    await expect(save(nova)).rejects.toMatchObject({ code: "CONFLICT" });
    const cliques = await Promise.allSettled([save({ ...nova, section: "D" }), save({ ...nova, section: "D" })]);
    expect(cliques.filter(c => c.status === "fulfilled")).toHaveLength(1);

    await save({ ...nova, id, year: 2, name: "Outra" });
    expect((await list()).find(s => s.id === id)).toMatchObject({ year: 2, name: "Outra" });
    for (const s of (await list()).filter(s => ["C", "D"].includes(s.section))) await remove({ id: s.id });
    expect(await list()).toHaveLength(6);
  });

  it("protege a sala que já tem alunos", async () => {
    const aluno = await novoAluno(ids.b2);
    const dados = { ...sala, id: ids.b2, year: 2, track: "ADM" as const, section: "B" };
    await expect(admin.caller.classrooms.remove({ id: ids.b2 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(admin.caller.classrooms.save({ ...dados, year: 3, section: "Z" })).rejects.toMatchObject({ code: "CONFLICT" });
    await admin.caller.classrooms.save({ ...dados, name: "Nome novo" });
    await expect(aluno.caller.classrooms.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(aluno.caller.classrooms.save(dados)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(visitante().classrooms.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await db.delete(students).where(eq(students.id, aluno.id));
  });
});

describe("salas de cada eletiva", () => {
  it("separa os três anos e recusa vínculo de outro ano até quando já existe no banco", async () => {
    const turmas = [ids.a1, ids.a2, ids.a3];
    const alunos = await Promise.all(turmas.map(id => novoAluno(id)));
    const ofertas = await Promise.all(turmas.map((id, i) => novaEletiva([id], i + 1)));
    await expect(novaEletiva([ids.a1], 2)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(admin.caller.admin.updateElective({ id: ofertas[1], classroomIds: [ids.a3] }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    await db.insert(electiveClassrooms).values({ electiveId: ofertas[1], classroomId: ids.a1 });
    for (const [i, aluno] of alunos.entries()) {
      const disponiveis = await aluno.caller.electives.available();
      expect(disponiveis.filter(e => ofertas.includes(e.id)).map(e => e.id)).toEqual([ofertas[i]]);
      await expect(aluno.caller.enrollment.enroll({ electiveId: ofertas[(i + 1) % 3] }))
        .rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await db.delete(electiveClassrooms).where(inArray(electiveClassrooms.electiveId, ofertas));
    await db.delete(electives).where(inArray(electives.id, ofertas));
    await db.delete(students).where(inArray(students.id, alunos.map(a => a.id)));
  });

  it("mostra e aceita só a sala escolhida do mesmo ano", async () => {
    const deA = await novoAluno(ids.a2);
    const deB = await novoAluno(ids.b2);
    const electiveId = await novaEletiva([ids.a2]);
    const ve = async (aluno: typeof deA) => (await aluno.caller.electives.available()).some(e => e.id === electiveId);
    expect([await ve(deA), await ve(deB)]).toEqual([true, false]);
    await expect(deB.caller.enrollment.enroll({ electiveId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(admin.caller.adminExtended.moveStudentToElective({ studentId: deB.id, electiveId }))
      .rejects.toMatchObject({ code: "CONFLICT" });

    await deA.caller.enrollment.enroll({ electiveId });
    await expect(admin.caller.admin.updateElective({ id: electiveId, classroomIds: [ids.b2] })).rejects.toThrow("2° A ADM");
    await admin.caller.admin.updateElective({ id: electiveId, classroomIds: [ids.a2, ids.b2] });
    expect([await ve(deA), await ve(deB)]).toEqual([true, true]);

    await expect(admin.caller.admin.updateElective({ id: electiveId, classroomIds: [] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(admin.caller.admin.updateElective({ id: electiveId, classroomIds: [999999] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // Sem escolher, vale para as salas do mesmo ano e curso
    const padrao = await novaEletiva();
    const lista = await admin.caller.admin.listElectives();
    expect(lista.find(e => e.id === padrao)?.classroomIds.sort()).toEqual([ids.a2, ids.b2].sort());
    await db.delete(students).where(inArray(students.id, [deA.id, deB.id]));
  });
});

describe("salas que participam", () => {
  it("recusa na entrada e na inscrição, e volta quando liga de novo", async () => {
    const aluno = await novoAluno(ids.ds1);
    const electiveId = await novaEletiva([ids.ds1], 1);
    const dados = { ...sala, id: ids.ds1, year: 1, track: "DS" as const, section: "A" };
    const entrar = (matricula: string) => visitante().studentAuth.login({ matricula, birthDate: "2008-05-10" });

    await admin.caller.classrooms.save({ ...dados, canEnroll: false });
    expect(await visitante().classrooms.notEnrolling()).toEqual(["1° A DS"]);
    await expect(entrar(aluno.matricula)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await aluno.caller.electives.available()).toEqual([]);
    await expect(admin.caller.adminExtended.moveStudentToElective({ studentId: aluno.id, electiveId }))
      .rejects.toMatchObject({ code: "CONFLICT" });
    await expect(aluno.caller.enrollment.enroll({ electiveId })).rejects.toMatchObject({ code: "FORBIDDEN" });

    await admin.caller.classrooms.save({ ...dados, canEnroll: true });
    expect(await visitante().classrooms.notEnrolling()).toEqual([]);
    expect((await entrar(aluno.matricula)).success).toBe(true);
    await aluno.caller.enrollment.enroll({ electiveId });
    await db.delete(students).where(eq(students.id, aluno.id));
  });
});

it("passa os alunos de ano, apaga o 3º e guarda quem administra", async () => {
  const [do1, do2, do2b, do3, outroDo3] = [
    await novoAluno(ids.a1), await novoAluno(ids.a2), await novoAluno(ids.b2), await novoAluno(ids.a3), await novoAluno(ids.b3),
  ];
  const electiveId = await novaEletiva([ids.a3], 3);
  await do3.caller.enrollment.enroll({ electiveId });

  const destinos = [{ de: ids.a1, para: ids.a2 }, { de: ids.a2, para: ids.a3 }, { de: ids.b2, para: ids.b3 }];
  const pedido = { year: anoNovo, destinos, apagar: 2, confirmacao: "APAGAR 3 ANO" as const };
  const { promote } = admin.caller.classrooms;
  const total = async () => (await db.select().from(students)).length;
  const antes = await total();

  // Antes de abrir o ano novo não passa
  await expect(do1.caller.classrooms.promote(pedido)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(promote(pedido)).rejects.toMatchObject({ code: "CONFLICT" });
  await db.update(enrollmentPeriods).set({ isActive: false });
  await admin.caller.adminExtended.openSchoolYear({ year: anoNovo });

  // Pedido errado não muda nada
  await expect(promote({ ...pedido, apagar: 1 })).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(promote({ ...pedido, destinos: destinos.slice(0, 2) })).rejects.toThrow("2° B ADM");
  await expect(promote({ ...pedido, destinos: [{ de: ids.a1, para: ids.a3 }, ...destinos.slice(1)] })).rejects.toThrow("1° A ADM");
  await expect(promote({ ...pedido, confirmacao: "sim" as "APAGAR 3 ANO" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect(await total()).toBe(antes);
  expect(await salaDe(do1.id)).toBe(ids.a1);

  // Com inscrições abertas ou já feitas no ano novo, também não
  await admin.caller.admin.createPeriod({ year: 1, startDate: new Date(Date.now() - hora), endDate: new Date(Date.now() + hora) });
  await expect(promote(pedido)).rejects.toThrow("inscrições abertas");
  await db.update(enrollmentPeriods).set({ isActive: false });

  // Dois cliques ao mesmo tempo passam uma vez só
  const cliques = await Promise.allSettled([promote(pedido), promote(pedido)]);
  expect(cliques.filter(c => c.status === "fulfilled").map(c => c.status === "fulfilled" && c.value))
    .toEqual([{ promovidos: 3, apagados: 2 }]);
  await expect(promote({ ...pedido, apagar: 2 })).rejects.toThrow("já passaram");
  expect(await admin.caller.classrooms.promoted()).toBe(true);

  expect([await salaDe(do1.id), await salaDe(do2.id), await salaDe(do2b.id)]).toEqual([ids.a2, ids.a3, ids.b3]);
  expect([await salaDe(do3.id), await salaDe(outroDo3.id)]).toEqual([undefined, undefined]);
  expect(await salaDe(admin.id)).toBe(ids.a3);
  for (const tabela of [enrollments, studentSessions]) {
    expect(await db.select().from(tabela).where(inArray(tabela.studentId, [do3.id, outroDo3.id]))).toHaveLength(0);
  }
  expect((await admin.caller.adminExtended.getAuditLogs())[0]).toMatchObject({ action: "promote_students" });
});
