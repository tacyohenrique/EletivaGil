import { useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lerPlanilha, sugerirSala, type AbaLida } from "@/lib/planilha";
import { rotuloDaSala } from "@/lib/salas";
import { trpc, type RouterOutputs } from "@/lib/trpc";

type Previa = RouterOutputs["students"]["preview"];
type Situacao = Previa["linhas"][number]["situacao"];

const LIMITE = 100;
const campo = "h-10 w-full rounded-xl border border-input bg-white px-3 text-sm";
const alunos = (n: number) => (n === 1 ? "1 aluno" : `${n} alunos`);
const SITUACOES: [Situacao, string][] = [
  ["invalido", "Com erro"], ["revisar", "Para revisar"], ["novo", "Novos"], ["transferido", "Mudam de sala"],
  ["atualizado", "Atualizados"], ["repetido", "Repetidos"], ["igual", "Sem mudança"],
];

function Conferencia({ previa, aceitas, onAceitar, nomeDaSala }: {
  previa: Previa; aceitas: string[]; onAceitar: (matriculas: string[]) => void; nomeDaSala: Map<number, string>;
}) {
  const total = (s: Situacao, sala?: number) =>
    previa.linhas.filter(l => l.situacao === s && (sala === undefined || l.classroomId === sala)).length;
  const presentes = SITUACOES.filter(([s]) => total(s) > 0);
  const [aberta, setAberta] = useState<Situacao | "ausente">(presentes[0]?.[0] ?? "igual");
  const lista = aberta === "ausente" ? [] : previa.linhas.filter(l => l.situacao === aberta);
  const salas = Array.from(new Set(previa.linhas.map(l => l.classroomId)));

  return (
    <div className="space-y-4">
      <ul className="space-y-1 text-sm">
        {salas.map(id => (
          <li key={id}>
            <strong>{nomeDaSala.get(id)}:</strong>{" "}
            {SITUACOES.filter(([s]) => total(s, id) > 0).map(([s, nome]) => `${total(s, id)} ${nome.toLowerCase()}`).join(", ")}
          </li>
        ))}
      </ul>

      <div className="space-y-1.5">
        <Label htmlFor="situacao-importacao">Ver alunos</Label>
        <select id="situacao-importacao" value={aberta} className={campo} onChange={e => setAberta(e.target.value as Situacao | "ausente")}>
          {presentes.map(([s, nome]) => <option key={s} value={s}>{nome} ({total(s)})</option>)}
          {previa.ausentes.length > 0 && <option value="ausente">Fora da planilha ({previa.ausentes.length})</option>}
        </select>
      </div>

      {aberta === "invalido" && <p className="text-sm text-red-800">Corrija estas linhas na planilha e envie de novo. Nada é gravado enquanto houver erro.</p>}
      {aberta === "revisar" && (
        <p className="text-sm text-amber-900">
          A data de nascimento é diferente da cadastrada. Marque só quem você conferiu. Quem ficar desmarcado não muda.
        </p>
      )}
      {aberta === "ausente" && <p className="text-sm text-gray-700">Estão nessas salas, mas não na planilha. Eles continuam cadastrados.</p>}

      <ul className="max-h-64 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200 text-sm" tabIndex={0} aria-label="Alunos da situação escolhida">
        {aberta === "ausente"
          ? previa.ausentes.slice(0, LIMITE).map(a => (
            <li key={a.matricula} className="px-3 py-2">{a.name} <span className="text-gray-600">· {a.matricula} · {a.sala}</span></li>
          ))
          : lista.slice(0, LIMITE).map(l => (
            <li key={`${l.aba}-${l.linha}`} className="px-3 py-2">
              <label className="flex items-start gap-2">
                {aberta === "revisar" && (
                  <input type="checkbox" className="mt-1 size-4 shrink-0" checked={aceitas.includes(l.matricula)}
                    onChange={e => onAceitar(e.target.checked ? [...aceitas, l.matricula] : aceitas.filter(m => m !== l.matricula))} />
                )}
                <span className="min-w-0 break-words">
                  {l.name || "Sem nome"} <span className="text-gray-600">· {l.matricula || "sem matrícula"} · {l.aba}, linha {l.linha}</span>
                  {l.detalhes.map(d => <span key={d} className="block text-gray-700">{d}</span>)}
                </span>
              </label>
            </li>
          ))}
      </ul>
      {(aberta === "ausente" ? previa.ausentes : lista).length > LIMITE && <p className="text-sm text-gray-600">Mostrando os {LIMITE} primeiros.</p>}
    </div>
  );
}

