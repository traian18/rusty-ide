//! The Tauri commands the Investigations page reads case files with: the
//! cases under `<root>/.rusty/investigations` (written by the Reverse
//! engineer skill's `investigation` tool) and one case's board. Read only:
//! cases change through the tool, in a run.

use std::path::{Path, PathBuf};

use rusty_investigation::store::Summary;
use rusty_investigation::{Investigation, Store};

fn store(root: &str) -> Store {
    Store::new(Path::new(root).join(".rusty/investigations"))
}

/// Every readable case, most recently updated first.
#[tauri::command]
pub async fn investigations_list(root: String) -> Result<Vec<Summary>, String> {
    tokio::task::spawn_blocking(move || store(&root).list())
        .await
        .map_err(|e| e.to_string())
}

/// One case, as its `case.json` holds it, and the folder it lives in.
#[derive(serde::Serialize)]
pub struct Case {
    pub folder: PathBuf,
    pub case: Investigation,
}

#[tauri::command]
pub async fn investigations_load(root: String, id: String) -> Result<Case, String> {
    tokio::task::spawn_blocking(move || {
        let store = store(&root);
        let case = store.load(&id).map_err(|e| format!("case {id}: {e}"))?;
        Ok(Case {
            folder: store.root().join(&id),
            case,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn lists_and_loads_the_cases_and_refuses_paths() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().display().to_string();
        assert!(investigations_list(root.clone()).await.unwrap().is_empty());

        let case: Investigation = serde_json::from_value(serde_json::json!({
            "id": "2026-12-04-login", "title": "Login", "question": "Why does login fail?",
            "target": {"kind": "source", "description": "server"}, "phase": "map", "status": "open",
            "created_at": "2026-12-04T10:00:00Z", "updated_at": "2026-12-04T10:00:00Z"
        }))
        .unwrap();
        store(&root).save(&case).unwrap();

        let listed = investigations_list(root.clone()).await.unwrap();
        assert_eq!((listed.len(), listed[0].phase.as_str()), (1, "map"));
        let loaded = investigations_load(root.clone(), "2026-12-04-login".into())
            .await
            .unwrap();
        assert_eq!(loaded.case.question, "Why does login fail?");
        assert!(investigations_load(root, "../etc".into()).await.is_err());
    }
}
