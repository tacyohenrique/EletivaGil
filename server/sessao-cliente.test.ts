import { expect, it } from "vitest";
import { lerEntrada, paginaInicial } from "../client/src/lib/sessao";

it("volta somente para páginas do sistema", () => {
  expect(lerEntrada("?motivo=sessao&voltar=/admin")).toEqual({ sessaoVenceu: true, voltar: "/admin" });
  for (const destino of ["https://exemplo.invalid", "//exemplo.invalid", "/login", "javascript:alert(1)", ""]) {
    expect(lerEntrada(`?voltar=${encodeURIComponent(destino)}`)).toEqual({ sessaoVenceu: false, voltar: undefined });
  }
});

it("não manda o aluno para o painel", () => {
  expect(paginaInicial(false, "/admin")).toBe("/dashboard");
  expect(paginaInicial(true)).toBe("/admin");
  expect(paginaInicial(true, "/dashboard")).toBe("/dashboard");
});
