import { rotuloDaSala } from "@/lib/salas";
import { trpc } from "@/lib/trpc";

/** Marca as salas que podem escolher a eletiva. */
export default function ClassroomPicker({ ano, marcadas, onMudar }: { ano: number; marcadas: number[]; onMudar: (ids: number[]) => void }) {
  const { data = [], isLoading } = trpc.classrooms.list.useQuery();
  const salas = data.filter(sala => sala.year === ano);
  const alternar = (id: number) =>
    onMudar(marcadas.includes(id) ? marcadas.filter(m => m !== id) : [...marcadas, id]);

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">Salas do {ano}º ano que podem escolher</legend>
      {isLoading && <p role="status" className="text-sm text-gray-600">Carregando salas...</p>}
      {!isLoading && salas.length === 0 && <p className="text-sm text-gray-600">Cadastre salas deste ano na aba Salas.</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {salas.map(sala => (
          <label key={sala.id} className="flex min-h-10 items-center gap-2 rounded-xl border border-gray-200 px-3 py-2 text-sm">
            <input type="checkbox" checked={marcadas.includes(sala.id)} onChange={() => alternar(sala.id)} className="h-4 w-4 shrink-0 accent-[#003087]" />
            <span>{rotuloDaSala(sala)}{!sala.canEnroll && <span className="block text-xs text-gray-600">não participa</span>}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
