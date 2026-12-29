import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { router } from "./_core/trpc";
import { getElectiveById } from "./db";
import { adminProcedure } from "./session";
import { conferirSalas, salasEscolhidas } from "./routers-salas";
import { broadcast } from "./vacancies";
import {
  abrirAnoLetivo,
  createElectiveExtended,
  deleteElective,
  getAuditLogs,
  logAuditAction,
  moveStudentToElective,
  removeStudentFromElective,
} from "./db-extended";

// ─── Extended Admin Router ───────────────────────────────────────────────────
const ANO_RECUSADO = {
  fora_de_ordem: "Este ano letivo já foi aberto. Atualize a página.",
  cedo_demais: "Ainda é cedo para abrir esse ano letivo.",
  inscricoes_abertas: "Há inscrições abertas. Espere o período terminar ou desative-o antes de abrir o ano novo.",
};

export const adminExtendedRouter = router({
  // ─── School Year Management ──────────────────────────────────────────────
  openSchoolYear: adminProcedure
    .input(z.object({ year: z.number().int() }))
    .mutation(async ({ input, ctx }) => {
      const resultado = await abrirAnoLetivo(input.year);
      if (resultado !== "aberto") throw new TRPCError({ code: "CONFLICT", message: ANO_RECUSADO[resultado] });
      await broadcast({ recarregar: true });
      await logAuditAction("open_school_year", ctx.admin, undefined, "school_year", { name: String(input.year) });
      return { success: true };
    }),

  // ─── Elective Management ─────────────────────────────────────────────────
  createElective: adminProcedure
    .input(
      z.object({
        name: z.string().min(1),
        teacherName: z.string().min(1),
        description: z.string().optional(),
        year: z.number().int().min(1).max(3),
        track: z.enum(["ADM", "DS"]),
        maxStudents: z.number().int().min(1).max(100),
        classroomIds: salasEscolhidas.optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const { classroomIds, ...dados } = input;
      await conferirSalas(classroomIds, dados.year);
      try {
        const electiveId = await createElectiveExtended({ ...dados, isActive: true }, classroomIds);
        await broadcast({ recarregar: true });
        await logAuditAction("create_elective", ctx.admin, electiveId, "elective", input);
        return { success: true, electiveId };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Erro ao criar eletiva",
        });
      }
    }),

  deleteElective: adminProcedure
    .input(z.object({ electiveId: z.number().int() }))
    .mutation(async ({ input, ctx }) => {
      const eletiva = await getElectiveById(input.electiveId);
      if (!eletiva) throw new TRPCError({ code: "NOT_FOUND", message: "Eletiva não encontrada" });
      const resultado = await deleteElective(input.electiveId);
      if (resultado === "missing") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Esta eletiva é de um ano letivo encerrado" });
      }
      if (resultado === "has_students") {
        throw new TRPCError({ code: "CONFLICT", message: "Troque os alunos de eletiva antes de excluir, ou desative-a" });
      }
      await broadcast({ recarregar: true });
      await logAuditAction("delete_elective", ctx.admin, input.electiveId, "elective", { name: eletiva.name });
      return { success: true };
    }),

  // ─── Student Management ──────────────────────────────────────────────────
  moveStudentToElective: adminProcedure
    .input(
      z.object({
        studentId: z.number().int(),
        electiveId: z.number().int(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const resultado = await moveStudentToElective(input.studentId, input.electiveId);
      if (resultado !== "moved") {
        throw new TRPCError({
          code: "CONFLICT",
          message: {
            full: "A eletiva escolhida está lotada",
            unavailable: "Eletiva indisponível",
            other_classroom: "Esta eletiva não está aberta para a sala do aluno",
          }[resultado],
        });
      }
      await broadcast({ recarregar: true });
      await logAuditAction("move_student", ctx.admin, input.studentId, "student", {
        electiveId: input.electiveId,
      });
      return { success: true };
    }),

  removeStudentFromElective: adminProcedure
    .input(z.object({ studentId: z.number().int() }))
    .mutation(async ({ input, ctx }) => {
      try {
        await removeStudentFromElective(input.studentId);
        await broadcast({ recarregar: true });
        await logAuditAction("remove_student", ctx.admin, input.studentId, "student");
        return { success: true };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Erro ao remover aluno",
        });
      }
    }),

  // ─── Audit Logs ──────────────────────────────────────────────────────────
  getAuditLogs: adminProcedure.query(() => getAuditLogs(100)),

});

export type AdminExtendedRouter = typeof adminExtendedRouter;
