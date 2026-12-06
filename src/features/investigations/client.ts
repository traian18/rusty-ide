// The investigations feature's Tauri commands (src-tauri/src/investigations.rs).

import { invoke } from "@tauri-apps/api/core";
import type { CaseSummary, LoadedCase } from "./model";

export interface InvestigationsClient {
  list(root: string): Promise<CaseSummary[]>;
  load(root: string, id: string): Promise<LoadedCase>;
}

export const investigationsClient: InvestigationsClient = {
  list: (root) => invoke<CaseSummary[]>("investigations_list", { root }),
  load: (root, id) => invoke<LoadedCase>("investigations_load", { root, id }),
};
