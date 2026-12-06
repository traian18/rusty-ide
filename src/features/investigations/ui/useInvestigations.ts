// The Investigations page's data: the workspace's cases and the selected case's board.

import { useCallback, useEffect, useState } from "react";
import type { CaseSummary, InvestigationsClient, LoadedCase } from "../index";

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function useInvestigations(client: InvestigationsClient, root: string) {
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [selected, setSelected] = useState<LoadedCase | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const list = await client.list(root);
      setCases(list);
      setError("");
      // The most recent case shows first, until one is chosen.
      setSelectedId((current) => (current && list.some((item) => item.id === current) ? current : list[0]?.id));
    } catch (failure) {
      setError(`Could not list the investigations: ${message(failure)}`);
    } finally {
      setLoading(false);
    }
  }, [client, root]);

  useEffect(() => { void reload(); }, [reload]);

  // Reading the selected case again when the list is reloaded keeps the board current.
  useEffect(() => {
    if (!selectedId) {
      setSelected(undefined);
      return;
    }
    let live = true;
    client.load(root, selectedId).then(
      (loaded) => { if (live) setSelected(loaded); },
      (failure) => { if (live) setError(message(failure)); },
    );
    return () => { live = false; };
  }, [client, root, selectedId, cases]);

  return { cases, selected, selectedId, select: setSelectedId, loading, error, reload };
}

export type InvestigationsModel = ReturnType<typeof useInvestigations>;
