import { QueryClient } from "@tanstack/react-query";

/** One query cache for the whole tab, so data survives moving between pages that mount their own providers. */
export const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 8_000, refetchOnWindowFocus: false, retry: 1 } } });
