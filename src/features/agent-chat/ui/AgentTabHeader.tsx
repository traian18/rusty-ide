import React from "react";
import { Bot, PanelLeft, CheckCircle2, ChevronDown, ChevronUp, Search, Wand2, X } from "lucide-react";
import { BUILT_IN_SKILL_IDS, DEFAULT_SKILL_ID } from "../../skills";
import { CustomSelect } from "../../../lib/ui/CustomSelect";
import { TokenBadge, type TokenUsageLike } from "../../../lib/ui/TokenBadge/TokenBadge";
import type { useAgentModel, useSkillChoice } from "./useAgentModel";
import type { ChatSearch } from "./useChatSearch";
import type { ContextEstimate } from "../../../harness/contract";
import { ContextMeter } from "./ContextMeter";

interface AgentTabHeaderProps {
  historyHidden: boolean;
  onShowHistory: () => void;
  model: ReturnType<typeof useAgentModel>;
  skill: ReturnType<typeof useSkillChoice>;
  /** A followed workflow decides each step's tools, so the skill picker is inert. */
  skillLocked: boolean;
  modifiedFileCount: number;
  search: ChatSearch;
  runUsage: TokenUsageLike | null;
  /** The chat's current estimate of its latest request's remaining input budget. */
  contextEstimate: ContextEstimate | null;
  isStreaming: boolean;
  isAgentBusy: boolean;
  hasActiveSubagents: boolean;
}

/** The header's pickers: one compact size, so they sit on the header's line with the counters. */
const pickerButton =
  "flex w-full items-center gap-1.5 text-left rounded-md border border-[var(--color-border-default)] bg-[var(--color-surface-input)] px-2 py-1 text-[length:var(--font-size-ui-sm)] text-[var(--color-fg-default)] hover:border-[var(--color-border-focus)] focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-[var(--color-border-default)]";
const pickerIcon = "flex-shrink-0 text-[var(--text-muted)]";
const headerButton =
  "inline-flex items-center justify-center w-6 h-6 rounded-md border-none bg-transparent text-[var(--text-muted)] hover:text-[var(--text-light)] hover:bg-[var(--accent-bg)] disabled:opacity-40 disabled:hover:bg-transparent transition-colors cursor-pointer";

/** Workflow steps get their tools from their own profiles, so a followed
 * workflow keeps the skill on Build (the full tool set) and the picker inert. */
function SkillPicker({ skill, locked }: { skill: AgentTabHeaderProps["skill"]; locked: boolean }) {
  return (
    <div
      className="flex items-center gap-2 min-w-0"
      title={locked ? "While a workflow is followed, each step's profile decides its tools, so the skill stays on Build." : undefined}
    >
      <CustomSelect
        value={locked ? BUILT_IN_SKILL_IDS.BUILD : skill.selectedSkillId || DEFAULT_SKILL_ID}
        onChange={skill.selectSkill}
        groups={skill.groups}
        placeholder="Select skill"
        className="w-44 min-w-0"
        buttonClassName={pickerButton}
        icon={<Wand2 size={12} className={pickerIcon} aria-hidden="true" />}
        disabled={locked}
      />
      {locked ? (
        <span className="text-[length:var(--font-size-ui-xs)] text-[var(--text-muted)] whitespace-nowrap">Tools set per step</span>
      ) : null}
    </div>
  );
}

function ModifiedFileCount({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span
      className="flex items-center gap-1 px-2 py-0.5 bg-[var(--color-status-success-bg)] border border-[var(--color-status-success-border)] rounded-md text-[length:var(--font-size-ui-xs)] font-mono tabular-nums text-[var(--color-status-success)]"
      title={`${count} file${count !== 1 ? "s" : ""} changed in this chat`}
    >
      <CheckCircle2 size={11} aria-hidden="true" />
      <span>{count} changed</span>
    </span>
  );
}

