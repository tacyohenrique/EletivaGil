export interface Sala {
  id: number;
  number: number;
  year: number;
  track: "ADM" | "DS";
  section: string;
  name: string;
  color: string;
  colorHex: string;
  canEnroll: boolean;
  studentCount: number;
  adminCount: number;
  usada: boolean;
}

export const rotuloDaSala = (s: Pick<Sala, "year" | "section" | "track">) => `${s.year}° ${s.section} ${s.track}`;

/** Sugere a sala do ano seguinte com o mesmo curso e letra. Havendo mais de uma, deixa a pessoa escolher. */
export function sugerirDestinos(salas: Sala[]): Record<number, number> {
  const destinos: Record<number, number> = {};
  for (const sala of salas) {
    const iguais = salas.filter(s => s.year === sala.year + 1 && s.track === sala.track && s.section === sala.section);
    if (iguais.length === 1) destinos[sala.id] = iguais[0].id;
  }
  return destinos;
}

/** Quem administra e está no 3º ano fica: apagar deixaria o painel sem dono. */
export function resumoDaVirada(salas: Sala[]) {
  const somar = (lista: Sala[], valor: (s: Sala) => number) => lista.reduce((total, s) => total + valor(s), 0);
  const terceiro = salas.filter(s => s.year === 3);
  return {
    origens: salas.filter(s => s.year < 3 && s.studentCount > 0),
    sobem: somar(salas.filter(s => s.year < 3), s => s.studentCount),
    apagar: somar(terceiro, s => s.studentCount - s.adminCount),
    ficam: somar(terceiro, s => s.adminCount),
  };
}
