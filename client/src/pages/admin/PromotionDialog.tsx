import { useState } from "react";
import { GraduationCap, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resumoDaVirada, rotuloDaSala, sugerirDestinos, type Sala } from "@/lib/salas";
import { trpc } from "@/lib/trpc";

const FRASE = "APAGAR 3 ANO";
const alunos = (n: number) => (n === 1 ? "1 aluno" : `${n} alunos`);

function Conteudo({ ano, salas, onClose }: { ano: number; salas: Sala[]; onClose: () => void }) {
  const utils = trpc.useUtils();
  const [escolhas, setEscolhas] = useState<Record<number, number>>({});
  const [frase, setFrase] = useState("");
  const { origens, sobem, apagar, ficam } = resumoDaVirada(salas);
  const destinos = { ...sugerirDestinos(salas), ...escolhas };
  const passar = trpc.classrooms.promote.useMutation({
    onSuccess: async ({ promovidos, apagados }) => {
      toast.success(`${alunos(promovidos)} no ano seguinte e ${alunos(apagados)} do 3° ano fora do sistema.`);
      onClose();
      await utils.invalidate();
    },
    onError: async e => {
      toast.error(e.message);
      await utils.classrooms.invalidate();
    },
  });
  const pronto = origens.every(s => destinos[s.id]) && frase.trim().toUpperCase() === FRASE;

  return (
    <form className="space-y-4" onSubmit={e => {
      e.preventDefault();
      passar.mutate({ year: ano, apagar, confirmacao: FRASE, destinos: origens.map(s => ({ de: s.id, para: destinos[s.id] })) });
    }}>
      {origens.length > 0 && (
        <div className="space-y-2">
          {origens.map(s => (
            <div key={s.id} className="grid grid-cols-2 items-center gap-3">
              <Label htmlFor={`destino-${s.id}`} className="block text-sm leading-snug">
                {rotuloDaSala(s)} <span className="font-normal text-gray-600">({alunos(s.studentCount)})</span>
              </Label>
              <select id={`destino-${s.id}`} required value={destinos[s.id] ?? ""} className="h-10 w-full rounded-xl border border-input bg-white px-3 text-sm"
                onChange={e => setEscolhas({ ...escolhas, [s.id]: Number(e.target.value) })}>
                <option value="" disabled>Escolha a sala</option>
                {salas.filter(d => d.year === s.year + 1).map(d => <option key={d.id} value={d.id}>{rotuloDaSala(d)} · {d.name}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 space-y-1.5">
        <p><strong>{alunos(sobem)}</strong> {sobem === 1 ? "passa" : "passam"} de ano.</p>
        <p>
          <strong>{alunos(apagar)}</strong> do 3° ano {apagar === 1 ? "será apagado" : "serão apagados"}, com todas as inscrições.
          Eles somem também dos relatórios dos anos anteriores.
        </p>
        {ficam > 0 && <p>{ficam === 1 ? "1 pessoa que administra o painel fica" : `${ficam} pessoas que administram o painel ficam`} no 3° ano.</p>}
        <p>Não dá para desfazer. Antes, exporte os relatórios e faça uma cópia do banco.</p>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="frase-virada">Para confirmar, digite {FRASE}</Label>
        <Input id="frase-virada" autoComplete="off" value={frase} onChange={e => setFrase(e.target.value)} className="h-11 rounded-xl" />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-xl" onClick={onClose}>Cancelar</Button>
        <Button type="submit" variant="destructive" className="rounded-xl" disabled={!pronto || passar.isPending}>
          {passar.isPending && <Loader2 className="w-4 h-4 animate-spin mr-2" />}Passar de ano e apagar o 3°
        </Button>
      </DialogFooter>
    </form>
  );
}

export default function PromotionDialog({ ano, temAnoAnterior, salas }: { ano: number; temAnoAnterior: boolean; salas: Sala[] }) {
  const [aberto, setAberto] = useState(false);
  const { data: feita } = trpc.classrooms.promoted.useQuery();

  return (
    <>
      <Button variant="outline" className="rounded-xl bg-white" onClick={() => setAberto(true)}>
        <GraduationCap className="w-4 h-4 mr-1.5" />Passar alunos de ano
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="font-bold">Passar os alunos de ano</DialogTitle>
            <DialogDescription>
              {feita
                ? `Os alunos já passaram de ano em ${ano}. A próxima vez é depois de abrir ${ano + 1}.`
                : !temAnoAnterior
                  ? `Primeiro abra o ano letivo de ${ano + 1}, no alto da página. Depois volte aqui.`
                  : `Virada para ${ano}: o 1° ano vai para o 2° e o 2° vai para o 3°. Faça antes de cadastrar os alunos novos, senão eles sobem junto.`}
            </DialogDescription>
          </DialogHeader>
          {feita === false && temAnoAnterior && <Conteudo ano={ano} salas={salas} onClose={() => setAberto(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
