const PAGINAS = ["/dashboard", "/admin"];

/** Lê o endereço da entrada. Só aceita voltar para páginas do próprio sistema. */
export function lerEntrada(busca: string) {
  const parametros = new URLSearchParams(busca);
  const voltar = parametros.get("voltar") ?? "";
  return {
    sessaoVenceu: parametros.get("motivo") === "sessao",
    voltar: PAGINAS.includes(voltar) ? voltar : undefined,
  };
}

/** Quem administra volta para onde estava. O aluno só tem a própria página. */
export const paginaInicial = (isAdmin: boolean, voltar?: string) =>
  isAdmin ? voltar ?? "/admin" : "/dashboard";

/** Recarrega na entrada, para nada da pessoa anterior ficar em memória. */
export function sairPorSessaoVencida() {
  if (window.location.pathname === "/login") return;
  window.location.assign(`/login?motivo=sessao&voltar=${window.location.pathname}`);
}
