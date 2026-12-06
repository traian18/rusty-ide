//! Approach guide outcomes, one JSON line per delivery and run, in
//! `<workspace>/.rusty/metrics/approaches.jsonl` (spec 0003, C31). Appends
//! go through a lock so two runs ending together never interleave a line.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::Value;

const OUTCOMES_FILE: &str = ".rusty/metrics/approaches.jsonl";
static APPEND: Mutex<()> = Mutex::new(());

fn outcomes_path(root: &Path) -> PathBuf {
    root.join(OUTCOMES_FILE)
}

/// Appends one record. Only JSON objects are kept.
pub fn append(root: &Path, record: &Value) -> Result<(), String> {
    if !record.is_object() {
        return Err("an outcome record is a JSON object".into());
    }
    let path = outcomes_path(root);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let line = serde_json::to_string(record).map_err(|error| error.to_string())?;
    let _guard = APPEND
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|error| error.to_string())?;
    writeln!(file, "{line}").map_err(|error| error.to_string())
}

/// Every record, oldest first; lines that are not JSON objects are skipped.
pub fn read_all(root: &Path) -> Vec<Value> {
    let Ok(text) = std::fs::read_to_string(outcomes_path(root)) else {
        return Vec::new();
    };
    text.lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .filter(Value::is_object)
        .collect()
}

#[tauri::command]
pub async fn approaches_record_outcome(root: String, record: Value) -> Result<(), String> {
    tokio::task::spawn_blocking(move || append(Path::new(&root), &record))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn approaches_outcomes(root: String) -> Result<Vec<Value>, String> {
    tokio::task::spawn_blocking(move || read_all(Path::new(&root)))
        .await
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn appends_and_reads_back_skipping_broken_lines() {
        let root = std::env::temp_dir().join(format!("rusty-outcomes-{}", std::process::id()));
        append(&root, &json!({"id": "a", "outcome": "passed"})).unwrap();
        let path = outcomes_path(&root);
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(&path)
            .unwrap();
        writeln!(file, "not json").unwrap();
        append(&root, &json!({"id": "a", "outcome": "failed"})).unwrap();
        assert!(append(&root, &json!(["not", "an", "object"])).is_err());

        let records = read_all(&root);
        let _ = std::fs::remove_dir_all(&root);
        assert_eq!(records.len(), 2);
        assert_eq!(records[1]["outcome"], "failed");
    }
}