function Conteudo({ onClose }: { onClose: () => void }) {
  const utils = trpc.useUtils();
  const { data: salas = [], isLoading } = trpc.classrooms.list.useQuery();
  const [abas, setAbas] = useState<AbaLida[]>([]);
  const [escolhas, setEscolhas] = useState<Record<number, number>>({});
  const [lendo, setLendo] = useState(false);
  const [aceitas, setAceitas] = useState<string[]>([]);
  const conferir = trpc.students.preview.useMutation({ onError: e => { toast.error(e.message); } });
  const gravar = trpc.students.confirm.useMutation({
    onSuccess: async ({ novos, atualizados, transferidos }) => {
      toast.success(`${novos} novos, ${atualizados} atualizados e ${transferidos} em outra sala.`);
      onClose();
      await utils.invalidate();
    },
    onError: e => {
      toast.error(e.message);
      conferir.reset();
    },
  });

  // 0 é "não importar"
  const salaDaAba = (i: number) => escolhas[i] ?? (abas[i].problema ? 0 : sugerirSala(abas[i], salas));
  const linhas = abas.flatMap((aba, i) => {
    const classroomId = salaDaAba(i);
    return classroomId ? aba.linhas.map(l => ({ ...l, aba: aba.nome, classroomId })) : [];
  });
  const faltaEscolher = abas.some((_, i) => salaDaAba(i) === undefined);
  const previa = conferir.data;
  const mudam = previa?.linhas.filter(l =>
    ["novo", "atualizado", "transferido"].includes(l.situacao) || (l.situacao === "revisar" && aceitas.includes(l.matricula))).length ?? 0;
  const comErro = previa?.linhas.some(l => l.situacao === "invalido");

  const abrir = async (arquivo?: File) => {
    setAbas([]);
    setEscolhas({});
    if (!arquivo) return;
    if (arquivo.size > 5 * 1024 * 1024) {
      toast.error("O arquivo passa de 5 MB.");
      return;
    }
    setLendo(true);
    try {
      setAbas(await lerPlanilha(arquivo));
    } catch {
      toast.error("Não consegui ler este arquivo. Envie uma planilha .xls ou .xlsx sem senha.");
    } finally {
      setLendo(false);
    }
  };

  if (previa) {
    return (
      <div className="space-y-4">
        <Conferencia previa={previa} aceitas={aceitas} onAceitar={setAceitas} nomeDaSala={new Map(salas.map(s => [s.id, rotuloDaSala(s)]))} />
        <DialogFooter>
          <Button variant="outline" className="rounded-xl" disabled={gravar.isPending} onClick={() => { conferir.reset(); setAceitas([]); }}>Voltar</Button>
          <Button className="rounded-xl" disabled={comErro || mudam === 0 || gravar.isPending}
            onClick={() => gravar.mutate({ linhas, versao: previa.versao, aceitas })}>
            {gravar.isPending && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
            {comErro ? "Há linhas com erro" : mudam === 0 ? "Nada para gravar" : `Gravar ${alunos(mudam)}`}
          </Button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="planilha">Planilha (.xls ou .xlsx)</Label>
        <Input id="planilha" type="file" accept=".xls,.xlsx" className="h-11 rounded-xl" disabled={isLoading || conferir.isPending}
          onChange={e => void abrir(e.target.files?.[0])} />
      </div>
      {lendo && <p role="status" className="text-sm text-gray-600">Lendo a planilha...</p>}
      {abas.map((aba, i) => (
        <div key={`${aba.nome}-${i}`} className="space-y-2 rounded-xl border border-gray-200 p-3">
          <p className="text-sm font-semibold">
            {aba.nome} {aba.linhas.length > 0 && <Badge variant="outline" className="ml-1">{alunos(aba.linhas.length)}</Badge>}
          </p>
          {aba.problema
            ? <p className="text-sm text-amber-900">{aba.problema} Esta aba não será importada.</p>
            : (
              <>
                <Label htmlFor={`sala-da-aba-${i}`} className="block text-sm">Sala destes alunos</Label>
                <select id={`sala-da-aba-${i}`} value={salaDaAba(i) ?? ""} className={campo}
                  onChange={e => setEscolhas({ ...escolhas, [i]: Number(e.target.value) })}>
                  <option value="" disabled>Escolha a sala</option>
                  {salas.map(s => <option key={s.id} value={s.id}>{rotuloDaSala(s)} · {s.name}</option>)}
                  <option value={0}>Não importar esta aba</option>
                </select>
                {aba.ignoradas > 0 && (
                  <p className="text-sm text-gray-600">
                    {aba.ignoradas === 1 ? "1 linha sem matrícula e nascimento ficou" : `${aba.ignoradas} linhas sem matrícula e nascimento ficaram`} de fora.
                  </p>
                )}
              </>
            )}
        </div>
      ))}
      <DialogFooter>
        <Button variant="outline" className="rounded-xl" onClick={onClose}>Cancelar</Button>
        <Button className="rounded-xl" disabled={linhas.length === 0 || faltaEscolher || conferir.isPending} onClick={() => conferir.mutate({ linhas })}>
          {conferir.isPending && <Loader2 className="w-4 h-4 animate-spin mr-2" />}Conferir
        </Button>
      </DialogFooter>
    </div>
  );
}

/** Lê a planilha no navegador, mostra o que vai mudar e só então grava. */
export default function ImportDialog() {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Button variant="outline" className="rounded-xl" onClick={() => setAberto(true)}>
        <FileSpreadsheet className="w-4 h-4 mr-2" />Importar planilha
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="font-bold">Importar alunos</DialogTitle>
            <DialogDescription>Nada é gravado antes de você conferir. Só matrícula, nome e nascimento são usados.</DialogDescription>
          </DialogHeader>
          <Conteudo onClose={() => setAberto(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
