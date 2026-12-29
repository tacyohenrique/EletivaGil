import { createHash } from "node:crypto";
import { asc, desc, eq, sql } from "drizzle-orm";
import { classrooms, enrollments, schoolYears, students, type Classroom, type Student } from "../drizzle/schema";
import { anoAtual, getDb } from "./db";
import { rotuloDaSala } from "./salas";

export interface LinhaRecebida {
  aba: string;
  linha: number;
  matricula: string;
  name: string;
  birthDate: string;
  classroomId: number;
}

export type Situacao = "novo" | "atualizado" | "transferido" | "igual" | "repetido" | "revisar" | "invalido";
type AlunoAtual = Pick<Student, "id" | "matricula" | "name" | "birthDate" | "classroomId">;
type SalaAtual = Pick<Classroom, "id" | "year" | "track" | "section">;

export interface LinhaConferida extends LinhaRecebida {
  situacao: Situacao;
  /** O que muda ou o que está errado, em frases para a tela. */
  detalhes: string[];
}

const dia = (data: Date) => data.toISOString().slice(0, 10);
const emPortugues = (data: string) => data.split("-").reverse().join("/");

function errosDaLinha(l: LinhaRecebida, hoje: string): string[] {
  const erros: string[] = [];
  if (!/^[A-Z0-9_-]{4,20}$/.test(l.matricula)) erros.push("Matrícula vazia ou inválida");
  if (l.name.length < 2 || l.name.length > 128) erros.push("Nome vazio ou longo demais");
  const data = /^\d{4}-\d{2}-\d{2}$/.test(l.birthDate) ? new Date(`${l.birthDate}T00:00:00Z`) : undefined;
  if (!data || Number.isNaN(data.getTime()) || dia(data) !== l.birthDate || l.birthDate < "1940-01-01" || l.birthDate >= hoje) {
    erros.push("Data de nascimento inválida");
  }
  return erros;
}

/** Compara a planilha com o banco sem gravar nada. A matrícula diz quem é quem. */
export function comparar(recebidas: LinhaRecebida[], alunos: AlunoAtual[], salas: SalaAtual[], hoje = dia(new Date())) {
  const linhas = recebidas.map(l => ({ ...l, matricula: l.matricula.trim().toUpperCase(), name: l.name.replace(/\s+/g, " ").trim() }));
  const nomeDaSala = new Map(salas.map(s => [s.id, rotuloDaSala(s)]));
  const porMatricula = new Map(alunos.map(a => [a.matricula.toUpperCase(), a]));
  const vistas = new Map<string, LinhaRecebida[]>();
  for (const l of linhas) vistas.set(l.matricula, [...(vistas.get(l.matricula) ?? []), l]);
  const mesmosDados = (a: LinhaRecebida, b: LinhaRecebida) =>
    a.name === b.name && a.birthDate === b.birthDate && a.classroomId === b.classroomId;

  const conferidas = linhas.map((l): LinhaConferida => {
    const erros = errosDaLinha(l, hoje);
    if (!nomeDaSala.has(l.classroomId)) erros.push("A sala escolhida não existe mais");
    const iguais = vistas.get(l.matricula)!;
    if (l.matricula && iguais.some(outra => !mesmosDados(outra, l))) {
      const onde = iguais.filter(o => o !== l).map(o => `${o.aba}, linha ${o.linha}`).join("; ");
      erros.push(`Mesma matrícula com dados diferentes em ${onde}`);
    }
    if (erros.length > 0) return { ...l, situacao: "invalido", detalhes: erros };
    if (iguais[0] !== l) return { ...l, situacao: "repetido", detalhes: [`Igual a ${iguais[0].aba}, linha ${iguais[0].linha}`] };

    const atual = porMatricula.get(l.matricula);
    if (!atual) return { ...l, situacao: "novo", detalhes: [] };
    const detalhes: string[] = [];
    const nascimento = dia(atual.birthDate);
    if (nascimento !== l.birthDate) detalhes.push(`Nascimento: ${emPortugues(nascimento)} para ${emPortugues(l.birthDate)}`);
    if (atual.name !== l.name) detalhes.push(`Nome: ${atual.name} para ${l.name}`);
    const mudaDeSala = atual.classroomId !== l.classroomId;
    if (mudaDeSala) detalhes.push(`Sala: ${nomeDaSala.get(atual.classroomId) ?? "sem sala"} para ${nomeDaSala.get(l.classroomId)}`);
    // O nascimento é a senha do aluno: outra data pode ser outra pessoa com a matrícula trocada
    if (nascimento !== l.birthDate) return { ...l, situacao: "revisar", detalhes };
    return { ...l, situacao: mudaDeSala ? "transferido" : detalhes.length > 0 ? "atualizado" : "igual", detalhes };
  });

  const naPlanilha = new Set(linhas.map(l => l.matricula));
  const salasNaPlanilha = new Set(linhas.map(l => l.classroomId));
  const ausentes = alunos
    .filter(a => salasNaPlanilha.has(a.classroomId) && !naPlanilha.has(a.matricula.toUpperCase()))
    .map(a => ({ matricula: a.matricula, name: a.name, sala: nomeDaSala.get(a.classroomId) ?? "" }));

  // Muda quando a planilha ou os alunos envolvidos mudam. Assim ninguém grava uma prévia velha
  const versao = createHash("sha256").update(JSON.stringify([conferidas, ausentes])).digest("hex");
  return { linhas: conferidas, ausentes, versao };
}

