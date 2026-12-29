import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { publicProcedure, router } from "./_core/trpc";
import { getAllClassrooms } from "./db";
import { logAuditAction } from "./db-extended";
import {
  excluirSala, listarSalas, passarDeAno, rotuloDaSala, salasQueNaoParticipam, salvarSala, viradaFeita,
} from "./salas";
import { adminProcedure } from "./session";
import { broadcast } from "./vacancies";

export const FRASE_DA_VIRADA = "APAGAR 3 ANO";

export const salasEscolhidas = z.array(z.number().int()).min(1, "Escolha pelo menos uma sala").max(100)
  .transform(ids => Array.from(new Set(ids)));

export async function conferirSalas(ids: number[] | undefined, ano: number) {
  if (!ids) return;
  const salas = new Map((await getAllClassrooms()).map(s => [s.id, s]));
  if (ids.some(id => !salas.has(id))) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Uma das salas não existe mais. Atualize a página." });
  }
  if (ids.some(id => salas.get(id)?.year !== ano)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Selecione apenas salas do ano da eletiva." });
  }
}

const texto = (max: number) => z.string().trim().min(1).max(max);
const dadosDaSala = z.object({
  number: z.number().int().min(1).max(99),
  year: z.number().int().min(1).max(3),
  track: z.enum(["ADM", "DS"]),
  section: z.string().trim().toUpperCase().regex(/^[A-Z]{1,2}$/, "Use uma letra, como A ou B"),
  name: texto(64),
  color: texto(32),
  colorHex: z.string().regex(/^#[\da-fA-F]{6}$/, "Escolha uma cor válida"),
  canEnroll: z.boolean(),
});

const SALA_RECUSADA = {
  ausente: { code: "NOT_FOUND", message: "Sala não encontrada" },
  repetida: { code: "CONFLICT", message: "Já existe uma sala com esse ano, curso e letra" },
  usada: { code: "CONFLICT", message: "Esta sala já tem alunos ou inscrições. Dá para mudar só nome, número, cor e participação." },
} as const;

const VIRADA_RECUSADA = {
  desatualizado: "Os dados mudaram desde que a página abriu. Atualize e confira de novo.",
  ja_feita: "Os alunos já passaram de ano neste ano letivo.",
  ano_novo_fechado: "Abra o ano letivo novo antes de passar os alunos de ano.",
  inscricoes_abertas: "Há inscrições abertas. Desative o período antes de passar os alunos de ano.",
  ja_ha_inscritos: "Já há inscrições neste ano letivo. A passagem de ano vem antes delas.",
};

export const classroomsRouter = router({
  // A tela de entrada avisa quem não participa, antes de a pessoa tentar entrar
  notEnrolling: publicProcedure.query(() => salasQueNaoParticipam()),

  list: adminProcedure.query(() => listarSalas()),

  save: adminProcedure
    .input(dadosDaSala.extend({ id: z.number().int().optional() }))
    .mutation(async ({ input: { id, ...dados }, ctx }) => {
      const resultado = await salvarSala(dados, id);
      if (resultado.status !== "salva") throw new TRPCError(SALA_RECUSADA[resultado.status]);
      await logAuditAction(id === undefined ? "create_classroom" : "update_classroom", ctx.admin, resultado.id, "classroom", {
        ...dados, name: `${rotuloDaSala(dados)} (${dados.name})`,
      });
      await broadcast({ recarregar: true });
      return { id: resultado.id };
    }),

  remove: adminProcedure
    .input(z.object({ id: z.number().int() }))
    .mutation(async ({ input, ctx }) => {
      const resultado = await excluirSala(input.id);
      if (resultado.status === "usada") {
        throw new TRPCError({ code: "CONFLICT", message: "Esta sala tem alunos ou inscrições e não pode ser excluída" });
      }
      if (resultado.status === "ausente") throw new TRPCError(SALA_RECUSADA.ausente);
      await logAuditAction("delete_classroom", ctx.admin, input.id, "classroom", {
        name: `${rotuloDaSala(resultado.sala)} (${resultado.sala.name})`,
      });
      await broadcast({ recarregar: true });
      return { success: true };
    }),

  promoted: adminProcedure.query(() => viradaFeita()),

  promote: adminProcedure
    .input(z.object({
      year: z.number().int(),
      destinos: z.array(z.object({ de: z.number().int(), para: z.number().int() })).max(100),
      apagar: z.number().int().min(0),
      confirmacao: z.literal(FRASE_DA_VIRADA),
    }))
    .mutation(async ({ input, ctx }) => {
      const resultado = await passarDeAno(input);
      if (resultado.status === "sem_destino") {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Escolha para qual sala vai o ${resultado.sala}` });
      }
      if (resultado.status !== "feita") {
        throw new TRPCError({ code: "CONFLICT", message: VIRADA_RECUSADA[resultado.status] });
      }
      const { promovidos, apagados } = resultado;
      await logAuditAction("promote_students", ctx.admin, undefined, "school_year", {
        name: `${input.year}: ${promovidos} passaram e ${apagados} do 3° ano foram apagados`, promovidos, apagados,
      });
      await broadcast({ recarregar: true });
      return { promovidos, apagados };
    }),
});
