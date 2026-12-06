//! The guides a run in this workspace would see: the bundled guides, the
//! user's, the workspace's and each repository's, discovered the same way
//! the session recipe does it (`harness::recipe::complete_guide_layers`).

use std::path::Path;

use rusty_protocol::approaches::{ApproachGuide, ApproachSettings, ApproachSource};
use rusty_protocol::skills::SkillsSpec;
use rusty_skills::{approach_index, SkillCatalog, SkillsConfig};
use serde::Serialize;

use crate::repository::RepositoryState;

/// One guide as the IDE lists it: everything but the body, plus its file.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct GuideEntry {
    pub id: String,
    pub version: u32,
    pub title: String,
    pub use_when: String,
    pub source: ApproachSource,
    pub languages: Vec<String>,
    pub paths: Vec<String>,
    pub triggers: Vec<String>,
    pub priority: i32,
    pub tokens: u32,
    pub hash: String,
    /// The guide's `SKILL.md`; absent for a bundled guide.
    pub file: Option<String>,
}

/// Every guide, with the files that could not be read.
#[derive(Debug, Clone, Serialize, Default)]
pub struct GuideList {
    pub guides: Vec<GuideEntry>,
    pub problems: Vec<String>,
}

/// The skills request a run with guides on makes, completed for this workspace.
/// `all_languages` drops the language filter so the list shows every guide.
fn guide_config(
    workspace: &Path,
    repositories: Option<&RepositoryState>,
    all_languages: bool,
) -> SkillsConfig {
    let mut spec = SkillsSpec {
        include_bundled: true,
        include_workspace_dir: true,
        ..SkillsSpec::default()
    };
    crate::harness::recipe::complete_guide_layers(&mut spec, workspace, repositories);
    if all_languages {
        spec.languages.clear();
    }
    SkillsConfig::from_spec(spec, workspace)
}

/// Discovers the guides. `all_languages`: list guides for every language,
/// not only those of the workspace's repositories.
pub async fn discover(
    workspace: &Path,
    repositories: Option<&RepositoryState>,
    all_languages: bool,
) -> (SkillCatalog, Vec<String>) {
    let config = guide_config(workspace, repositories, all_languages);
    let (catalog, errors) = SkillCatalog::discover(&config).await;
    (catalog, errors.iter().map(ToString::to_string).collect())
}

/// The listed guides of a catalog, highest priority first.
pub fn entries(catalog: &SkillCatalog) -> Vec<GuideEntry> {
    approach_index(catalog, ApproachSettings::default())
        .guides
        .into_iter()
        .map(|guide| {
            let file = catalog
                .get(&guide.id)
                .filter(|_| guide.source != ApproachSource::Bundled)
                .map(|skill| {
                    skill
                        .dir
                        .join(rusty_skills::SKILL_FILE)
                        .display()
                        .to_string()
                });
            entry(guide, file)
        })
        .collect()
}

fn entry(guide: ApproachGuide, file: Option<String>) -> GuideEntry {
    GuideEntry {
        id: guide.id,
        version: guide.version,
        title: guide.title,
        use_when: guide.use_when,
        source: guide.source,
        languages: guide.languages,
        paths: guide.paths,
        triggers: guide.triggers.iter().map(ToString::to_string).collect(),
        priority: guide.priority,
        tokens: guide.tokens,
        hash: guide.hash,
        file,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn guide(dir: &Path, id: &str, body: &str) {
        let folder = dir.join(".harness/skills").join(id);
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(
            folder.join("SKILL.md"),
            format!(
                "---\nname: {id}\ndescription: When a flaky test keeps failing.\nkind: approach\nversion: 3\ntitle: Flaky tests\n---\n{body}\n"
            ),
        )
        .unwrap();
    }

    #[tokio::test]
    async fn lists_bundled_and_workspace_guides_with_their_files() {
        let dir = std::env::temp_dir().join(format!("rusty-guides-{}", std::process::id()));
        guide(&dir, "flaky-tests", "Run it ten times first.");
        let (catalog, problems) = discover(&dir, None, true).await;
        let listed = entries(&catalog);
        let _ = std::fs::remove_dir_all(&dir);

        assert!(problems.is_empty(), "{problems:?}");
        let flaky = listed
            .iter()
            .find(|g| g.id == "flaky-tests")
            .expect("workspace guide");
        assert_eq!(flaky.version, 3);
        assert_eq!(flaky.source, ApproachSource::Workspace);
        assert!(flaky
            .file
            .as_deref()
            .unwrap()
            .ends_with("flaky-tests/SKILL.md"));
        let bundled = listed
            .iter()
            .find(|g| g.source == ApproachSource::Bundled)
            .expect("bundled guides are listed");
        assert!(bundled.file.is_none());
    }
}