type Banco = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Transacao = Parameters<Parameters<Banco["transaction"]>[0]>[0];

/** Com o ano novo aberto, quem está no 1º ainda vai subir. Importar antes misturaria as duas turmas. */
async function viradaPendente(tx: Transacao) {
  const anos = await tx.select().from(schoolYears).orderBy(desc(schoolYears.year)).limit(2).for("update");
  if (anos.length < 2 || anos[0].promotedAt) return false;
  const [inscrito] = await tx.select({ id: enrollments.id }).from(enrollments).where(eq(enrollments.schoolYear, anoAtual)).limit(1);
  return !inscrito;
}

async function conferir(tx: Transacao, recebidas: LinhaRecebida[]) {
  const alunos = await tx.select({
    id: students.id, matricula: students.matricula, name: students.name,
    birthDate: students.birthDate, classroomId: students.classroomId,
  }).from(students).orderBy(asc(students.id));
  return comparar(recebidas, alunos, await tx.select().from(classrooms));
}

async function banco() {
  const db = await getDb();
  if (!db) throw new Error("Banco indisponível");
  return db;
}

export async function previaDaImportacao(recebidas: LinhaRecebida[]) {
  const db = await banco();
  return db.transaction(async tx => {
    if (await viradaPendente(tx)) return { status: "virada_pendente" } as const;
    return { status: "ok", ...(await conferir(tx, recebidas)) } as const;
  });
}

/** Refaz a conferência com a tabela travada e grava tudo junto. Quem não está na planilha continua no banco. */
export async function importarAlunos(recebidas: LinhaRecebida[], versao: string, aceitas: string[]) {
  const db = await banco();
  return db.transaction(async tx => {
    if (await viradaPendente(tx)) return { status: "virada_pendente" } as const;
    await tx.execute(sql`lock table ${students} in share row exclusive mode`);
    const conferencia = await conferir(tx, recebidas);
    if (conferencia.versao !== versao) return { status: "desatualizado" } as const;
    if (conferencia.linhas.some(l => l.situacao === "invalido")) return { status: "com_erros" } as const;

    const liberadas = new Set(aceitas.map(m => m.toUpperCase()));
    const gravar = conferencia.linhas.filter(l =>
      ["novo", "atualizado", "transferido"].includes(l.situacao) || (l.situacao === "revisar" && liberadas.has(l.matricula)));
    for (let i = 0; i < gravar.length; i += 500) {
      await tx.insert(students).values(gravar.slice(i, i + 500).map(({ matricula, name, birthDate, classroomId }) => ({
        matricula, name, birthDate: new Date(`${birthDate}T00:00:00Z`), classroomId,
      }))).onConflictDoUpdate({
        target: students.matricula,
        // Só estes campos: inscrição, acesso ao painel e data de cadastro ficam como estão
        set: { name: sql`excluded."name"`, birthDate: sql`excluded."birthDate"`, classroomId: sql`excluded."classroomId"` },
      });
    }
    const quantos = (s: Situacao) => gravar.filter(l => l.situacao === s).length;
    return {
      status: "gravada", novos: quantos("novo"), transferidos: quantos("transferido"),
      atualizados: quantos("atualizado") + quantos("revisar"),
    } as const;
  });
}
