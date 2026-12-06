// The author flow on the Guides page: asked for by the user only (C34), the proposal is shown as
// a diff, and the guide file changes only on approval (C35), with its version bumped (C36).

import { useCallback, useEffect, useRef, useState } from "react";
import { useWorkspaceStore } from "../../../store";
import { harness, type RunHandle } from "../../../harness";
import { createRunHost } from "../../../harness/hostDefaults";
import { concreteDefaultModel, resolveExecutionProvider } from "../../providers";
import {
  approveProposal,
  chatExcerpt,
  guideAuthorPrompt,
  parseProposal,
  runsForProposal,
  type GuideEntry,
  type GuideProposal,
  type OutcomeRecord,
} from "../index";

export function useGuideProposal(guide: GuideEntry, original: string | undefined, records: OutcomeRecord[], onWritten: () => Promise<void>) {
  const [proposal, setProposal] = useState<GuideProposal | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useRef<RunHandle<"author_guide"> | null>(null);
  const runs = runsForProposal(records, guide.id);

  useEffect(() => () => run.current?.cancel(), []);
  useEffect(() => { setProposal(undefined); setError(""); }, [guide.id]);

  const propose = useCallback(async () => {
    if (!original || !guide.file) return;
    const state = useWorkspaceStore.getState();
    const model = concreteDefaultModel(state);
    const resolution = resolveExecutionProvider(state.customProviders, state.providerStatus, state.activeCustomProviderId, model);
    if (!resolution.ok) { setError(resolution.message); return; }
    const excerpts = runs.map((record) => ({ record, excerpt: record.chat_id ? chatExcerpt(state.agentChats[record.chat_id] ?? []) : "" }));
    setBusy(true);
    setError("");
    const handle = harness.run("author_guide", {
      model,
      customProvider: resolution.provider,
      workspaceRoot: state.rootPath,
      guideFile: original,
      prompt: guideAuthorPrompt(original, excerpts),
    }, createRunHost(), () => {});
    run.current = handle;
    const outcome = await handle.done;
    run.current = null;
    setBusy(false);
    if (outcome.status === "completed") {
      try { setProposal(parseProposal(outcome.result.answer, original)); } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    } else if (outcome.status === "failed") setError(outcome.error.message);
  }, [guide.file, original, runs]);

  const approve = useCallback(async () => {
    if (!proposal || !original || !guide.file) return;
    await approveProposal(guide.file, original, proposal);
    setProposal(undefined);
    await onWritten();
  }, [proposal, original, guide.file, onWritten]);

  return { runs, proposal, busy, error, propose, approve, reject: () => setProposal(undefined), cancel: () => run.current?.cancel() };
}
