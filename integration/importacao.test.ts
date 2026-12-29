import { eq, gt } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, expect, it, vi } from "vitest";
import {
  auditLogs, classrooms, electives, enrollmentPeriods, enrollments, schoolYears, studentSessions, students,
} from "../drizzle/schema";
import type { TrpcContext } from "../server/_core/context";
import { anoAtual, createStudentSession, getDb } from "../server/db";
import { appRouter } from "../server/routers";

vi.mock("../server/vacancies", () => ({ broadcast: vi.fn() }));

if (!process.env.DATABASE_URL?.match(/^postgresql:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\/app_test(\?|$)/)) {
  throw new Error("Use um PostgreSQL local descartável com o banco app_test");
}

type Banco = NonNullable<Awaited<ReturnType<typeof getDb>>>;
let db: Banco;
let a: number;
let b: number;
let admin: ReturnType<typeof appRouter.createCaller>;
const hoje = new Date().getFullYear();

const linha = (matricula: string, dados: object = {}) => ({
  aba: "A", linha: 5, matricula, name: "Pessoa Fictícia", birthDate: "2010-03-05", classroomId: a, ...dados,
});
const ler = async (matricula: string) => (await db.select().from(students).where(eq(students.matricula, matricula)))[0];
const importar = async (linhas: ReturnType<typeof linha>[], aceitas: string[] = []) => {
  const { versao } = await admin.students.preview({ linhas });
  return admin.students.confirm({ linhas, versao, aceitas });
};

async function entrar(isAdmin: boolean) {
  const [{ id }] = await db.insert(students).values({
    matricula: isAdmin ? "ADMIN1" : "COMUM1", name: "Pessoa Fictícia", birthDate: new Date("2008-05-10"), classroomId: b, isAdmin,
  }).returning();
  const token = nanoid(48);
  await createStudentSession(id, token, new Date(Date.now() + 3_600_000));
  return appRouter.createCaller({
    user: null, req: { headers: { cookie: `student_session=${token}` } } as TrpcContext["req"], res: {} as TrpcContext["res"],
  });
}

beforeAll(async () => {
  const conexao = await getDb();
  if (!conexao) throw new Error("PostgreSQL indisponível");
  db = conexao;
  for (const tabela of [enrollments, enrollmentPeriods, studentSessions, students, electives, classrooms, auditLogs]) await db.delete(tabela);
  await db.delete(schoolYears).where(gt(schoolYears.year, hoje));
  const sala = { number: 1, year: 1, track: "ADM" as const, name: "Teste", color: "Azul", colorHex: "#0000ff" };
  [a, b] = (await db.insert(classrooms).values([{ ...sala, section: "A" }, { ...sala, section: "B" }]).returning()).map(s => s.id);
  admin = await entrar(true);
});

it("só a administração confere e grava", async () => {
  const comum = await entrar(false);
  await expect(comum.students.preview({ linhas: [linha("00001")] })).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(comum.students.confirm({ linhas: [linha("00001")], versao: "0".repeat(64), aceitas: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
});

it("importa, atualiza e transfere sem duplicar nem perder inscrição e acesso", async () => {
  await admin.students.preview({ linhas: [linha("00001")] });
  expect(await ler("00001")).toBeUndefined();
  expect(await importar([linha("00001"), linha("00002", { linha: 6 })])).toEqual({ novos: 2, atualizados: 0, transferidos: 0 });
  expect(await importar([linha("00001"), linha("00002", { linha: 6 })])).toEqual({ novos: 0, atualizados: 0, transferidos: 0 });

  const antes = await ler("00001");
  const [eletiva] = await db.insert(electives).values({
    schoolYear: anoAtual, name: "Robótica", teacherName: "Docente", year: 1, track: "ADM",
  }).returning();
  await db.insert(enrollments).values({ studentId: antes.id, electiveId: eletiva.id, schoolYear: anoAtual, classroomId: a });
  await db.update(students).set({ isAdmin: true }).where(eq(students.id, antes.id));

  expect(await importar([linha("00001", { classroomId: b, name: "Nome Novo" })])).toEqual({ novos: 0, atualizados: 0, transferidos: 1 });
  expect(await ler("00001")).toEqual({ ...antes, isAdmin: true, classroomId: b, name: "Nome Novo" });
  expect(await db.select().from(enrollments).where(eq(enrollments.studentId, antes.id))).toHaveLength(1);
  expect(await ler("00002")).toBeDefined();
});

it("só troca o nascimento de quem foi marcado", async () => {
  const linhas = [linha("00002", { birthDate: "2010-03-06" })];
  expect(await importar(linhas)).toMatchObject({ atualizados: 0 });
  expect((await ler("00002")).birthDate.toISOString()).toContain("2010-03-05");
  expect(await importar(linhas, ["00002"])).toMatchObject({ atualizados: 1 });
  expect((await ler("00002")).birthDate.toISOString()).toContain("2010-03-06");
});

it("não grava nada com linha errada ou prévia velha", async () => {
  await expect(importar([linha("00003"), linha("00004", { birthDate: "31/02/2010" })])).rejects.toMatchObject({ code: "CONFLICT" });
  expect(await ler("00003")).toBeUndefined();

  const linhas = [linha("00002", { birthDate: "2010-03-06", name: "Outro Nome" })];
  const { versao } = await admin.students.preview({ linhas });
  await db.update(students).set({ classroomId: b }).where(eq(students.matricula, "00002"));
  await expect(admin.students.confirm({ linhas, versao, aceitas: [] })).rejects.toMatchObject({ code: "CONFLICT" });
  expect((await ler("00002")).name).toBe("Pessoa Fictícia");
});

it("grava uma vez só quando dois cliques chegam juntos", async () => {
  const linhas = Array.from({ length: 700 }, (_, i) => linha(String(20_000 + i), { linha: i + 5 }));
  const { versao } = await admin.students.preview({ linhas });
  const cliques = await Promise.allSettled([1, 2].map(() => admin.students.confirm({ linhas, versao, aceitas: [] })));
  expect(cliques.filter(c => c.status === "fulfilled")).toHaveLength(1);
  expect(cliques.find(c => c.status === "rejected")).toMatchObject({ reason: { code: "CONFLICT" } });
  expect(await db.select().from(students).where(eq(students.classroomId, a))).toHaveLength(700);
});

it("deixa só as quantidades no Histórico", async () => {
  const registros = await db.select().from(auditLogs).where(eq(auditLogs.action, "import_students"));
  expect(registros.length).toBeGreaterThan(0);
  for (const { details } of registros) expect(details).not.toMatch(/Pessoa|Nome|0000|2010/);
});

it("espera os alunos passarem de ano antes de receber a turma nova", async () => {
  await db.insert(schoolYears).values({ year: hoje + 1 });
  try {
    await expect(admin.students.preview({ linhas: [linha("00009")] })).rejects.toThrow("passaram de ano");
    await db.update(schoolYears).set({ promotedAt: new Date() }).where(eq(schoolYears.year, hoje + 1));
    expect(await importar([linha("00009")])).toMatchObject({ novos: 1 });
  } finally {
    await db.delete(schoolYears).where(eq(schoolYears.year, hoje + 1));
  }
});
