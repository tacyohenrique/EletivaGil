import { expect, it } from "vitest";
import { corDaLetra } from "../client/src/lib/cores";

it("escolhe a letra conforme a cor da turma", () => {
  for (const clara of ["#F1C40F", "#ffffff", "#27AE60"]) expect(corDaLetra(clara)).toBe("#000000");
  for (const escura of ["#003087", "#C0392B", "#000000"]) expect(corDaLetra(escura)).toBe("#ffffff");
});
