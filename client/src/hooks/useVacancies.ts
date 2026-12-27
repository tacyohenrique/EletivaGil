import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { trpc } from "@/lib/trpc";

export interface VacancyInfo {
  id: number;
  enrolledCount: number;
  maxStudents: number;
  isFull: boolean;
}

export function useVacancies() {
  const [vacancies, setVacancies] = useState<Record<number, VacancyInfo>>({});
  const [connected, setConnected] = useState(false);
  const utils = trpc.useUtils();

  useEffect(() => {
    const socket = io(window.location.origin, {
      path: "/socket.io",
      transports: ["websocket", "polling"],
    });

    // Depois de uma queda, a página pode ter perdido algum aviso
    let jaConectou = false;
    socket.on("connect", () => {
      setConnected(true);
      if (jaConectou) utils.electives.invalidate();
      jaConectou = true;
    });

    // Período, eletivas ou inscrição mudaram no painel
    socket.on("painel_mudou", () => utils.electives.invalidate());

    socket.on("disconnect", () => {
      setConnected(false);
    });

    socket.on("vacancies_update", (data: VacancyInfo[]) => {
      const map: Record<number, VacancyInfo> = {};
      for (const item of data) {
        map[item.id] = item;
      }
      setVacancies(map);
    });

    return () => {
      socket.disconnect();
    };
  }, [utils]);

  return { vacancies, connected };
}
