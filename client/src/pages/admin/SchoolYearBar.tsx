import { CalendarPlus } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";

/** Escolhe o ano letivo mostrado no painel e abre o próximo. `anos` vem do mais novo para o mais antigo. */
export default function SchoolYearBar({ anos, ano, onEscolher }: {
  anos: number[]; ano: number; onEscolher: (ano: number) => void;
}) {
  const utils = trpc.useUtils();
  const [atual] = anos;
  const proximo = atual + 1;
  const abrir = trpc.adminExtended.openSchoolYear.useMutation({
    onSuccess: async () => {
      await utils.invalidate();
      onEscolher(proximo);
      toast.success(`Ano letivo de ${proximo} aberto!`);
    },
    onError: e => toast.error(e.message),
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="ano-letivo" className="text-sm font-semibold">Ano letivo</Label>
        <select id="ano-letivo" value={ano} onChange={e => onEscolher(Number(e.target.value))}
          className="h-10 rounded-xl border border-input bg-white px-3 text-sm">
          {anos.map(a => <option key={a} value={a}>{a}{a === atual ? " (atual)" : ""}</option>)}
        </select>

        {/* O servidor só abre até o ano que vem */}
        {ano === atual && atual <= new Date().getFullYear() && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="h-10 rounded-xl bg-white" disabled={abrir.isPending}>
                <CalendarPlus className="w-4 h-4 mr-2" />Abrir {proximo}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Abrir o ano letivo de {proximo}?</AlertDialogTitle>
                <AlertDialogDescription>
                  Eletivas, períodos e inscrições começam vazios em {proximo}, e todos os alunos podem escolher de novo.
                  O que foi feito em {atual} continua aqui, só para consulta. Os alunos só mudam de sala
                  quando você usar "Passar alunos de ano", na aba Salas. Não dá para voltar atrás.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Continuar em {atual}</AlertDialogCancel>
                <AlertDialogAction onClick={() => abrir.mutate({ year: proximo })}>Abrir {proximo}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>

      {ano !== atual && (
        <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Você está consultando {ano}. Para mudar eletivas, períodos e inscrições, volte para {atual}.
        </p>
      )}
    </div>
  );
}
