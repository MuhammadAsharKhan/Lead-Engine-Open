import { QueryClient } from '@tanstack/react-query';

/** No retries in this internal tool: a failure is shown immediately. */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: 15_000,
      },
      mutations: {
        retry: false,
      },
    },
  });
}
