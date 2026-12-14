// ============================================================
// applyChanges/changedLines.ts -- which lines of a file an apply_changes call
// changed, and how to show them, so the model sees what its edits left
// without a read_file (edit_file shows the same for its one edit).
// Each edit is tracked on its own as it is applied (one edit's change is
// exactly one region), so edits far apart in one file show as separate
// blocks instead of one span from the first to the last. The view is
// capped across all files of the call.
// ============================================================

import { changedRegion, numbered, REGION_LIMITS } from "../../tokenOptimizations";

/** Changed lines in the file's new content: 0-based `start`, exclusive `end`. Empty (start === end) where lines were only removed. */
export interface LineRange {
  start: number;
  end: number;
}

/** Most lines shown across all files of one call. */
export const MAX_VIEW_LINES = 120;

const linesOf = (text: string) => text.split(/\r?\n/);

/**
 * The ranges after one more edit turned `before` into `after`: earlier
 * ranges below the edit move with it, ones it touches merge into it.
 */
export function trackEdit(ranges: readonly LineRange[], before: string, after: string): LineRange[] {
  const region = changedRegion(linesOf(before), linesOf(after));
  if (!region) return [...ranges];
  const shift = region.endAfter - region.endBefore;
  let merged: LineRange = { start: region.start, end: region.endAfter };
  const kept: LineRange[] = [];
  for (const range of ranges) {
    if (range.end < region.start) kept.push(range);
    else if (range.start > region.endBefore) kept.push({ start: range.start + shift, end: range.end + shift });
    else merged = { start: Math.min(merged.start, range.start), end: Math.max(merged.end, range.end > region.endBefore ? range.end + shift : region.endAfter) };
  }
  return [...kept, merged].sort((a, b) => a.start - b.start);
}

/** The blocks to show: each range with its context lines, blocks that touch joined. */
function blocks(ranges: readonly LineRange[], lineCount: number): LineRange[] {
  const out: LineRange[] = [];
  for (const range of ranges) {
    const from = Math.max(0, range.start - REGION_LIMITS.contextLines);
    const to = Math.min(lineCount, range.end + REGION_LIMITS.contextLines);
    const last = out[out.length - 1];
    if (last && from <= last.end) last.end = Math.max(last.end, to);
    else out.push({ start: from, end: to });
  }
  return out.filter((block) => block.end > block.start);
}

/** A file as the view needs it. */
export interface ChangedFile {
  path: string;
  content: string;
  /** The call created it. */
  created: boolean;
  ranges: readonly LineRange[];
}

/** What the call's edits left in each file, numbered, at most MAX_VIEW_LINES lines in all. */
export function describeChangedLines(files: readonly ChangedFile[]): string[] {
  const out: string[] = [];
  let budget = MAX_VIEW_LINES;
  for (const file of files) {
    const lines = linesOf(file.content);
    const size = `${lines.length} ${lines.length === 1 ? "line" : "lines"}`;
    if (file.created) {
      out.push(`${file.path}: created, ${size}.`);
      continue;
    }
    for (const block of blocks(file.ranges, lines.length)) {
      const label = `${file.path} lines ${block.start + 1}-${block.end} (the file has ${size})`;
      const count = Math.min(block.end - block.start, REGION_LIMITS.maxShownLines + 1);
      if (count > budget) {
        out.push(`${label}: not shown, read_file shows them.`);
        continue;
      }
      budget -= count;
      out.push(`${label} now read:`, numbered(lines, block.start, block.end));
    }
  }
  return out;
}
