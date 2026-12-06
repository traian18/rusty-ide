// The approaches feature's Tauri commands (src-tauri/src/approaches).

import { invoke } from "@tauri-apps/api/core";
import type { GuideList, OutcomeRecord } from "./model";

export interface ApproachesClient {
  list(root: string): Promise<GuideList>;
  outcomes(root: string): Promise<OutcomeRecord[]>;
  recordOutcome(root: string, record: OutcomeRecord): Promise<void>;
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
}

export const approachesClient: ApproachesClient = {
  list: (root) => invoke<GuideList>("approaches_list", { root }),
  outcomes: (root) => invoke<OutcomeRecord[]>("approaches_outcomes", { root }),
  recordOutcome: (root, record) => invoke<void>("approaches_record_outcome", { root, record }),
  readFile: (path) => invoke<string>("read_file_disk", { path }),
  writeFile: (path, content) => invoke<void>("write_file_disk", { path, content }),
};
