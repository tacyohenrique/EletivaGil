import { pathToFileURL } from "node:url";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { Client } from "pg";
import {
  auditLogs, classrooms, electiveClassrooms, electives, enrollmentPeriods, enrollments, schoolYears, students, users,
} from "../drizzle/schema";

type Linha = Record<string, any>;
const data = (valor: string | null) => (valor === null ? null : new Date(`${valor.replace(" ", "T")}Z`));
const anoDe = (linhas: Linha[], coluna: string) => linhas.map(l => String(l[coluna])).sort().at(-1)?.slice(0, 4);

/** Só lê o MySQL. Aceita o banco com ou sem as migrações de ano letivo e de salas. */
async function lerMysql(endereco: string) {
  const conexao = await mysql.createConnection({ uri: endereco, dateStrings: true });
  try {
    await conexao.query("SET time_zone = '+00:00'");
    await conexao.query("SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    await conexao.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
    const [existentes] = await conexao.query<RowDataPacket[]>("SELECT table_name AS nome FROM information_schema.tables WHERE table_schema = DATABASE()");
    const nomes = new Set(existentes.map(t => String(t.nome).toLowerCase()));
    const ler = async (tabela: string): Promise<Linha[] | undefined> =>
      nomes.has(tabela.toLowerCase()) ? (await conexao.query<RowDataPacket[]>(`SELECT * FROM \`${tabela}\``))[0] : undefined;
    const obrigatoria = async (tabela: string) => {
      const linhas = await ler(tabela);
      if (!linhas) throw new Error(`A tabela ${tabela} não existe no MySQL informado`);
      return linhas;
    };
    return {
      users: (await ler("users")) ?? [], classrooms: await obrigatoria("classrooms"), students: await obrigatoria("students"),
      electives: await obrigatoria("electives"), enrollments: await obrigatoria("enrollments"),
      enrollmentPeriods: (await ler("enrollmentPeriods")) ?? [], auditLogs: (await ler("auditLogs")) ?? [],
      schoolYears: await ler("schoolYears"), electiveClassrooms: await ler("electiveClassrooms"),
    };
  } finally {
    await conexao.end();
  }
}

/**
 * Copia tudo para um PostgreSQL já migrado e ainda vazio, com os mesmos ids.
 * Grava tudo ou nada. Os acessos abertos ficam de fora: cada pessoa entra de novo.
 */
export async function copiarDoMysql(origem: string, destino: string) {
  const antigo = await lerMysql(origem);
  const cliente = new Client({ connectionString: destino });
  await cliente.connect();
  try {
    return await drizzle(cliente).transaction(async tx => {
      for (const tabela of [users, classrooms, students, electives, enrollments, enrollmentPeriods, auditLogs]) {
        if ((await tx.select({ um: sql`1` }).from(tabela).limit(1)).length > 0) {
          throw new Error("O PostgreSQL já tem dados. A cópia só começa em um banco vazio.");
        }
      }

      // Sem ano letivo no banco antigo, vale o ano da última inscrição, e não o de hoje
      const anoUnico = Number(anoDe(antigo.enrollments, "enrolledAt") ?? anoDe(antigo.enrollmentPeriods, "startDate")
        ?? anoDe(antigo.electives, "createdAt") ?? new Date().getFullYear());
      const anos = antigo.schoolYears?.length ? antigo.schoolYears : [{ year: anoUnico, createdAt: null }];
      const salaDoAluno = new Map(antigo.students.map(a => [a.id, a.classroomId]));
      const idsDeEletivas = new Set(antigo.electives.map(e => e.id));
      const inscricoes = antigo.enrollments.filter(i => salaDoAluno.has(i.studentId) && idsDeEletivas.has(i.electiveId));
      const salasLiberadas = antigo.electiveClassrooms ?? antigo.electives.flatMap(e =>
        antigo.classrooms.filter(s => s.year === e.year && s.track === e.track).map(s => ({ electiveId: e.id, classroomId: s.id })));

      const quando = (l: Linha, ...colunas: string[]) =>
        Object.fromEntries(colunas.filter(c => l[c]).map(c => [c, data(l[c])]));
      const tabelas = [
        [schoolYears, anos.map(a => ({ year: a.year, ...quando(a, "promotedAt", "createdAt") }))],
        [users, antigo.users.map(u => ({ ...u, ...quando(u, "createdAt", "updatedAt", "lastSignedIn") }))],
        [classrooms, antigo.classrooms.map(s => ({
          ...s, ...quando(s, "createdAt"), canEnroll: s.canEnroll === undefined ? !(s.year === 1 && s.track === "DS") : !!s.canEnroll,
        }))],
        [students, antigo.students.map(a => ({
          ...a, ...quando(a, "createdAt"), matricula: String(a.matricula).trim().toUpperCase(),
          birthDate: new Date(`${a.birthDate}T00:00:00Z`), isAdmin: !!a.isAdmin,
        }))],
        [electives, antigo.electives.map(e => ({
          ...e, ...quando(e, "createdAt", "updatedAt"), schoolYear: e.schoolYear ?? anoUnico, isActive: !!e.isActive,
        }))],
        [electiveClassrooms, salasLiberadas],
        [enrollmentPeriods, antigo.enrollmentPeriods.map(p => ({
          ...p, ...quando(p, "startDate", "endDate", "createdAt", "updatedAt"), schoolYear: p.schoolYear ?? anoUnico, isActive: !!p.isActive,
        }))],
        [enrollments, inscricoes.map(i => ({
          ...i, ...quando(i, "enrolledAt"), schoolYear: i.schoolYear ?? anoUnico, classroomId: i.classroomId ?? salaDoAluno.get(i.studentId),
        }))],
        [auditLogs, antigo.auditLogs.map(l => ({ ...l, ...quando(l, "createdAt") }))],
      ] as const;

      await tx.delete(schoolYears); // A migração cria o ano de hoje. Vale o que veio do banco antigo
      const copiadas: Record<string, number> = {};
      for (const [tabela, linhas] of tabelas) {
        for (let i = 0; i < linhas.length; i += 500) await tx.insert(tabela).values(linhas.slice(i, i + 500) as any);
        const [{ total }] = await tx.select({ total: sql<string>`count(*)` }).from(tabela);
        const nome = (tabela as any)[Symbol.for("drizzle:Name")] as string;
        if (Number(total) !== linhas.length) throw new Error(`Contagem diferente em ${nome}`);
        copiadas[nome] = linhas.length;
        // Os ids vieram prontos: o próximo cadastro continua depois do maior
        if ("id" in tabela) {
          await tx.execute(sql`select setval(pg_get_serial_sequence(${`"${nome}"`}, 'id'), coalesce(max(id), 0) + 1, false) from ${tabela}`);
        }
      }
      return { copiadas, inscricoesSemDono: antigo.enrollments.length - inscricoes.length };
    });
  } finally {
    await cliente.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { MYSQL_URL, DATABASE_URL } = process.env;
  if (!MYSQL_URL || !DATABASE_URL) throw new Error("Configure MYSQL_URL e DATABASE_URL");
  copiarDoMysql(MYSQL_URL, DATABASE_URL).then(
    ({ copiadas, inscricoesSemDono }) => {
      console.table(copiadas);
      if (inscricoesSemDono > 0) console.log(`${inscricoesSemDono} inscrições de alunos ou eletivas que não existem mais ficaram de fora.`);
    },
    erro => {
      // O erro do banco traz os valores da linha. Mostre só o motivo, sem dados de alunos
      const causa = erro.cause ?? erro;
      console.error("Nada foi copiado:", causa.code ?? "", causa.severity ? causa.constraint ?? causa.table ?? "" : causa.message);
      process.exitCode = 1;
    }
  );
}
