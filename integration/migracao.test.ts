import { desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { schoolYears, students } from "../drizzle/schema";

const endereco = process.env.DATABASE_URL;
if (!endereco?.match(/^postgresql:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\/app_test(\?|$)/)) {
  throw new Error("Use um PostgreSQL local descartável com o banco app_test");
}

const BANCO = "app_test_migracao";
const geral = new Client({ connectionString: endereco });
const novo = new Client({ connectionString: endereco.replace("/app_test", `/${BANCO}`) });
const db = drizzle(novo);

beforeAll(async () => {
  await geral.connect();
  await geral.query(`drop database if exists ${BANCO}`);
  await geral.query(`create database ${BANCO}`);
  await novo.connect();
});
afterAll(async () => {
  await novo.end();
  await geral.query(`drop database if exists ${BANCO}`);
  await geral.end();
});

it("monta um banco vazio com o ano letivo atual, e repetir não muda nada", async () => {
  await migrate(db, { migrationsFolder: "./drizzle" });
  await migrate(db, { migrationsFolder: "./drizzle" });

  const anos = await db.select().from(schoolYears).orderBy(desc(schoolYears.year));
  expect(anos).toMatchObject([{ year: new Date().getFullYear(), promotedAt: null }]);
});

it("guarda o nascimento sem trocar o dia, em qualquer fuso do banco", async () => {
  for (const fuso of ["America/Recife", "Asia/Tokyo"]) {
    await novo.query(`set time zone '${fuso}'`);
    const [aluno] = await db.insert(students).values({
      matricula: fuso, name: "Pessoa Fictícia", birthDate: new Date("2008-05-10"), classroomId: 1,
    }).returning();
    const [lido] = await db.select().from(students).where(eq(students.id, aluno.id));
    expect(lido.birthDate.toISOString()).toBe("2008-05-10T00:00:00.000Z");
  }
});
