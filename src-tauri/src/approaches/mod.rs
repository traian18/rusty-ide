//! Approach guides in the host (spec 0003): the Tauri commands the Guides
//! page, the workflow step editor and the helper `approach.find` use.
//!
//! | Module | Responsibility |
//! |---|---|
//! | `catalog` | Discovering the guides a run of this workspace would see |
//! | `commands` | The Tauri commands: list, rank and guide texts |
//! | `outcomes` | The outcome records in `.rusty/metrics/approaches.jsonl` |
mod catalog;
pub mod commands;
pub mod outcomes;
