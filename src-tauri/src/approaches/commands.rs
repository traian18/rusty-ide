//! The Tauri commands over the workspace's approach guides.

use std::path::PathBuf;

use rusty_protocol::approaches::ApproachSettings;
use rusty_skills::{approach_index, rank};
use serde::Serialize;
use tauri::State;

use super::catalog::{self, GuideList};
use crate::repository::RepositoryState;

/// The most matches `approaches_rank` returns.
const MAX_RANKED: usize = 3;

/// One ranked guide: what `approach.find` returns without a helper model.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct RankedGuide {
    pub id: String,
    pub title: String,
    pub use_when: String,
}

/// The workspace's guides, for the Guides page and the workflow step editor
/// (every language), or as a run here would see them (`in_scope: true`).
#[tauri::command]
pub async fn approaches_list(
    root: String,
    in_scope: Option<bool>,
    repositories: State<'_, RepositoryState>,
) -> Result<GuideList, String> {
    let all_languages = !in_scope.unwrap_or(false);
    let (found, problems) =
        catalog::discover(&PathBuf::from(root), Some(&repositories), all_languages).await;
    Ok(GuideList {
        guides: catalog::entries(&found),
        problems,
    })
}

/// The guides that share words with `situation`, best first: the built-in
/// `approach.find` ranking over the guides a run here would see.
#[tauri::command]
pub async fn approaches_rank(
    root: String,
    situation: String,
    limit: Option<usize>,
    repositories: State<'_, RepositoryState>,
) -> Result<Vec<RankedGuide>, String> {
    let (found, _) = catalog::discover(&PathBuf::from(root), Some(&repositories), false).await;
    let index = approach_index(&found, ApproachSettings::default());
    Ok(rank(
        &index.guides,
        &situation,
        limit.unwrap_or(MAX_RANKED).min(10),
    )
    .into_iter()
    .map(|guide| RankedGuide {
        id: guide.id.clone(),
        title: guide.title.clone(),
        use_when: guide.use_when.clone(),
    })
    .collect())
}

/// One guide's text, for a helper's condensed excerpt: the body and version.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct GuideText {
    pub id: String,
    pub version: u32,
    pub body: String,
}

/// The bodies of the named guides a run here would see (unknown ids are skipped).
#[tauri::command]
pub async fn approaches_texts(
    root: String,
    ids: Vec<String>,
    repositories: State<'_, RepositoryState>,
) -> Result<Vec<GuideText>, String> {
    let (found, _) = catalog::discover(&PathBuf::from(root), Some(&repositories), false).await;
    let index = approach_index(&found, ApproachSettings::default());
    Ok(ids
        .iter()
        .filter_map(|id| index.get(id))
        .map(|guide| GuideText {
            id: guide.id.clone(),
            version: guide.version,
            body: guide.body.clone(),
        })
        .collect())
}
