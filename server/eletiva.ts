import { z } from "zod";

export const camposEletiva = z.object({
  name: z.string().trim().min(1, "Informe o nome da eletiva.").max(128, "Informe o nome da eletiva com até 128 caracteres."),
  teacherName: z.string().trim().min(1, "Informe o nome do professor.").max(128, "Informe o nome do professor com até 128 caracteres."),
  maxStudents: z.number().int("Informe um número inteiro de vagas.").min(1, "Informe de 1 a 100 vagas.").max(100, "Informe de 1 a 100 vagas."),
});

export function participaDasEletivas(aluno: { isAdmin: boolean }, turma: { year: number; track: string }) {
  return !aluno.isAdmin && !(turma.year === 1 && turma.track === "DS");
}
