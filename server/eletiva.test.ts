import { expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import { appRouter } from "./routers";
import { camposEletiva, participaDasEletivas } from "./eletiva";

const admin = appRouter.createCaller({
  user: { id: 1, role: "admin" } as TrpcContext["user"],
  req: { headers: {} } as TrpcContext["req"],
  res: {} as TrpcContext["res"],
});
const oferta = { name: "Robótica", teacherName: "Ana", maxStudents: 20, year: 1, track: "DS" as const };

it("aceita 128 caracteres no nome e no professor", () => {
  const texto = "a".repeat(128);
  expect(camposEletiva.safeParse({ ...oferta, name: texto, teacherName: texto }).success).toBe(true);
});

it.each([
  [{ name: " " }, "Informe o nome da eletiva."],
  [{ teacherName: "" }, "Informe o nome do professor."],
  [{ name: "a".repeat(129) }, "Informe o nome da eletiva com até 128 caracteres."],
  [{ teacherName: "a".repeat(129) }, "Informe o nome do professor com até 128 caracteres."],
  [{ maxStudents: 0 }, "Informe de 1 a 100 vagas."],
  [{ maxStudents: 101 }, "Informe de 1 a 100 vagas."],
  [{ maxStudents: 1.5 }, "Informe um número inteiro de vagas."],
] as const)("valida criação e edição de %o", async (campos, message) => {
  const erro = { code: "BAD_REQUEST", message };
  await expect(admin.adminExtended.createElective({ ...oferta, ...campos })).rejects.toMatchObject(erro);
  await expect(admin.admin.updateElective({ id: 1, ...campos })).rejects.toMatchObject(erro);
});

it("registra o erro interno sem expor detalhes ao administrador", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const falha = new Error("conexão interna");
  vi.spyOn(await import("./db-extended"), "createElectiveExtended").mockRejectedValueOnce(falha);
  try {
    await expect(admin.adminExtended.createElective(oferta)).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "O serviço está indisponível no momento. Tente novamente em instantes.",
    });
    expect(log).toHaveBeenCalledWith("Falha em", "adminExtended.createElective", falha);
  } finally {
    vi.restoreAllMocks();
  }
});

it.each([
  [false, 1, "DS", false],
  [false, 1, "ADM", true],
  [false, 2, "DS", true],
  [false, 3, "DS", true],
  [true, 2, "ADM", false],
] as const)("participação para administrador=%s, ano=%i, curso=%s", (isAdmin, year, track, esperado) => {
  expect(participaDasEletivas({ isAdmin }, { year, track })).toBe(esperado);
});
