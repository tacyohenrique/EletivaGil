import { expect, it } from "vitest";
import { escaparHtml, listasDoPdf, nomeDeAba } from "../client/src/lib/relatorio";

it("escapa marcação nos nomes do relatório", () => {
  expect(escaparHtml('<b>Ana & "Bia"</b>')).toBe("&lt;b&gt;Ana &amp; &quot;Bia&quot;&lt;/b&gt;");
  expect(escaparHtml(null)).toBe("");
});

it("gera abas únicas e aceitas pelo Excel", () => {
  const usados = new Set<string>();
  const longo = "Introdução à Programação de Jogos Digitais";
  const abas = [longo, `${longo} II`, "Som/Imagem: prática", "?"].map(nome => nomeDeAba(nome, usados));
  expect(new Set(abas).size).toBe(4);
  for (const aba of abas) {
    expect(aba.length).toBeLessThanOrEqual(31);
    expect(aba).not.toMatch(/[:\\/?*[\]]/);
  }
});

it("separa eletivas homônimas por ID e inclui a oferta vazia no PDF", () => {
  const oferta = { year: 2, name: "Robótica", track: "ADM", teacherName: "Ana" };
  const aluno = { studentMatricula: "00123", classroomName: "A", enrolledAt: new Date() };
  const html = listasDoPdf([
    { ...oferta, id: 1 },
    { ...oferta, id: 2, track: "DS", teacherName: "Bia" },
    { ...oferta, id: 3, teacherName: "Caio" },
  ], [
    { ...aluno, electiveId: 2, studentName: "Davi" },
    { ...aluno, electiveId: 1, studentName: "Eva & Lia" },
  ]);
  const listas = html.split("<h3>").slice(1);
  expect(listas).toHaveLength(3);
  expect(listas[0]).toContain("ADM — Robótica — Ana (1 aluno)");
  expect(listas[0]).toContain("Eva &amp; Lia");
  expect(listas[0]).not.toContain("Davi");
  expect(listas[1]).toContain("DS — Robótica — Bia (1 aluno)");
  expect(listas[1]).toContain("Davi");
  expect(listas[1]).not.toContain("Eva");
  expect(listas[2]).toBe("ADM — Robótica — Caio (0 alunos)</h3>");
});
