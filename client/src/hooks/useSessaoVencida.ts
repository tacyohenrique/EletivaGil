import { useEffect, useRef } from "react";
import { sairPorSessaoVencida } from "@/lib/sessao";

/** Leva para a entrada, com o motivo, quem estava dentro e deixou de estar sem clicar em sair. */
export function useSessaoVencida(dentro: boolean, saindo: boolean) {
  const estava = useRef(false);
  useEffect(() => {
    if (estava.current && !dentro && !saindo) sairPorSessaoVencida();
    estava.current = dentro;
  }, [dentro, saindo]);
}
