import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { botsQueryOptions } from "@/client/entities/runner";
import { toastError } from "@/client/shared/model/toastStore";

/**
 * The saved sias. Until they load no sia is drawn, so a sia is never placed by a guess; a failed fetch says so in a
 * toast rather than leaving the canvas without sias in silence.
 */
export function useSiaBots() {
  const query = useQuery(botsQueryOptions());
  useEffect(() => {
    if (query.error) toastError("bots", query.error);
  }, [query.error]);
  return query.data;
}
