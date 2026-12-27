import type { EnrollmentPeriod } from "../drizzle/schema";

export type SituacaoDoPeriodo = {
  situacao: "aberto" | "aguardando" | "encerrado" | "sem_periodo";
  startDate?: Date;
  endDate?: Date;
  /** Tempo até a próxima mudança. Vem pronto do servidor porque o relógio do celular pode estar errado. */
  mudaEmMs?: number;
};

/** Recebe os períodos ativos de um ano do curso e diz o que o aluno deve ver agora. */
export function situacaoDoPeriodo(
  periodos: Pick<EnrollmentPeriod, "startDate" | "endDate">[],
  agora = new Date()
): SituacaoDoPeriodo {
  if (periodos.length === 0) return { situacao: "sem_periodo" };
  const [proximo] = periodos
    .filter(p => p.endDate > agora)
    .sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
  if (!proximo) return { situacao: "encerrado" };

  const { startDate, endDate } = proximo;
  const aberto = startDate < agora;
  const mudanca = aberto ? endDate : startDate;
  return { situacao: aberto ? "aberto" : "aguardando", startDate, endDate, mudaEmMs: mudanca.getTime() - agora.getTime() };
}
