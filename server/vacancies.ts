/**
 * Envia as vagas atualizadas a quem está com a página aberta.
 * Com `recarregar`, a página também busca de novo as eletivas, o período e a inscrição.
 */
export async function broadcast({ recarregar = false } = {}): Promise<void> {
  try {
    // Importado sob demanda: _core/index depende dos roteadores
    const { broadcastVacancies, io } = await import("./_core/index");
    await broadcastVacancies();
    if (recarregar) io?.emit("painel_mudou");
  } catch (error) {
    console.error("Não foi possível atualizar as vagas ao vivo:", error);
  }
}
