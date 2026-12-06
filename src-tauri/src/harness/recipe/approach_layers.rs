//! The guide folders and languages of a session with approach guides on.
//! The IDE sends `skills` with the bundled guides and `approaches`; this
//! adds the labelled folders it knows best here: `~/.rusty/skills` (user),
//! `<workspace>/.rusty/skills` (workspace) and each nested repository's
//! `.rusty/skills` (repository), plus the languages the repositories use.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use rusty_protocol::skills::{SkillLayerSource, SkillLayerSpec, SkillsSpec};

const SKILLS: &str = ".rusty/skills";

/// Marker files and the language each one means, checked at a repository's top.
const MARKERS: &[(&str, &str)] = &[
    ("Cargo.toml", "rust"),
    ("tsconfig.json", "typescript"),
    ("package.json", "javascript"),
    ("pyproject.toml", "python"),
    ("requirements.txt", "python"),
    ("setup.py", "python"),
    ("go.mod", "go"),
    ("pom.xml", "java"),
    ("build.gradle", "java"),
    ("build.gradle.kts", "kotlin"),
    ("settings.gradle.kts", "kotlin"),
    ("Gemfile", "ruby"),
    ("Package.swift", "swift"),
    ("composer.json", "php"),
    ("main.tf", "terraform"),
];

/// Completes `spec` when the IDE left its layers and languages to the host.
/// `repositories` are the workspace's repository folders (the workspace
/// itself included when it is one).
pub(super) fn complete(
    spec: &mut SkillsSpec,
    workspace: &Path,
    home: Option<&Path>,
    repositories: &[PathBuf],
) {
    if spec.layers.is_empty() {
        if let Some(home) = home {
            spec.layers
                .push(layer(home.join(SKILLS), SkillLayerSource::User));
        }
        spec.layers
            .push(layer(workspace.join(SKILLS), SkillLayerSource::Workspace));
        for repository in repositories {
            if repository.as_path() != workspace {
                spec.layers
                    .push(layer(repository.join(SKILLS), SkillLayerSource::Repository));
            }
        }
    }
    if spec.languages.is_empty() {
        spec.languages =
            languages(std::iter::once(workspace).chain(repositories.iter().map(PathBuf::as_path)));
    }
}

fn layer(path: PathBuf, source: SkillLayerSource) -> SkillLayerSpec {
    SkillLayerSpec { path, source }
}

fn languages<'a>(folders: impl Iterator<Item = &'a Path>) -> Vec<String> {
    let mut found = BTreeSet::new();
    for folder in folders {
        for (marker, language) in MARKERS {
            if folder.join(marker).is_file() {
                found.insert((*language).to_owned());
            }
        }
    }
    found.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layers_follow_user_workspace_then_repositories() {
        let dir = tempfile::tempdir().unwrap();
        let workspace = dir.path().to_path_buf();
        let core = workspace.join("core");
        let ide = workspace.join("ide");
        std::fs::create_dir_all(&core).unwrap();
        std::fs::create_dir_all(&ide).unwrap();
        std::fs::write(core.join("Cargo.toml"), "").unwrap();
        std::fs::write(ide.join("tsconfig.json"), "").unwrap();
        std::fs::write(ide.join("package.json"), "").unwrap();
        let mut spec = SkillsSpec {
            include_bundled: true,
            ..SkillsSpec::default()
        };
        let home = PathBuf::from("/home/me");
        complete(
            &mut spec,
            &workspace,
            Some(&home),
            &[workspace.clone(), core.clone(), ide.clone()],
        );
        let layers: Vec<_> = spec
            .layers
            .iter()
            .map(|layer| (layer.path.clone(), layer.source))
            .collect();
        assert_eq!(
            layers,
            vec![
                (home.join(SKILLS), SkillLayerSource::User),
                (workspace.join(SKILLS), SkillLayerSource::Workspace),
                (core.join(SKILLS), SkillLayerSource::Repository),
                (ide.join(SKILLS), SkillLayerSource::Repository),
            ]
        );
        assert_eq!(spec.languages, vec!["javascript", "rust", "typescript"]);
    }

    #[test]
    fn layers_and_languages_the_ide_sent_are_kept() {
        let mut spec = SkillsSpec {
            layers: vec![layer(PathBuf::from("/x"), SkillLayerSource::User)],
            languages: vec!["go".into()],
            ..SkillsSpec::default()
        };
        complete(&mut spec, Path::new("/w"), None, &[]);
        assert_eq!(spec.layers.len(), 1);
        assert_eq!(spec.languages, vec!["go"]);
    }
}
