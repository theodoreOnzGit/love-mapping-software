use alloc::string::String;
use alloc::vec::Vec;
use serde::{Deserialize, Serialize};

/// Platform-agnostic address of a picture asset (pure data inside `kg-core`).
/// Resolvers that convert a `PictureAddress` into raw bytes live outside the hexagon
/// (e.g., `kg-client`, Tauri, Web JS/IndexedDB, or Android Kotlin).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PictureAddress {
    /// Local filesystem path (Desktop / Tauri).
    LocalFile { path: String },
    /// Browser IndexedDB key (Web private tier).
    IndexedDb { key: String },
    /// Public URL (GitHub Pages / static wedding site).
    RemoteUrl { url: String },
    /// Android ContentResolver URI (Kotlin wrapper).
    ContentUri { uri: String },
}

impl PictureAddress {
    pub fn as_str(&self) -> &str {
        match self {
            Self::LocalFile { path } => path.as_str(),
            Self::IndexedDb { key } => key.as_str(),
            Self::RemoteUrl { url } => url.as_str(),
            Self::ContentUri { uri } => uri.as_str(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct PictureMetadata {
    /// Where the picture asset lives.
    pub(crate) address: PictureAddress,
    /// Optional caption or description.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) caption: Option<String>,
    /// Optional capture timestamp metadata (e.g. EXIF date/time).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) taken_at: Option<String>,
    /// Optional location metadata (e.g. place name or coordinates).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) location: Option<String>,
}

/// Full in-memory picture (metadata + raw bytes), kept separate from `Node`
/// so image blobs do not bloat the graph's memory budget.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Picture {
    pub(crate) metadata: PictureMetadata,
    pub(crate) blob: Vec<u8>,
}

/// Unified glossary category for a node (ADR-14 / Love Map).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NodeCategory {
    #[default]
    Unsorted,
    Profile,
    Place,
    Food,
    Movie,
    Game,
    Hobby,
    Time,
    CommonWord,
    Connector,
    Compound,
}

impl NodeCategory {
    pub const fn is_unsorted(&self) -> bool {
        matches!(self, Self::Unsorted)
    }
}

/// How constituent nodes are joined into a compound node (e.g. "Alice's home", "I with Alice", or a solidified event).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CompoundKind {
    /// Possessive / ownership join (`belongs_to`), e.g. `home` belongs to `Alice` -> `"Alice's home"`.
    #[default]
    Possessive,
    /// Group / accompaniment join (`with` / `and`), e.g. `I` + `Alice` -> `"I with Alice"`.
    Group,
    /// Solidified action/event phrase, e.g. `"I with Alice went movies"`.
    Event,
}

/// Structural provenance of a compound node formed by joining constituent nodes & edges.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Compound {
    /// Constituent node IDs in order (e.g. `["alice", "home"]` or `["alice", "sister", "dog"]`).
    #[serde(default)]
    pub parts: Vec<String>,
    /// Internal edges joining the constituent nodes (e.g. `belongs_to`).
    #[serde(default)]
    pub edges: Vec<Edge>,
    #[serde(default)]
    pub kind: CompoundKind,
}

