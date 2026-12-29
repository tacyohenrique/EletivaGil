import { readFileSync, readdirSync } from "node:fs";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import mysql from "mysql2/promise";
import { Client } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import {
  classrooms, electiveClassrooms, electives, enrollmentPeriods, enrollments, schoolYears, students,
} from "../drizzle/schema";
import { copiarDoMysql } from "../server/copiar-mysql";

const destino = process.env.DATABASE_URL ?? "";
const origem = process.env.MYSQL_TESTE_URL ?? "";
const local = (url: string, tipo: string) => new RegExp(`^${tipo}://[^@]+@(localhost|127\\.0\\.0\\.1)(:\\d+)?/app_test(\\?|$)`).test(url);
if (!local(destino, "postgresql")) throw new Error("Use um PostgreSQL local descartável com o banco app_test");
if (origem && !local(origem, "mysql")) throw new Error("Use um MySQL local descartável com o banco app_test");

const BANCO = "app_test_copia";
const novo = destino.replace("/app_test", `/${BANCO}`);

async function noPostgres(comando: string) {
  const c = new Client({ connectionString: destino });
  await c.connect();
  await c.query(comando);
  await c.end();
}

/** Monta o MySQL como ele era antes, com as primeiras migrações da época. */
async function montarMysql(migracoes: number) {
  const c = await mysql.createConnection({ uri: origem, multipleStatements: true });
  await c.query("DROP DATABASE app_test; CREATE DATABASE app_test; USE app_test; SET time_zone = '+00:00'");
  const arquivos = readdirSync("integration/mysql-antigo").sort();
  const aplicar = async (lista: string[]) => {
    for (const a of lista) await c.query(readFileSync(`integration/mysql-antigo/${a}`, "utf8").replaceAll("--> statement-breakpoint", "\n"));
  };
  await aplicar(arquivos.slice(0, 4));
  await c.query(`
    INSERT INTO classrooms (id, number, year, track, section, name, color, colorHex) VALUES
      (3, 1, 1, 'DS', 'A', 'Teste', 'Azul', '#0000ff'), (7, 2, 2, 'DS', 'A', 'Teste', 'Azul', '#0000ff'), (8, 3, 2, 'DS', 'B', 'Teste', 'Azul', '#0000ff');
    INSERT INTO students (id, matricula, name, birthDate, classroomId, isAdmin) VALUES
      (10, '0012a', 'Pessoa Ficticia', '2008-05-10', 7, 0), (25, '00124', 'Outra Pessoa', '2008-01-01', 8, 1);
    INSERT INTO electives (id, name, teacherName, year, track, isActive) VALUES (40, 'Robótica', 'Docente', 2, 'DS', 0);
    INSERT INTO enrollmentPeriods (year, startDate, endDate) VALUES (2, '2025-03-01 10:00:00', '2025-03-20 10:00:00');
    INSERT INTO enrollments (studentId, electiveId, enrolledAt) VALUES (10, 40, '2025-03-10 23:30:00'), (99, 40, '2025-03-10 12:00:00');
    INSERT INTO studentSessions (studentId, token, expiresAt) VALUES (10, 'x', '2030-01-01');
    INSERT INTO auditLogs (action, targetType, details) VALUES ('create_elective', 'elective', '{}')`);
  await aplicar(arquivos.slice(4, migracoes));
  await c.end();
}

describe.skipIf(!origem)("cópia do MySQL", () => {
  afterAll(() => noPostgres(`drop database if exists ${BANCO} with (force)`));

  it.each([4, 6])("traz tudo do banco com %i migrações, e só para um banco vazio", async migracoes => {
    await montarMysql(migracoes);
    await noPostgres(`drop database if exists ${BANCO} with (force)`);
    await noPostgres(`create database ${BANCO}`);
    const cliente = new Client({ connectionString: novo });
    await cliente.connect();
    const db = drizzle(cliente);
    try {
      await migrate(db, { migrationsFolder: "./drizzle" });
      expect(await copiarDoMysql(origem, novo)).toMatchObject({
        copiadas: { students: 2, classrooms: 3, electives: 1, enrollments: 1, auditLogs: 1, schoolYears: 1 }, inscricoesSemDono: 1,
      });

      expect(await db.select().from(schoolYears)).toMatchObject([{ year: 2025, promotedAt: null }]);
      expect(await db.select().from(students).orderBy(asc(students.id))).toMatchObject([
        { id: 10, matricula: "0012A", birthDate: new Date("2008-05-10T00:00:00Z"), classroomId: 7, isAdmin: false },
        { id: 25, matricula: "00124", isAdmin: true },
      ]);
      expect(await db.select().from(electives)).toMatchObject([{ id: 40, name: "Robótica", isActive: false, schoolYear: 2025 }]);
      expect(await db.select().from(enrollments)).toMatchObject([
        { studentId: 10, electiveId: 40, schoolYear: 2025, classroomId: 7, enrolledAt: new Date("2025-03-10T23:30:00Z") },
      ]);
      expect(await db.select().from(enrollmentPeriods)).toMatchObject([{ startDate: new Date("2025-03-01T10:00:00Z"), schoolYear: 2025 }]);
      expect((await db.select().from(electiveClassrooms).orderBy(asc(electiveClassrooms.classroomId))).map(s => s.classroomId)).toEqual([7, 8]);
      expect(await db.select({ id: classrooms.id }).from(classrooms).where(eq(classrooms.canEnroll, false))).toEqual([{ id: 3 }]);

      const [aluno] = await db.insert(students).values({
        matricula: "NOVO1", name: "Pessoa Fictícia", birthDate: new Date("2010-01-01"), classroomId: 7,
      }).returning();
      expect(aluno.id).toBe(26);
      await expect(copiarDoMysql(origem, novo)).rejects.toThrow("vazio");
    } finally {
      await cliente.end();
    }
  });
});
