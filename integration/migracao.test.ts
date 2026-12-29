import { readFileSync } from "node:fs";
import mysql, { type Connection, type RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, expect, it } from "vitest";
import diario from "../drizzle/meta/_journal.json";

if (!process.env.DATABASE_URL?.match(/^mysql:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\/app_test(\?|$)/)) {
  throw new Error("Use um MySQL local descartável com o banco app_test");
}

const TABELAS = ["auditLogs", "classrooms", "electiveClassrooms", "electives", "enrollmentPeriods", "enrollments", "schoolYears", "studentSessions", "students", "users"];
let conexao: Connection;

/** Aplica a migração em tabelas com outro nome, para não mexer nas que os outros testes usam. */
async function aplicar(tag: string) {
  const sql = readFileSync(`drizzle/${tag}.sql`, "utf8")
    .replace(new RegExp(`\`(${TABELAS.join("|")})\``, "g"), "`antes_$1`");
  for (const comando of sql.split("--> statement-breakpoint")) await conexao.query(comando);
}

const apagar = () => conexao.query(`DROP TABLE IF EXISTS ${TABELAS.map(t => `antes_${t}`).join(", ")}`);
const ler = async (sql: string) => (await conexao.query<RowDataPacket[]>(sql))[0];

beforeAll(async () => {
  conexao = await mysql.createConnection(process.env.DATABASE_URL!);
  await apagar();
});
afterAll(async () => {
  await apagar();
  await conexao.end();
});

it("guarda no ano certo as inscrições feitas antes do ano letivo existir", async () => {
  for (const { tag } of diario.entries.filter(e => e.idx < 4)) await aplicar(tag);
  await conexao.query("INSERT INTO antes_classrooms (id, number, year, track, section, name, color, colorHex) VALUES (7, 1, 2, 'DS', 'A', 'Teste', 'Azul', '#0000ff')");
  await conexao.query("INSERT INTO antes_students (id, matricula, name, birthDate, classroomId) VALUES (1, 'A', 'Pessoa Fictícia', '2008-05-10', 7)");
  await conexao.query("INSERT INTO antes_electives (id, name, teacherName, year, track, updatedAt) VALUES (3, 'Robótica', 'Docente', 2, 'DS', '2025-02-01 10:00:00')");
  await conexao.query("INSERT INTO antes_enrollmentPeriods (year, startDate, endDate) VALUES (2, '2025-03-01', '2025-03-20')");
  await conexao.query("INSERT INTO antes_enrollments (studentId, electiveId, enrolledAt) VALUES (1, 3, '2025-03-10 12:00:00')");

  await aplicar("0004_ano_letivo");

  expect(await ler("SELECT year FROM antes_schoolYears")).toEqual([{ year: 2025 }]);
  expect(await ler("SELECT schoolYear FROM antes_enrollmentPeriods")).toEqual([{ schoolYear: 2025 }]);
  expect(await ler("SELECT schoolYear, YEAR(updatedAt) AS alterada FROM antes_electives")).toEqual([{ schoolYear: 2025, alterada: 2025 }]);
  expect(await ler("SELECT studentId, electiveId, schoolYear, classroomId FROM antes_enrollments"))
    .toEqual([{ studentId: 1, electiveId: 3, schoolYear: 2025, classroomId: 7 }]);

  const inscrever = (ano: number) =>
    conexao.query("INSERT INTO antes_enrollments (studentId, electiveId, schoolYear, classroomId) VALUES (1, 3, ?, 7)", [ano]);
  await expect(inscrever(2025)).rejects.toMatchObject({ code: "ER_DUP_ENTRY" });
  await inscrever(2026);
});

it("mantém as salas de cada eletiva e só o 1º ano de DS fora", async () => {
  await conexao.query(`INSERT INTO antes_classrooms (id, number, year, track, section, name, color, colorHex) VALUES
    (8, 2, 2, 'DS', 'B', 'Teste', 'Azul', '#0000ff'), (9, 3, 2, 'ADM', 'A', 'Teste', 'Azul', '#0000ff'),
    (10, 4, 1, 'DS', 'A', 'Teste', 'Azul', '#0000ff'), (11, 5, 1, 'ADM', 'A', 'Teste', 'Azul', '#0000ff')`);

  await aplicar("0005_salas_e_virada");

  expect(await ler("SELECT electiveId, classroomId FROM antes_electiveClassrooms ORDER BY classroomId"))
    .toEqual([{ electiveId: 3, classroomId: 7 }, { electiveId: 3, classroomId: 8 }]);
  expect(await ler("SELECT id FROM antes_classrooms WHERE canEnroll = false")).toEqual([{ id: 10 }]);
  expect(await ler("SELECT promotedAt FROM antes_schoolYears")).toEqual([{ promotedAt: null }]);
});
