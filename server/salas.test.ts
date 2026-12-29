import { describe, expect, it } from "vitest";
import { resumoDaVirada, sugerirDestinos, type Sala } from "@/lib/salas";

const sala = (id: number, year: number, section = "A", dados: Partial<Sala> = {}): Sala => ({
  id, year, section, number: id, track: "ADM", name: "Teste", color: "Azul", colorHex: "#0000ff",
  canEnroll: true, studentCount: 0, adminCount: 0, usada: false, ...dados,
});

describe("virada de turmas", () => {
  it("sugere o mesmo curso e letra, e deixa em branco quando falta ou há mais de uma", () => {
    const salas = [sala(1, 1), sala(2, 2), sala(3, 3), sala(4, 3), sala(5, 1, "B"), sala(6, 2, "B", { track: "DS" })];
    expect(sugerirDestinos(salas)).toEqual({ 1: 2 });
  });

  it("conta quem sobe, quem é apagado e quem administra", () => {
    const salas = [
      sala(1, 1, "A", { studentCount: 40, adminCount: 1 }), sala(2, 2, "A", { studentCount: 30 }), sala(3, 2, "B"),
      sala(4, 3, "A", { studentCount: 25, adminCount: 2 }),
    ];
    const resumo = resumoDaVirada(salas);
    expect(resumo).toMatchObject({ sobem: 70, apagar: 23, ficam: 2 });
    expect(resumo.origens.map(s => s.id)).toEqual([1, 2]);
  });
});
