import { expect, it } from "vitest";
import { situacaoDoPeriodo } from "./periodo";

const dia = (d: number, h = 8) => new Date(Date.UTC(2027, 1, d, h));
const primeiro = { startDate: dia(1), endDate: dia(5) };
const segundo = { startDate: dia(10), endDate: dia(12) };

it("diferencia sem período, aguardando, aberto e encerrado", () => {
  expect(situacaoDoPeriodo([], dia(1))).toEqual({ situacao: "sem_periodo" });
  expect(situacaoDoPeriodo([primeiro], dia(1, 7))).toMatchObject({ situacao: "aguardando", mudaEmMs: 3_600_000 });
  expect(situacaoDoPeriodo([primeiro], dia(5, 7))).toMatchObject({ situacao: "aberto", mudaEmMs: 3_600_000 });
  expect(situacaoDoPeriodo([primeiro], dia(5))).toEqual({ situacao: "encerrado" });
});

it("entre dois períodos mostra o próximo, em qualquer ordem", () => {
  for (const periodos of [[primeiro, segundo], [segundo, primeiro]]) {
    expect(situacaoDoPeriodo(periodos, dia(7))).toMatchObject({ situacao: "aguardando", startDate: dia(10) });
    expect(situacaoDoPeriodo(periodos, dia(2))).toMatchObject({ situacao: "aberto", endDate: dia(5) });
  }
});