function ChatSearchControls({ search }: { search: ChatSearch }) {
  if (!search.searchOpen) {
    return (
      <button type="button" id="agent-chat-search-open" aria-label="Search chat" title="Search chat" onClick={search.openSearch} className={headerButton}>
        <Search size={13} />
      </button>
    );
  }
  const noMatches = !search.chatSearch.trim() || search.searchMatches.length === 0;
  const count = search.searchMatches.length;
  return (
    <>
      <label htmlFor="agent-chat-search" className="sr-only">Search chat messages</label>
      <input
        id="agent-chat-search"
        autoFocus
        value={search.chatSearch}
        onChange={(event) => search.setChatSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") search.closeSearch();
        }}
        placeholder="Search chat"
        className="w-40 rounded-md border border-[var(--color-border-default)] bg-[var(--color-surface-input)] px-2 py-1 text-[length:var(--font-size-ui-sm)] font-sans text-[var(--color-fg-default)] focus:border-[var(--color-border-focus)] focus:outline-none"
      />
      <span id="agent-chat-search-status" aria-live="polite" className="min-w-[4.5rem] text-right tabular-nums">
        {count} {count === 1 ? "match" : "matches"}
      </span>
      <span className="flex items-center">
        <button type="button" id="agent-chat-search-previous" aria-label="Previous chat match" title="Previous match" disabled={noMatches} onClick={() => search.stepMatch(-1)} className={headerButton}>
          <ChevronUp size={13} />
        </button>
        <button type="button" id="agent-chat-search-next" aria-label="Next chat match" title="Next match" disabled={noMatches} onClick={() => search.stepMatch(1)} className={headerButton}>
          <ChevronDown size={13} />
        </button>
        <button type="button" id="agent-chat-search-close" aria-label="Close chat search" title="Close search" onClick={search.closeSearch} className={headerButton}>
          <X size={13} />
        </button>
      </span>
    </>
  );
}

/** Beside the token counter: the estimate in words, so it reads without color or a hover. */
function runStatus({ isStreaming, hasActiveSubagents }: Pick<AgentTabHeaderProps, "isStreaming" | "hasActiveSubagents">): string {
  if (isStreaming) return "Thinking";
  return hasActiveSubagents ? "Subagents working" : "Ready";
}

/** The tab's header: the model and skill pickers, the changed-file count, chat search and run status. */
export const AgentTabHeader: React.FC<AgentTabHeaderProps> = (props) => {
  const { model, search, runUsage, isStreaming, isAgentBusy } = props;
  return (
    <div className="flex h-11 items-center justify-between gap-3 px-3 border-b border-[var(--border-color)] bg-[var(--bg-sidebar)]/50 flex-shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        {props.historyHidden && (
          <button type="button" onClick={props.onShowHistory} className={headerButton} aria-label="Show chat history" title="Show chat history">
            <PanelLeft size={14} />
          </button>
        )}
        <CustomSelect
          value={model.selectedModel}
          onChange={model.selectModel}
          options={model.options}
          placeholder={model.placeholder}
          className="w-56 min-w-0"
          buttonClassName={pickerButton}
          icon={<Bot size={12} className={pickerIcon} aria-hidden="true" />}
        />
        <SkillPicker skill={props.skill} locked={props.skillLocked} />
        <ModifiedFileCount count={props.modifiedFileCount} />
      </div>
      <div className="flex items-center gap-2 flex-shrink-0 text-[var(--text-muted)] font-mono text-[length:var(--font-size-ui-xs)]">
        <ChatSearchControls search={search} />
        {runUsage && <TokenBadge usage={runUsage} live={isStreaming} />}
        <ContextMeter estimate={props.contextEstimate} />
        <span className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`w-1.5 h-1.5 rounded-full ${isAgentBusy ? "bg-[var(--accent-color)] animate-pulse" : "bg-[var(--color-status-success)] opacity-70"}`}
          />
          <span>{runStatus(props)}</span>
        </span>
      </div>
    </div>
  );
};
