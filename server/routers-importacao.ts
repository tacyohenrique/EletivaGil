import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { router } from "./_core/trpc";
import { logAuditAction } from "./db-extended";
import { importarAlunos, previaDaImportacao } from "./importacao";
import { adminProcedure } from "./session";
import { broadcast } from "./vacancies";

// Os limites só seguram o tamanho. Erro de preenchimento volta por linha, na conferência
const linhas = z.array(z.object({
  aba: z.string().max(100),
  linha: z.number().int().min(1).max(100_000),
  matricula: z.string().max(200),
  name: z.string().max(500),
  birthDate: z.string().max(100),
  classroomId: z.number().int(),
})).min(1, "A planilha não tem alunos").max(3000, "Envie até 3000 alunos por vez");

const RECUSADA = {
  virada_pendente: "O ano letivo novo está aberto e os alunos ainda não passaram de ano. Faça isso na aba Salas antes de importar.",
  desatualizado: "Os alunos mudaram depois da conferência. Confira a planilha de novo.",
  com_erros: "A planilha tem linhas com erro. Corrija e envie de novo.",
};

export const importRouter = router({
  // É mutation para nome e nascimento irem no corpo do pedido, e não no endereço, que fica nos registros
  preview: adminProcedure.input(z.object({ linhas })).mutation(async ({ input }) => {
    const previa = await previaDaImportacao(input.linhas);
    if (previa.status !== "ok") throw new TRPCError({ code: "CONFLICT", message: RECUSADA[previa.status] });
    return { linhas: previa.linhas, ausentes: previa.ausentes, versao: previa.versao };
  }),

  confirm: adminProcedure
    .input(z.object({ linhas, versao: z.string().length(64), aceitas: z.array(z.string().max(20)).max(3000) }))
    .mutation(async ({ input, ctx }) => {
      const resultado = await importarAlunos(input.linhas, input.versao, input.aceitas);
      if (resultado.status !== "gravada") throw new TRPCError({ code: "CONFLICT", message: RECUSADA[resultado.status] });
      const { novos, atualizados, transferidos } = resultado;
      await logAuditAction("import_students", ctx.admin, undefined, "school_year", {
        name: `${novos} novos, ${atualizados} atualizados e ${transferidos} transferidos`,
      });
      await broadcast({ recarregar: true });
      return { novos, atualizados, transferidos };
    }),
});
