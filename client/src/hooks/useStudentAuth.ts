import { trpc } from "@/lib/trpc";

export function useStudentAuth() {
  const { data: student, isLoading, isError, refetch } = trpc.studentAuth.me.useQuery(undefined, {
    retry: false,
    staleTime: 30_000,
  });

  return {
    student: student ?? null,
    isLoading,
    /** O servidor não respondeu: não dá para saber se a pessoa entrou ou não. */
    semResposta: isError && student === undefined,
    isAuthenticated: !!student,
    refetch,
  };
}
