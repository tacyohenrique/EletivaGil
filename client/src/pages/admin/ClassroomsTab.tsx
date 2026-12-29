import { useState } from "react";
import { Edit2, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { corDaLetra } from "@/lib/cores";
import { rotuloDaSala, type Sala } from "@/lib/salas";
import { trpc } from "@/lib/trpc";
import PromotionDialog from "@/pages/admin/PromotionDialog";

const campo = "h-11 w-full rounded-xl border border-input bg-white px-3 text-sm disabled:opacity-60";
const azul = { background: "#003087" };
const NOVA = { number: 1, year: 1, track: "ADM" as Sala["track"], section: "A", name: "", color: "", colorHex: "#2980b9", canEnroll: true };

function SalaDialog({ sala, onClose }: { sala?: Sala; onClose: () => void }) {
  const utils = trpc.useUtils();
  const [form, setForm] = useState(() => {
    if (!sala) return NOVA;
    const { number, year, track, section, name, color, colorHex, canEnroll } = sala;
    return { number, year, track, section, name, color, colorHex, canEnroll };
  });
  const opcoes = (mensagem: string) => ({
    onSuccess: async () => {
      toast.success(mensagem);
      onClose();
      await utils.invalidate();
    },
    onError: (e: { message: string }) => toast.error(e.message),
  });
  const salvar = trpc.classrooms.save.useMutation(opcoes(sala ? "Sala atualizada!" : "Sala criada!"));
  const excluir = trpc.classrooms.remove.useMutation(opcoes("Sala excluída!"));
  const travada = !!sala?.usada;
  const ocupado = salvar.isPending || excluir.isPending;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="font-bold">{sala ? `Editar ${rotuloDaSala(sala)}` : "Nova sala"}</DialogTitle>
          <DialogDescription>
            {travada
              ? "Ano, curso e letra ficam travados porque a sala já tem alunos ou inscrições."
              : "Depois de criar, escolha em cada eletiva se esta sala entra."}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); salvar.mutate({ ...form, id: sala?.id }); }}>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="sala-ano">Ano</Label>
              <select id="sala-ano" value={form.year} disabled={travada} className={campo}
                onChange={e => setForm({ ...form, year: Number(e.target.value) })}>
                {[1, 2, 3].map(y => <option key={y} value={y}>{y}°</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sala-curso">Curso</Label>
              <select id="sala-curso" value={form.track} disabled={travada} className={campo}
                onChange={e => setForm({ ...form, track: e.target.value as Sala["track"] })}>
                <option>ADM</option>
                <option>DS</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sala-letra">Letra</Label>
              <Input id="sala-letra" required maxLength={2} value={form.section} disabled={travada} className="h-11 rounded-xl uppercase"
                onChange={e => setForm({ ...form, section: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5 col-span-2">
              <Label htmlFor="sala-nome">Nome da turma</Label>
              <Input id="sala-nome" required maxLength={64} value={form.name} className="h-11 rounded-xl"
                onChange={e => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sala-numero">Número</Label>
              <Input id="sala-numero" type="number" min={1} max={99} required value={form.number} className="h-11 rounded-xl"
                onChange={e => setForm({ ...form, number: Number(e.target.value) })} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5 col-span-2">
              <Label htmlFor="sala-cor">Nome da cor</Label>
              <Input id="sala-cor" required maxLength={32} value={form.color} className="h-11 rounded-xl"
                onChange={e => setForm({ ...form, color: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sala-tom">Tom</Label>
              <Input id="sala-tom" type="color" value={form.colorHex} className="h-11 rounded-xl p-1"
                onChange={e => setForm({ ...form, colorHex: e.target.value })} />
            </div>
          </div>
          <label className="flex items-center gap-3 rounded-xl border border-gray-200 p-3 text-sm">
            <input type="checkbox" checked={form.canEnroll} className="h-5 w-5 accent-[#003087]"
              onChange={e => setForm({ ...form, canEnroll: e.target.checked })} />
            Pode se inscrever nas eletivas
          </label>
          <DialogFooter>
            {sala && !sala.usada && (
              <Button type="button" variant="ghost" className="rounded-xl text-red-700 hover:text-red-800 sm:mr-auto" disabled={ocupado}
                onClick={() => { if (confirm(`Excluir a sala ${rotuloDaSala(sala)}?`)) excluir.mutate({ id: sala.id }); }}>
                Excluir
              </Button>
            )}
            <Button type="button" variant="outline" className="rounded-xl" onClick={onClose}>Cancelar</Button>
            <Button type="submit" className="rounded-xl border-0 text-white" style={azul} disabled={ocupado}>
              {salvar.isPending && <Loader2 className="w-4 h-4 animate-spin mr-2" />}Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function ClassroomsTab({ ano, temAnoAnterior }: { ano: number; temAnoAnterior: boolean }) {
  const utils = trpc.useUtils();
  const { data: salas = [], isLoading, isError } = trpc.classrooms.list.useQuery();
  const { data: eletivas = [] } = trpc.admin.listElectives.useQuery();
  const [aberta, setAberta] = useState<Sala | "nova">();
  const participar = trpc.classrooms.save.useMutation({
    onSuccess: async (_, { canEnroll }) => {
      toast.success(canEnroll ? "A sala já pode se inscrever." : "A sala não pode mais se inscrever.");
      await utils.invalidate();
    },
    onError: e => toast.error(e.message),
  });

  if (isLoading) return <p role="status" className="py-16 text-center text-gray-600">Carregando salas...</p>;
  if (isError) return <p role="alert" className="py-16 text-center text-gray-700">Não deu para carregar as salas. Atualize a página.</p>;

  const alternar = ({ id, number, year, track, section, name, color, colorHex, canEnroll }: Sala) =>
    participar.mutate({ id, number, year, track, section, name, color, colorHex, canEnroll: !canEnroll });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-lg text-gray-900">Salas</h3>
          <p className="text-sm text-gray-600 mt-0.5">
            Desligar uma sala impede novas inscrições. Quem já está inscrito continua na eletiva.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PromotionDialog ano={ano} temAnoAnterior={temAnoAnterior} salas={salas} />
          <Button className="rounded-xl border-0 text-white font-semibold" style={azul} onClick={() => setAberta("nova")}>
            <Plus className="w-4 h-4 mr-1.5" />Nova sala
          </Button>
        </div>
      </div>

      {[1, 2, 3].map(year => {
        const doAno = salas.filter(s => s.year === year);
        return (
          <section key={year}>
            <h4 className="text-xs font-bold uppercase tracking-widest mb-3 text-[#003087]">{year}° Ano</h4>
            {doAno.length === 0 ? (
              <p className="border-2 border-dashed border-gray-100 rounded-xl p-4 text-center text-xs text-gray-600">Nenhuma sala do {year}° ano</p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {doAno.map(sala => {
                  const nomes = eletivas.filter(e => e.isActive && e.classroomIds.includes(sala.id)).map(e => e.name);
                  return (
                    <li key={sala.id} className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-bold text-gray-900">{rotuloDaSala(sala)}</p>
                          <span className="classroom-badge mt-1 max-w-full break-words" style={{ backgroundColor: sala.colorHex, color: corDaLetra(sala.colorHex) }}>
                            {sala.name}
                          </span>
                        </div>
                        <Button size="sm" variant="outline" className="h-9 rounded-lg text-xs" aria-label={`Editar ${rotuloDaSala(sala)}`}
                          onClick={() => setAberta(sala)}>
                          <Edit2 className="w-3 h-3 mr-1" />Editar
                        </Button>
                      </div>
                      <p className="text-sm text-gray-600">
                        {sala.studentCount === 1 ? "1 aluno" : `${sala.studentCount} alunos`}
                        {" · "}
                        {nomes.length === 0 ? "nenhuma eletiva" : nomes.join(", ")}
                      </p>
                      <label className="flex items-center gap-2.5 text-sm text-gray-800">
                        <input type="checkbox" checked={sala.canEnroll} disabled={participar.isPending} className="h-5 w-5 accent-[#003087]"
                          aria-label={`${rotuloDaSala(sala)} pode se inscrever`} onChange={() => alternar(sala)} />
                        Pode se inscrever
                        {!sala.canEnroll && <Badge variant="outline">Não participa</Badge>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}

      {aberta && <SalaDialog sala={aberta === "nova" ? undefined : aberta} onClose={() => setAberta(undefined)} />}
    </div>
  );
}
