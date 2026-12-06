// The Guides page's data: the workspace's guides, their outcome records, the selected guide's
// file and the editor's draft.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useWorkspaceStore } from "../../../store";
import {
  approachesClient,
  badgeCount,
  editedOutsideApp,
  guideRuns,
  loadOutcomes,
  onGuidesChanged,
  readGuide,
  saveGuide,
  versionStats,
  type GuideEntry,
  type OutcomeRecord,
} from "../index";

export interface GuideView {
  guide: GuideEntry;
  badge: number;
  deliveries: number;
}

export function useGuides() {
  const root = useWorkspaceStore((state) => state.rootPath);
  const [guides, setGuides] = useState<GuideEntry[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [records, setRecords] = useState<OutcomeRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [file, setFile] = useState<{ original: string; draft: string } | undefined>();
  const [status, setStatus] = useState<string>("");
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!root) return;
    setLoading(true);
    try {
      const [list, outcomes] = await Promise.all([approachesClient.list(root), loadOutcomes(root)]);
      setGuides(list.guides);
      setProblems(list.problems);
      setRecords(outcomes);
    } catch (error) {
      setStatus(`Could not list the guides: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoading(false);
    }
  }, [root]);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => onGuidesChanged((selectId) => {
    void reload().then(() => { if (selectId) setSelectedId(selectId); });
  }), [reload]);

  const views: GuideView[] = useMemo(() => guides.map((guide) => ({
    guide,
    badge: badgeCount(records, guide),
    deliveries: records.filter((record) => record.id === guide.id).length,
  })), [guides, records]);

  const selected = guides.find((guide) => guide.id === selectedId);

  useEffect(() => {
    setFile(undefined);
    if (!selected?.file) return;
    let current = true;
    readGuide(selected.file)
      .then((text) => { if (current) setFile({ original: text, draft: text }); })
      .catch((error: unknown) => { if (current) setStatus(`Could not read ${selected.file}: ${String(error)}`); });
    return () => { current = false; };
  }, [selected?.file]);

  /** After the author flow wrote the file: read it again and refresh the list. */
  const afterWrite = useCallback(async () => {
    if (selected?.file) {
      const text = await readGuide(selected.file);
      setFile({ original: text, draft: text });
      setStatus(`Wrote the approved proposal to ${selected.id}.`);
    }
    await reload();
  }, [selected, reload]);

  const save = useCallback(async (edited?: string) => {
    if (!selected?.file || !file) return;
    const written = await saveGuide(selected.file, file.original, edited ?? file.draft);
    setFile({ original: written, draft: written });
    setStatus(`Saved ${selected.id}.`);
    await reload();
  }, [selected, file, reload]);

  return {
    root,
    loading,
    status,
    setStatus,
    problems,
    views,
    selected,
    select: setSelectedId,
    stats: selected ? versionStats(records, selected.id) : [],
    runs: selected ? guideRuns(records, selected.id) : [],
    outsideEdit: selected ? editedOutsideApp(records, selected) : false,
    file,
    setDraft: (draft: string) => setFile((current) => (current ? { ...current, draft } : current)),
    save,
    reload,
    records,
    afterWrite,
  };
}

export type GuidesModel = ReturnType<typeof useGuides>;