impl Compound {
    /// Formats a possessive compound label for both forward (`A belongs to B` -> `"B's A"`)
    /// and reverse/ownership (`A owns B` -> `"A's B"`) directions.
    pub fn format_possessive(from_label: &str, to_label: &str, note: Option<&str>) -> String {
        let is_owner_first = note
            .map(str::trim)
            .is_some_and(|n| {
                n.eq_ignore_ascii_case("owns")
                    || n.eq_ignore_ascii_case("own")
                    || n.eq_ignore_ascii_case("possesses")
                    || n.eq_ignore_ascii_case("possess")
                    || n.eq_ignore_ascii_case("has")
                    || n == "'s"
                    || n == "’s"
            });
        let (owner, thing) = if is_owner_first {
            (from_label.trim(), to_label.trim())
        } else {
            (to_label.trim(), from_label.trim())
        };
        alloc::format!("{owner}'s {thing}")
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Node {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub summary: String,
    #[serde(default, skip_serializing_if = "NodeCategory::is_unsorted")]
    pub category: NodeCategory,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compound: Option<Compound>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    picture: Option<PictureMetadata>,
}

impl Node {
    pub fn new(id: String, title: String, aliases: Vec<String>, summary: String) -> Self {
        Self {
            id,
            title,
            aliases,
            summary,
            category: NodeCategory::Unsorted,
            compound: None,
            picture: None,
        }
    }

    pub fn new_compound(
        id: String,
        title: String,
        parts: Vec<String>,
        edges: Vec<Edge>,
        kind: CompoundKind,
    ) -> Self {
        Self {
            id,
            title,
            aliases: Vec::new(),
            summary: String::new(),
            category: NodeCategory::Compound,
            compound: Some(Compound { parts, edges, kind }),
            picture: None,
        }
    }

    pub fn is_compound(&self) -> bool {
        self.compound.is_some() || matches!(self.category, NodeCategory::Compound)
    }

    pub fn has_picture(&self) -> bool {
        self.picture.is_some()
    }

    pub fn set_picture(&mut self, path: String) {
        self.set_picture_address(PictureAddress::LocalFile { path });
    }

    pub fn set_picture_address(&mut self, address: PictureAddress) {
        self.picture = Some(PictureMetadata {
            address,
            caption: None,
            taken_at: None,
            location: None,
        });
    }

    pub fn clear_picture(&mut self) {
        self.picture = None;
    }

    pub fn picture_address(&self) -> Option<&PictureAddress> {
        self.picture.as_ref().map(|p| &p.address)
    }

    pub fn picture_path(&self) -> Option<&str> {
        self.picture.as_ref().map(|p| p.address.as_str())
    }

    pub fn picture_caption(&self) -> Option<&str> {
        self.picture.as_ref().and_then(|p| p.caption.as_deref())
    }

    pub fn set_picture_caption(&mut self, caption: Option<String>) {
        if let Some(pic) = self.picture.as_mut() {
            pic.caption = caption;
        }
    }

    pub fn picture_taken_at(&self) -> Option<&str> {
        self.picture.as_ref().and_then(|p| p.taken_at.as_deref())
    }

    pub fn set_picture_taken_at(&mut self, taken_at: Option<String>) {
        if let Some(pic) = self.picture.as_mut() {
            pic.taken_at = taken_at;
        }
    }

    pub fn picture_location(&self) -> Option<&str> {
        self.picture.as_ref().and_then(|p| p.location.as_deref())
    }

    pub fn set_picture_location(&mut self, location: Option<String>) {
        if let Some(pic) = self.picture.as_mut() {
            pic.location = location;
        }
    }
}

impl Default for Node {
    fn default() -> Self {
        Self {
            id: String::new(),
            title: String::new(),
            aliases: Vec::new(),
            summary: String::new(),
            category: NodeCategory::Unsorted,
            compound: None,
            picture: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EdgeKind {
    // Stage (static structure)
    KindOf,
    PartOf,
    Contains,
    Uses,
    PlaysRole,
    HasProperty,
    AliasOf,
    RelatesTo,
    BelongsTo,

    // Tension (risks, causes, negative constraints)
    CausedBy,
    HasRisk,
    Contradicts,
    DisjointWith,
    ForbidsProperty,

    // Release (evidence & solution space)
    SupportedBy,
    CounteredBy,
    PreventedBy,
    SolvedBy,
}

impl EdgeKind {
    pub const fn is_asymmetric(self) -> bool {
        matches!(
            self,
            Self::KindOf | Self::PartOf | Self::Contains | Self::CausedBy | Self::PreventedBy
        )
    }

    pub const fn is_acyclic(self) -> bool {
        matches!(self, Self::KindOf | Self::PartOf)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Citation {
    pub source_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quote: Option<String>,
}

/// Epistemic / intent modifier for an edge (e.g. "would like to watch" -> Want).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Modality {
    #[default]
    Fact,
    Want,
    Negated,
    Past,
    Maybe,
}

impl Modality {
    pub const fn is_fact(&self) -> bool {
        matches!(self, Self::Fact)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Edge {
    pub from: String,
    pub to: String,
    pub kind: EdgeKind,
    #[serde(default, skip_serializing_if = "Modality::is_fact")]
    pub modality: Modality,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub citation: Option<Citation>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pack {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope: Option<String>,
    #[serde(default)]
    pub nodes: Vec<Node>,
    #[serde(default)]
    pub edges: Vec<Edge>,
}

impl Pack {
    /// Add an alias to a node (case-insensitive dedup against title and existing aliases).
    /// Returns `true` if the alias was added.
    pub fn add_alias(&mut self, node_id: &str, alias: &str) -> bool {
        let trimmed = alias.trim();
        if trimmed.is_empty() {
            return false;
        }
        let Some(node) = self.nodes.iter_mut().find(|n| n.id == node_id) else {
            return false;
        };
        if node.title.eq_ignore_ascii_case(trimmed)
            || node.aliases.iter().any(|a| a.eq_ignore_ascii_case(trimmed))
        {
            return false;
        }
        node.aliases.push(String::from(trimmed));
        true
    }

    /// Remove an alias from a node (case-insensitive match).
    /// Returns `true` if an alias was removed.
    pub fn remove_alias(&mut self, node_id: &str, alias: &str) -> bool {
        let trimmed = alias.trim();
        if trimmed.is_empty() {
            return false;
        }
        let Some(node) = self.nodes.iter_mut().find(|n| n.id == node_id) else {
            return false;
        };
        let before = node.aliases.len();
        node.aliases.retain(|a| !a.eq_ignore_ascii_case(trimmed));
        node.aliases.len() != before
    }

    /// Refine an existing alias in place, preserving list order.
    /// Allows casing-only updates (e.g., `"mrt"` -> `"MRT"`) while preventing duplicates.
    /// Returns `true` if the alias was updated.
    pub fn rename_alias(&mut self, node_id: &str, old_alias: &str, new_alias: &str) -> bool {
        let old_trimmed = old_alias.trim();
        let new_trimmed = new_alias.trim();
        if old_trimmed.is_empty() || new_trimmed.is_empty() {
            return false;
        }
        let Some(node) = self.nodes.iter_mut().find(|n| n.id == node_id) else {
            return false;
        };
        let Some(idx) = node
            .aliases
            .iter()
            .position(|a| a.eq_ignore_ascii_case(old_trimmed))
        else {
            return false;
        };
        let casing_only = old_trimmed.eq_ignore_ascii_case(new_trimmed);
        if !casing_only
            && (node.title.eq_ignore_ascii_case(new_trimmed)
                || node
                    .aliases
                    .iter()
                    .enumerate()
                    .any(|(i, a)| i != idx && a.eq_ignore_ascii_case(new_trimmed)))
        {
            return false;
        }
        if node.aliases[idx] == new_trimmed {
            return false;
        }
        node.aliases[idx] = String::from(new_trimmed);
        true
    }
}

#[cfg(test)]
mod tests {
    use alloc::string::ToString;
    use alloc::vec;
    use super::*;

    #[test]
    fn node_defaults_to_no_picture_and_supports_metadata_accessors() {
        let mut node = Node::default();
        assert!(!node.has_picture());
        assert_eq!(node.picture_path(), None);

        node.set_picture("photos/kovan.jpg".to_string());
        node.set_picture_caption(Some("First dinner".to_string()));
        node.set_picture_taken_at(Some("2024-11-12".to_string()));
        node.set_picture_location(Some("Kovan".to_string()));

        assert!(node.has_picture());
        assert_eq!(node.picture_path(), Some("photos/kovan.jpg"));
        assert_eq!(node.picture_caption(), Some("First dinner"));
        assert_eq!(node.picture_taken_at(), Some("2024-11-12"));
        assert_eq!(node.picture_location(), Some("Kovan"));

        node.clear_picture();
        assert!(!node.has_picture());
    }

    #[test]
    fn pack_alias_add_rename_and_remove_stay_deduplicated() {
        let mut pack = Pack {
            id: "personal".to_string(),
            scope: None,
            nodes: vec![Node::new(
                "love:kovan".to_string(),
                "Kovan".to_string(),
                vec!["mrt".to_string()],
                "First dinner spot".to_string(),
            )],
            edges: Vec::new(),
        };

        assert!(!pack.add_alias("love:kovan", "kovan"));
        assert!(!pack.add_alias("love:kovan", "MRT"));
        assert!(!pack.add_alias("love:kovan", "   "));
        assert!(pack.add_alias("love:kovan", "  Kovan MRT  "));
        assert_eq!(
            pack.nodes[0].aliases,
            vec!["mrt".to_string(), "Kovan MRT".to_string()]
        );

        // Casing-only refinement works in place
        assert!(pack.rename_alias("love:kovan", "mrt", "MRT"));
        assert_eq!(
            pack.nodes[0].aliases,
            vec!["MRT".to_string(), "Kovan MRT".to_string()]
        );

        // Renaming to title or duplicate alias is rejected
        assert!(!pack.rename_alias("love:kovan", "MRT", "Kovan"));
        assert!(!pack.rename_alias("love:kovan", "MRT", "kovan mrt"));

        assert!(pack.rename_alias("love:kovan", "Kovan MRT", "Heartland Mall"));
        assert_eq!(
            pack.nodes[0].aliases,
            vec!["MRT".to_string(), "Heartland Mall".to_string()]
        );

        assert!(pack.remove_alias("love:kovan", "mrt"));
        assert!(!pack.remove_alias("love:kovan", "mrt"));
        assert_eq!(pack.nodes[0].aliases, vec!["Heartland Mall".to_string()]);
    }

    #[test]
    fn compound_node_preserves_parts_and_edges() {
        let edge = Edge {
            from: "home".to_string(),
            to: "alice".to_string(),
            kind: EdgeKind::BelongsTo,
            modality: Modality::Fact,
            note: None,
            citation: None,
        };
        let node = Node::new_compound(
            "alices-home".to_string(),
            Compound::format_possessive("home", "Alice", None),
            vec!["alice".to_string(), "home".to_string()],
            vec![edge.clone()],
            CompoundKind::Possessive,
        );
        assert!(node.is_compound());
        assert_eq!(node.title, "Alice's home");
        assert_eq!(node.category, NodeCategory::Compound);
        let compound = node.compound.as_ref().expect("compound metadata");
        assert_eq!(compound.parts, vec!["alice".to_string(), "home".to_string()]);
        assert_eq!(compound.edges, vec![edge]);
        assert_eq!(compound.kind, CompoundKind::Possessive);

        // Both directions: "home belongs to Alice" and "Alice owns home" -> "Alice's home"
        assert_eq!(
            Compound::format_possessive("home", "Alice", None),
            "Alice's home"
        );
        assert_eq!(
            Compound::format_possessive("home", "Alice", Some("belongs to")),
            "Alice's home"
        );
        assert_eq!(
            Compound::format_possessive("Alice", "home", Some("owns")),
            "Alice's home"
        );
        assert_eq!(
            Compound::format_possessive("Alice", "cat", Some("'s")),
            "Alice's cat"
        );
    }
}
