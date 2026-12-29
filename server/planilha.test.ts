import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { lerAba, lerData, lerPlanilha, lerTurma, sugerirSala } from "@/lib/planilha";
import { comparar, type LinhaRecebida } from "./importacao";

const salas = [
  { id: 1, year: 1, track: "ADM" as const, section: "A" }, { id: 2, year: 1, track: "ADM" as const, section: "B" },
  { id: 3, year: 1, track: "DS" as const, section: "A" }, { id: 4, year: 2, track: "DS" as const, section: "A" },
];

describe("leitura da planilha", () => {
  it.each([
    ["ENSINO MÉDIO TÉCNICO EM ADMINISTRAÇÃO 1ANO - I - ADM1IN-A", 1],
    ["Desenvolvimento de Sistemas 2º ANO - I - DS2IN-A", 4],
    ["1º B ADM", 2], ["1° A DS", 3], ["Turma B - 1ª série de Administração", 2],
    ["1º ano ADM", undefined], ["ADM e DS 1º ano turma A", undefined], ["Plan1", undefined],
  ])("%s", (texto, id) => {
    expect(sugerirSala({ nome: "", linhas: [], ignoradas: 0, turma: lerTurma(texto) }, salas)).toBe(id);
  });

  it("lê a data escrita e a data guardada como número sem trocar o dia", () => {
    expect(lerData("05/03/2010", "05/03/2010")).toBe("2010-03-05");
    expect(lerData(40242, "3/5/10")).toBe("2010-03-05");
    expect(lerData("2010-03-05", "2010-03-05")).toBe("2010-03-05");
    expect(lerData("sem data", "sem data")).toBe("sem data");
  });

  it("guarda os zeros da matrícula e deixa rodapé, colunas repetidas e subsequente de fora", async () => {
    const cabecalho = ["Matrícula", "Nome", "Data de nascimento"];
    const livro = XLSX.utils.book_new();
    const aba = XLSX.utils.aoa_to_sheet([
      ["Escola Fictícia - 2027"], ["Técnico em Administração"], ["1ANO - I - ADM1IN-A"], cabecalho,
      ["0012345", "Pessoa  Um", "05/03/2010"], [12346, "Pessoa Dois", 40242], [], ["", "Total: 2", ""],
    ]);
    aba.A6.z = "0000000";
    XLSX.utils.book_append_sheet(livro, aba, "Lista");
    XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet([["Subsequente 1MODULO ADM"], cabecalho, ["1", "a", "b"]]), "Noite");
    XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet([["Matrícula", "Nome", "Nome", "Nascimento"]]), "Dupla");
    for (const bookType of ["xlsx", "xls"] as const) {
      const dados: ArrayBuffer = XLSX.write(livro, { type: "array", bookType });
      const [lista, noite, dupla] = await lerPlanilha(new File([dados], `alunos.${bookType}`));
      expect(lista).toMatchObject({ turma: { year: 1, track: "ADM", section: "A" }, ignoradas: 1, problema: undefined });
      expect(lista.linhas).toEqual([
        { linha: 5, matricula: "0012345", name: "Pessoa Um", birthDate: "2010-03-05" },
        { linha: 6, matricula: "0012346", name: "Pessoa Dois", birthDate: "2010-03-05" },
      ]);
      expect(noite.problema).toContain("subsequente");
      expect(dupla.problema).toContain("repetidas");
    }
    expect(lerAba("Vazia", [], []).problema).toContain("colunas");
  });
});

describe("comparação com o banco", () => {
  const linha = (matricula: string, dados: Partial<LinhaRecebida> = {}): LinhaRecebida => ({
    aba: "A", linha: 1, matricula, name: "Pessoa Fictícia", birthDate: "2010-03-05", classroomId: 1, ...dados,
  });
  const aluno = (id: number, matricula: string, classroomId = 1) =>
    ({ id, matricula, name: "Pessoa Fictícia", birthDate: new Date("2010-03-05"), classroomId });
  const situacoes = (linhas: LinhaRecebida[], alunos = [aluno(1, "00001")]) =>
    comparar(linhas, alunos, salas, "2027-02-01").linhas.map(l => l.situacao);

  it("separa cada situação e não apaga quem falta", () => {
    const alunos = [aluno(1, "00001"), aluno(2, "00002"), aluno(3, "00003", 2), aluno(4, "00004"), aluno(5, "00005"), aluno(6, "00006", 4)];
    const { linhas, ausentes } = comparar([
      linha("00001"), linha("00002", { name: "Outro Nome" }), linha("00003"), linha("00004", { birthDate: "2010-03-06" }),
      linha("99999"), linha("99999", { linha: 9 }),
    ], alunos, salas, "2027-02-01");
    expect(linhas.map(l => l.situacao)).toEqual(["igual", "atualizado", "transferido", "revisar", "novo", "repetido"]);
    expect(linhas[2].detalhes).toEqual(["Sala: 1° B ADM para 1° A ADM"]);
    expect(ausentes.map(a => a.matricula)).toEqual(["00005"]);
  });

  it("recusa matrícula, data e sala erradas, e a mesma matrícula com dados diferentes", () => {
    expect(situacoes([
      linha("12"), linha("1.2E+10"), linha("00010", { birthDate: "2010-02-30" }), linha("00011", { birthDate: "05/2010" }),
      linha("00012", { birthDate: "2027-02-01" }), linha("00013", { name: "" }), linha("00014", { classroomId: 99 }),
      linha("00015"), linha("00015", { name: "Outra Pessoa" }),
    ])).toEqual(Array(9).fill("invalido"));
  });

  it("muda a versão quando o aluno muda no banco", () => {
    const versao = (sala: number) => comparar([linha("00001")], [aluno(1, "00001", sala)], salas, "2027-02-01").versao;
    expect(versao(1)).toBe(versao(1));
    expect(versao(1)).not.toBe(versao(2));
  });
});
