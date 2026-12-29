/** Escapa nomes vindos do cadastro antes de montar o relatório em HTML. */
export function escaparHtml(texto: string | null | undefined): string {
  const entidades: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return (texto ?? "").replace(/[&<>"']/g, c => entidades[c]);
}

/** Cria um nome de aba aceito pelo Excel: até 31 caracteres, sem símbolos proibidos e sem repetição. */
export function nomeDeAba(nome: string, usados: Set<string>): string {
  const base = nome.replace(/[:\\/?*[\]]/g, " ").trim().slice(0, 31) || "Eletiva";
  let aba = base;
  for (let n = 2; usados.has(aba.toLowerCase()); n++) {
    const sufixo = ` (${n})`;
    aba = base.slice(0, 31 - sufixo.length) + sufixo;
  }
  usados.add(aba.toLowerCase());
  return aba;
}

interface EletivaPdf {
  id: number;
  year: number;
  track: string;
  name: string;
  teacherName: string;
}

interface InscricaoPdf {
  electiveId: number;
  studentName: string;
  studentMatricula: string;
  classroomName: string;
  enrolledAt: Date | string;
}

export function listasDoPdf(eletivas: EletivaPdf[], inscricoes: InscricaoPdf[]) {
  const porEletiva = new Map<number, InscricaoPdf[]>();
  for (const inscricao of inscricoes) {
    const lista = porEletiva.get(inscricao.electiveId) ?? [];
    lista.push(inscricao);
    porEletiva.set(inscricao.electiveId, lista);
  }

  let html = "";
  for (const ano of [1, 2, 3]) {
    const ofertas = eletivas.filter(e => e.year === ano);
    if (!ofertas.length) continue;
    html += `<h2>${ano}º Ano</h2>`;
    for (const oferta of ofertas) {
      const alunos = porEletiva.get(oferta.id) ?? [];
      const unidade = alunos.length === 1 ? "aluno" : "alunos";
      html += `<h3>${escaparHtml(oferta.track)} — ${escaparHtml(oferta.name)} — ${escaparHtml(oferta.teacherName)} (${alunos.length} ${unidade})</h3>`;
      if (!alunos.length) continue;
      html += `<table><thead><tr><th>#</th><th>Aluno</th><th>Matrícula</th><th>Turma</th><th>Inscrito em</th></tr></thead><tbody>`;
      alunos.forEach((aluno, i) => {
        html += `<tr><td>${i + 1}</td><td>${escaparHtml(aluno.studentName)}</td>
          <td>${escaparHtml(aluno.studentMatricula)}</td><td>${escaparHtml(aluno.classroomName)}</td>
          <td>${new Date(aluno.enrolledAt).toLocaleDateString("pt-BR")}</td></tr>`;
      });
      html += "</tbody></table>";
    }
  }
  return html;
}
