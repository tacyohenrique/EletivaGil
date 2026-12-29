import type { Sala } from "@/lib/salas";

export interface LinhaDaPlanilha {
  linha: number;
  matricula: string;
  name: string;
  /** AAAA-MM-DD quando a data foi entendida. Senão, o texto da planilha, para o erro aparecer na conferência. */
  birthDate: string;
}

export interface AbaLida {
  nome: string;
  turma: { year?: number; track?: "ADM" | "DS"; section?: string };
  linhas: LinhaDaPlanilha[];
  /** Linhas sem matrícula e sem nascimento, como títulos e rodapés. */
  ignoradas: number;
  problema?: string;
}

const normalizar = (valor: unknown) =>
  String(valor ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

const COLUNAS = {
  matricula: ["matricula", "n de matricula", "no de matricula", "numero de matricula"],
  name: ["nome", "nome do aluno", "nome do estudante", "aluno", "estudante"],
  birthDate: ["data de nascimento", "data nascimento", "nascimento", "dt nascimento"],
};

/** Data da planilha sem passar por fuso: vale o dia escrito nela. */
export function lerData(valor: unknown, texto: string, de1904 = false): string {
  if (typeof valor === "number" && Number.isFinite(valor) && valor > 0 && valor < 100_000) {
    return new Date(Date.UTC(1899, 11, 30) + (Math.floor(valor) + (de1904 ? 1462 : 0)) * 86_400_000).toISOString().slice(0, 10);
  }
  const limpo = texto.trim();
  const br = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(limpo);
  if (br) return `${br[3]}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`;
  return limpo;
}

/** Lê ano, curso e letra do cabeçalho, como em "1ANO - I - ADM1IN-A", ou do nome da aba, como em "1º A ADM". */
export function lerTurma(texto: string): AbaLida["turma"] {
  const t = normalizar(texto);
  const ano = /(?:^|[^\d])([1-3])\s*[oa°]?\s*(?:ano|serie)\b/.exec(t) ?? /(?:^|[^\d])([1-3])\s*[oa°]?\s*[a-z]?\s*(?:adm|ds)\b/.exec(t);
  const adm = /administracao|\badm/.test(t);
  const ds = /desenvolvimento de sistemas|\bds/.test(t);
  const letra = /\b(?:adm|ds)[a-z0-9]*\s*-\s*([a-z])\b/.exec(t) ?? /\bturma\s*:?\s*([a-z])\b/.exec(t)
    ?? /(?:^|[^\d])[1-3]\s*[oa°]?\s*(?:ano|serie)?\s*([a-z])\s*(?:-\s*)?(?:adm|ds)\b/.exec(t);
  return {
    year: ano ? Number(ano[1]) : undefined,
    track: adm === ds ? undefined : adm ? "ADM" : "DS",
    section: letra?.[1].toUpperCase(),
  };
}

/** `textos` traz o que aparece na célula, e guarda os zeros da matrícula. `valores` traz o número por trás da data. */
export function lerAba(nome: string, textos: string[][], valores: unknown[][], de1904 = false): AbaLida {
  const vazia = { nome, turma: {}, linhas: [], ignoradas: 0 };
  const posicoes = (linha: string[], nomes: string[]) =>
    linha.flatMap((celula, i) => (nomes.includes(normalizar(celula).replace(/[.º°]/g, "")) ? [i] : []));

  for (let i = 0; i < Math.min(textos.length, 20); i++) {
    const [m, n, d] = [COLUNAS.matricula, COLUNAS.name, COLUNAS.birthDate].map(c => posicoes(textos[i] ?? [], c));
    if (!m.length || !n.length || !d.length) continue;
    if (m.length > 1 || n.length > 1 || d.length > 1) {
      return { ...vazia, problema: "Há colunas repetidas de matrícula, nome ou nascimento. Deixe só uma de cada." };
    }
    const titulo = textos.slice(0, i).flat().join(" ");
    if (/subsequente|\bmodulo\b/.test(normalizar(titulo).replace(/(\d)modulo/g, "$1 modulo"))) {
      return { ...vazia, problema: "É uma turma do subsequente. As eletivas são do ensino médio." };
    }
    const linhas: LinhaDaPlanilha[] = [];
    let ignoradas = 0;
    for (let j = i + 1; j < textos.length; j++) {
      const celula = (coluna: number) => String(textos[j]?.[coluna] ?? "").replace(/\s+/g, " ").trim();
      const matricula = celula(m[0]).toUpperCase();
      const birthDate = lerData(valores[j]?.[d[0]], celula(d[0]), de1904);
      if (!matricula && !birthDate) {
        if ((textos[j] ?? []).some(c => String(c ?? "").trim())) ignoradas++;
        continue;
      }
      linhas.push({ linha: j + 1, matricula, name: celula(n[0]), birthDate });
    }
    const doTitulo = lerTurma(titulo);
    const daAba = lerTurma(nome);
    const turma = {
      year: doTitulo.year ?? daAba.year, track: doTitulo.track ?? daAba.track, section: doTitulo.section ?? daAba.section,
    };
    return { nome, turma, linhas, ignoradas, problema: linhas.length === 0 ? "Nenhum aluno nesta aba." : undefined };
  }
  return { ...vazia, problema: "Não achei as colunas Matrícula, Nome e Data de nascimento." };
}

/** Só sugere quando ano, curso e letra batem com uma sala e nenhuma outra. */
export function sugerirSala({ turma }: AbaLida, salas: Pick<Sala, "id" | "year" | "track" | "section">[]): number | undefined {
  const iguais = salas.filter(s => s.year === turma.year && s.track === turma.track && s.section === turma.section);
  return iguais.length === 1 ? iguais[0].id : undefined;
}

export async function lerPlanilha(arquivo: File): Promise<AbaLida[]> {
  const XLSX = await import("xlsx");
  const livro = XLSX.read(await arquivo.arrayBuffer(), { cellFormula: false, cellHTML: false, sheetRows: 2000 });
  const de1904 = !!livro.Workbook?.WBProps?.date1904;
  return livro.SheetNames.slice(0, 40).map(nome => {
    const aba = livro.Sheets[nome];
    const opcoes = { header: 1 as const, defval: "", blankrows: true, range: 0 };
    return lerAba(
      nome,
      XLSX.utils.sheet_to_json<string[]>(aba, { ...opcoes, raw: false }),
      XLSX.utils.sheet_to_json<unknown[]>(aba, { ...opcoes, raw: true }),
      de1904
    );
  });
}
