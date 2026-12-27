import { useEffect, useRef } from "react";
import { sairPorSessaoVencida } from "@/lib/sessao";

/** Leva para a entrada, com o motivo, quem estava dentro e deixou de estar. */
export function useSessaoVencida(dentro: boolean) {
  const estava = useRef(false);
  useEffect(() => {
    if (estava.current && !dentro) sairPorSessaoVencida();
    estava.current = dentro;
  }, [dentro]);
}
