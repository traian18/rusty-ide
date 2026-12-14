import { describe, expect, it } from "vitest";

import { describeChangedLines, MAX_VIEW_LINES, trackEdit } from "./changedLines";

const text = (count: number) => Array.from({ length: count }, (_, i) => `line ${i + 1}`).join("\n");
const replace = (source: string, from: string, to: string) => source.replace(from, to);

describe("changed lines", () => {
  it("moves an earlier change with a later edit above it, and merges edits that touch", () => {
    const start = text(30);
    const first = replace(start, "line 20", "twenty");
    let ranges = trackEdit([], start, first);
    expect(ranges).toEqual([{ start: 19, end: 20 }]);
    const second = replace(first, "line 2\n", "two\ntwo b\n");
    ranges = trackEdit(ranges, first, second);
    expect(ranges).toEqual([{ start: 1, end: 3 }, { start: 20, end: 21 }]);
    const third = replace(second, "line 21", "twenty-one");
    expect(trackEdit(ranges, second, third)).toEqual([{ start: 1, end: 3 }, { start: 20, end: 22 }]);
  });

  it("keeps a removal as an empty range shown with the lines around it", () => {
    const start = text(10);
    const ranges = trackEdit([], start, replace(start, "line 5\n", ""));
    expect(ranges).toEqual([{ start: 4, end: 4 }]);
    expect(describeChangedLines([{ path: "a.ts", content: replace(start, "line 5\n", ""), created: false, ranges }])[0]).toBe("a.ts lines 2-7 (the file has 9 lines) now read:");
  });

  it("stops showing lines past the budget and points at read_file instead", () => {
    const content = text(400);
    const ranges = Array.from({ length: 10 }, (_, i) => ({ start: i * 40, end: i * 40 + 20 }));
    const view = describeChangedLines([{ path: "big.ts", content, created: false, ranges }]);
    const shown = view.filter((line) => line.endsWith("now read:")).length;
    expect(shown * 26).toBeLessThanOrEqual(MAX_VIEW_LINES);
    expect(view[view.length - 1]).toMatch(/^big\.ts lines \d+-\d+ \(the file has 400 lines\): not shown, read_file shows them\.$/);
  });
});
