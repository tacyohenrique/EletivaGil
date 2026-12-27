import { useEffect } from "react";
import { trpc } from "@/lib/trpc";

const MAIOR_ESPERA = 2 ** 31 - 1; // limite do setTimeout

/** Situação das inscrições. Pergunta de novo ao servidor na hora em que elas abrem ou fecham. */
export function useEnrollmentPeriod(enabled: boolean) {
  const consulta = trpc.electives.enrollmentPeriod.useQuery(undefined, { enabled });
  const { data, dataUpdatedAt, refetch } = consulta;

  useEffect(() => {
    if (data?.mudaEmMs === undefined) return;
    // Até um segundo a mais, para a escola inteira não perguntar no mesmo instante
    const espera = data.mudaEmMs - (Date.now() - dataUpdatedAt) + 250 + Math.random() * 1000;
    const relogio = setTimeout(refetch, Math.min(Math.max(espera, 0), MAIOR_ESPERA));
    return () => clearTimeout(relogio);
  }, [data, dataUpdatedAt, refetch]);

  return consulta;
}
