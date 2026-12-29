import { eq, gt } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, expect, it, vi } from "vitest";
import { classrooms, electives, enrollmentPeriods, enrollments, schoolYears, students } from "../drizzle/schema";
import type { TrpcContext } from "../server/_core/context";
import { createStudentSession, getDb } from "../server/db";
import { appRouter } from "../server/routers";

vi.mock("../server/vacancies", () => ({ broadcast: vi.fn() }));

if (!process.env.DATABASE_URL?.match(/^postgresql:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\/app_test(\?|$)/)) {
  throw new Error("Use um PostgreSQL local descartável com o banco app_test");
}

const hora = 60 * 60 * 1000;
type Banco = NonNullable<Awaited<ReturnType<typeof getDb>>>;
let db: Banco;

const novaTurma = async (year: number, name: string) => {
  const [{ id }] = await db.insert(classrooms).values({
    number: 1, year, track: "DS", section: "A", name, color: "Azul", colorHex: "#0000ff",
  }).returning();
  return id;
};

async function novoAluno(classroomId: number, isAdmin = false) {
  const [{ id }] = await db.insert(students).values({
    matricula: nanoid(10).toUpperCase(), name: "Pessoa Fictícia", birthDate: new Date("2008-05-10T12:00:00Z"), classroomId, isAdmin,
  }).returning();
  const token = nanoid(48);
  await createStudentSession(id, token, new Date(Date.now() + hora));
  const caller = appRouter.createCaller({
    user: null,
    req: { headers: { cookie: `student_session=${token}` } } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  });
  return { id, caller };
}

beforeAll(async () => {
  const conexao = await getDb();
  if (!conexao) throw new Error("PostgreSQL indisponível");
  db = conexao;
  // Repetir o teste no mesmo banco começa de novo pelo ano de hoje
  const hoje = new Date().getFullYear();
  await db.delete(enrollments).where(gt(enrollments.schoolYear, hoje));
  await db.delete(electives).where(gt(electives.schoolYear, hoje));
  await db.delete(schoolYears).where(gt(schoolYears.year, hoje));
  await db.delete(enrollmentPeriods);
});

it("vira o ano letivo sem apagar nem misturar o anterior", async () => {
  const turmaDo2 = await novaTurma(2, "Antiga");
  const turmaDo3 = await novaTurma(3, "Nova");
  const { caller: admin } = await novoAluno(turmaDo2, true);
  const aluno = await novoAluno(turmaDo2);
  const [ano] = await admin.admin.schoolYears();
  const datas = { startDate: new Date(Date.now() - hora), endDate: new Date(Date.now() + hora) };

  // Primeiro ano
  await admin.admin.createPeriod({ year: 2, ...datas });
  const antiga = await admin.adminExtended.createElective({
    name: "Robótica", teacherName: "Docente", year: 2, track: "DS", maxStudents: 5,
  });
  await aluno.caller.enrollment.enroll({ electiveId: antiga.electiveId });

  const abrir = (year: number) => admin.adminExtended.openSchoolYear({ year });
  await expect(aluno.caller.adminExtended.openSchoolYear({ year: ano + 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(abrir(ano + 1)).rejects.toThrow("Há inscrições abertas");
  const [periodoAntigo] = await admin.admin.getPeriods();
  await admin.admin.updatePeriod({ id: periodoAntigo.id, isActive: false });
  await expect(abrir(ano)).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(abrir(ano + 2)).rejects.toMatchObject({ code: "CONFLICT" });

  // Dois cliques seguidos abrem um ano só
  const cliques = await Promise.allSettled([abrir(ano + 1), abrir(ano + 1)]);
  expect(cliques.filter(c => c.status === "fulfilled")).toHaveLength(1);
  expect((await admin.admin.schoolYears()).slice(0, 2)).toEqual([ano + 1, ano]);
  await expect(abrir(ano + 2)).rejects.toThrow("cedo");

  // Segundo ano: tudo começa vazio e o aluno já está em outra turma
  await db.update(students).set({ classroomId: turmaDo3 }).where(eq(students.id, aluno.id));
  expect(await admin.admin.listElectives()).toHaveLength(0);
  expect(await admin.admin.getPeriods()).toHaveLength(0);
  expect(await aluno.caller.electives.myEnrollment()).toBeNull();
  expect((await admin.admin.listStudents()).find(a => a.id === aluno.id)).toMatchObject({ electiveId: null, year: 3 });

  await admin.admin.createPeriod({ year: 3, ...datas });
  const nova = await admin.adminExtended.createElective({
    name: "Cinema", teacherName: "Docente", year: 3, track: "DS", maxStudents: 5,
  });
  await aluno.caller.enrollment.enroll({ electiveId: nova.electiveId });

  // O ano anterior continua igual e só para consulta
  const doAluno = async (schoolYear?: number) =>
    (await admin.admin.fullReport({ schoolYear })).filter(r => r.studentId === aluno.id);
  expect(await doAluno(ano)).toMatchObject([{ electiveName: "Robótica", classroomName: "Antiga", classroomYear: 2 }]);
  expect(await doAluno()).toMatchObject([{ electiveName: "Cinema", classroomName: "Nova", classroomYear: 3 }]);
  expect((await admin.admin.listElectives({ schoolYear: ano })).find(e => e.id === antiga.electiveId)).toMatchObject({ enrolledCount: 1 });
  expect(await admin.admin.listStudentsInElective({ electiveId: antiga.electiveId })).toMatchObject([{ classroom: { name: "Antiga" } }]);

  await expect(aluno.caller.enrollment.unenroll({ electiveId: antiga.electiveId })).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(admin.admin.updateElective({ id: antiga.electiveId, name: "Outra" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(admin.admin.updatePeriod({ id: periodoAntigo.id, isActive: true })).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(admin.adminExtended.deleteElective({ electiveId: antiga.electiveId })).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(admin.adminExtended.moveStudentToElective({ studentId: aluno.id, electiveId: antiga.electiveId }))
    .rejects.toMatchObject({ code: "CONFLICT" });

  // Trocar e retirar mexem somente na inscrição deste ano
  await admin.adminExtended.moveStudentToElective({ studentId: aluno.id, electiveId: nova.electiveId });
  await admin.adminExtended.removeStudentFromElective({ studentId: aluno.id });
  expect(await doAluno()).toHaveLength(0);
  expect(await doAluno(ano)).toHaveLength(1);
});
