use kg_core::matcher::SymbolTable;
use kg_core::model::Pack;
use serde::{Deserialize, Serialize};

pub const MAX_LINK_SUGGESTIONS: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Visibility {
    #[default]
    Private,
    Public,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkKind {
    Youtube,
    Map,
    Spreadsheet,
    Article,
    #[default]
    Web,
}

impl LinkKind {
    /// Deterministically classify an external URL by host/path (zero network calls).
    pub fn from_url(url: &str) -> Self {
        let lower = url.trim().to_ascii_lowercase();
        if lower.contains("youtube.com") || lower.contains("youtu.be") {
            Self::Youtube
        } else if lower.contains("maps.google.")
            || lower.contains("google.com/maps")
            || lower.contains("goo.gl/maps")
            || lower.contains("maps.app.goo.gl")
        {
            Self::Map
        } else if lower.contains("docs.google.com/spreadsheets")
            || lower.ends_with(".csv")
            || lower.ends_with(".xlsx")
        {
            Self::Spreadsheet
        } else if lower.contains("wikipedia.org") || lower.contains("medium.com") {
            Self::Article
        } else {
            Self::Web
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EmbeddedLink {
    pub url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default)]
    pub kind: LinkKind,
}

impl EmbeddedLink {
    pub fn new(url: String, label: Option<String>) -> Self {
        let kind = LinkKind::from_url(&url);
        Self { url, label, kind }
    }
}

fn is_none_or_empty<T>(opt: &Option<Vec<T>>) -> bool {
    opt.as_ref().is_none_or(Vec::is_empty)
}

fn deserialize_opt_nonempty_vec<'de, D, T>(deserializer: D) -> Result<Option<Vec<T>>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::Deserialize<'de>,
{
    let opt = Option::<Vec<T>>::deserialize(deserializer)?;
    Ok(opt.filter(|v| !v.is_empty()))
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct MemoryPost {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub media: Vec<String>,
    #[serde(default)]
    pub date_label: Option<String>,
    #[serde(default)]
    pub place_label: Option<String>,
    /// Plural time anchors (ADR-19), e.g. `["Nov 2024", "2026-12-30"]`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub times: Vec<String>,
    /// Plural place anchors (ADR-19), e.g. `["Kovan", "East Coast Park"]`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub places: Vec<String>,
    /// Plural event/activity anchors (ADR-19), e.g. `["First Dinner", "Venue Visit"]`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub events: Vec<String>,
    /// Embedded external links (YouTube, Google Maps, spreadsheets, vendor sites, articles).
    #[serde(
        default,
        skip_serializing_if = "is_none_or_empty",
        deserialize_with = "deserialize_opt_nonempty_vec"
    )]
    pub links: Option<Vec<EmbeddedLink>>,
    /// Thematic Love Map boards this post belongs to (e.g. `"Wedding & Events"`, `"House Planning"`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub themes: Vec<String>,
    pub visibility: Visibility,
    #[serde(default)]
    pub linked_nodes: Vec<String>,
    /// Confirmed connections / compounding steps saved directly on the memory.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub edges: Vec<kg_core::model::Edge>,
}

/// Typed Post enum encapsulating `MemoryPost` by primary form (`Post = enum + impl`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "post_kind", rename_all = "snake_case")]
pub enum Post {
    Text(MemoryPost),
    Photo(MemoryPost),
    Album(MemoryPost),
    Link(MemoryPost),
    Milestone(MemoryPost),
}

impl Post {
    /// Classify a `MemoryPost` into its natural `Post` variant deterministically.
    pub fn from_memory(post: MemoryPost) -> Self {
        if post.media.len() > 1 {
            Self::Album(post)
        } else if post.media.len() == 1 {
            Self::Photo(post)
        } else if post.links.as_ref().is_some_and(|l| !l.is_empty()) {
            Self::Link(post)
        } else if !post.events.is_empty() {
            Self::Milestone(post)
        } else {
            Self::Text(post)
        }
    }

    pub fn memory(&self) -> &MemoryPost {
        match self {
            Self::Text(p) | Self::Photo(p) | Self::Album(p) | Self::Link(p) | Self::Milestone(p) => p,
        }
    }

    pub fn visibility(&self) -> Visibility {
        self.memory().visibility
    }

    pub fn all_times(&self) -> Vec<&str> {
        let m = self.memory();
        let mut out: Vec<&str> = m.times.iter().map(String::as_str).collect();
        if let Some(d) = m.date_label.as_deref()
            && !d.trim().is_empty()
            && !out.iter().any(|t| t.eq_ignore_ascii_case(d))
        {
            out.insert(0, d);
        }
        out
    }

    pub fn all_places(&self) -> Vec<&str> {
        let m = self.memory();
        let mut out: Vec<&str> = m.places.iter().map(String::as_str).collect();
        if let Some(p) = m.place_label.as_deref()
            && !p.trim().is_empty()
            && !out.iter().any(|x| x.eq_ignore_ascii_case(p))
        {
            out.insert(0, p);
        }
        out
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LinkSuggestion {
    pub node_id: String,
    pub title: String,
    pub summary: String,
    pub reason: String,
}

/// Returns at most 3 deterministic link suggestions (ADR-15):
/// - Blank query: autofills from `SymbolTable` matches in `post_text`.
/// - Non-blank query: searches node titles, aliases, and summaries.
pub fn suggest_links(
    pack: &Pack,
    symbols: &SymbolTable,
    post_text: &str,
    query: &str,
) -> Vec<LinkSuggestion> {
    let mut out = Vec::with_capacity(MAX_LINK_SUGGESTIONS);
    let q = query.trim().to_ascii_lowercase();

    if q.is_empty() {
        for span in symbols.find_spans(post_text) {
            for id in span.candidate_ids {
                if out.iter().any(|s: &LinkSuggestion| s.node_id == id) {
                    continue;
                }
                if let Some(node) = pack.nodes.iter().find(|n| n.id == id) {
                    out.push(LinkSuggestion {
                        node_id: node.id.clone(),
                        title: node.title.clone(),
                        summary: node.summary.clone(),
                        reason: format!("Matched \"{}\"", span.matched_text),
                    });
                    if out.len() >= MAX_LINK_SUGGESTIONS {
                        return out;
                    }
                }
            }
        }
        return out;
    }

    for node in &pack.nodes {
        let title_hit = node.title.to_ascii_lowercase().contains(&q);
        let alias_hit = node
            .aliases
            .iter()
            .any(|a| a.to_ascii_lowercase().contains(&q));
        let summary_hit = node.summary.to_ascii_lowercase().contains(&q);

        if title_hit || alias_hit || summary_hit {
            let reason = if title_hit {
                "Title match"
            } else if alias_hit {
                "Alias match"
            } else {
                "Summary match"
            };
            out.push(LinkSuggestion {
                node_id: node.id.clone(),
                title: node.title.clone(),
                summary: node.summary.clone(),
                reason: reason.to_string(),
            });
            if out.len() >= MAX_LINK_SUGGESTIONS {
                break;
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use kg_core::model::Node;

    use super::*;

    fn sample_pack() -> Pack {
        Pack {
            id: "test".to_string(),
            scope: None,
            nodes: vec![
                Node::new(
                    "love:kovan".to_string(),
                    "Kovan".to_string(),
                    vec!["Kovan MRT".to_string()],
                    "First dinner spot".to_string(),
                ),
                Node::new(
                    "love:touch".to_string(),
                    "TOUCH Marriage Prep".to_string(),
                    vec!["TOUCH".to_string()],
                    "Marriage preparation course".to_string(),
                ),
                Node::new(
                    "love:nov2024".to_string(),
                    "Nov 2024".to_string(),
                    vec![],
                    "When we first met".to_string(),
                ),
                Node::new(
                    "love:coffee".to_string(),
                    "Kopi".to_string(),
                    vec!["coffee".to_string()],
                    "Weekend kopi dates".to_string(),
                ),
            ],
            edges: Vec::new(),
        }
    }

    #[test]
    fn blank_query_autofills_up_to_three_from_post_text() {
        let pack = sample_pack();
        let symbols = SymbolTable::build(&pack);
        let hits = suggest_links(
            &pack,
            &symbols,
            "Met in Nov 2024, went to Kovan for coffee after TOUCH.",
            "",
        );
        assert_eq!(hits.len(), 3);
    }

    #[test]
    fn typed_query_searches_titles_aliases_and_summaries() {
        let pack = sample_pack();
        let symbols = SymbolTable::build(&pack);
        let hits = suggest_links(&pack, &symbols, "", "course");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].node_id, "love:touch");
    }

    #[test]
    fn classifies_embedded_links_and_post_variants_deterministically() {
        assert_eq!(
            LinkKind::from_url("https://youtu.be/dQw4w9WgXcQ"),
            LinkKind::Youtube
        );
        assert_eq!(
            LinkKind::from_url("https://maps.google.com/?q=Kovan"),
            LinkKind::Map
        );
        assert_eq!(
            LinkKind::from_url("https://docs.google.com/spreadsheets/d/123"),
            LinkKind::Spreadsheet
        );

        let link_post = Post::from_memory(MemoryPost {
            id: "post-budget".to_string(),
            text: "Wedding banquet shortlist".to_string(),
            date_label: Some("2026-12-30".to_string()),
            times: vec!["Q1 2027".to_string()],
            places: vec!["Kovan".to_string(), "Marina Bay".to_string()],
            events: vec!["Wedding Planning".to_string()],
            links: Some(vec![EmbeddedLink::new(
                "https://docs.google.com/spreadsheets/d/123".to_string(),
                Some("Banquet Budget".to_string()),
            )]),
            themes: vec!["Wedding & Events".to_string(), "Finance & Budgeting".to_string()],
            ..Default::default()
        });

        assert!(matches!(link_post, Post::Link(_)));
        assert_eq!(link_post.visibility(), Visibility::Private);
        assert_eq!(link_post.all_times(), vec!["2026-12-30", "Q1 2027"]);
        assert_eq!(link_post.all_places(), vec!["Kovan", "Marina Bay"]);

        // Empty `links = []` normalizes to `None` on deserialize and is omitted on serialize
        let empty_json = r#"{"id":"p1","text":"hi","visibility":"private","links":[]}"#;
        let parsed: MemoryPost = serde_json::from_str(empty_json).unwrap();
        assert_eq!(parsed.links, None);
        let serialized = serde_json::to_string(&parsed).unwrap();
        assert!(!serialized.contains("\"links\""));
    }
}
