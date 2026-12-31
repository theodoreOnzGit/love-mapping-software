use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread::{self, JoinHandle};

use kg_core::matcher::SymbolTable;
use kg_core::model::{Edge, EdgeKind, Node, NodeCategory, Pack};
use kg_core::pack::{parse_pack_toml, serialize_pack_toml};
use kg_core::validate::{ValidationError, validate_pack};
use serde::{Deserialize, Serialize};

use crate::capture::{LinkSuggestion, MemoryPost, suggest_links};
use crate::import::{self, ImportSource, ImportedMemory};

/// Result summary returned when merging an imported TOML pack into the live runtime.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImportSummary {
    pub nodes_added: usize,
    pub aliases_added: usize,
}

/// User-curated custom connector / relation cue persisted to `packs/predicates_en.toml`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CustomConnector {
    pub phrase: String,
    pub kind: EdgeKind,
}

/// Requests sent from the Client Worker thread to the dedicated LSP Backend thread.
enum BackendRequest {
    SuggestLinks {
        post_text: String,
        query: String,
        reply: Sender<Vec<LinkSuggestion>>,
    },
    ListNodes {
        reply: Sender<Vec<Node>>,
    },
    AddNode {
        node: Node,
        reply: Sender<bool>,
    },
    UpdateNode {
        node_id: String,
        title: String,
        summary: String,
        reply: Sender<bool>,
    },
    RemoveNode {
        node_id: String,
        reply: Sender<bool>,
    },
    SetNodeCategory {
        node_id: String,
        category: NodeCategory,
        reply: Sender<bool>,
    },
    AddEdge {
        edge: Edge,
        reply: Sender<bool>,
    },
    RemoveEdge {
        edge: Edge,
        reply: Sender<bool>,
    },
    PromoteEdgesToStandard {
        edges: Vec<Edge>,
        reply: Sender<usize>,
    },
    PromoteNodeToStandard {
        node: Node,
        reply: Sender<bool>,
    },
    ListStandardNodeIds {
        reply: Sender<Vec<String>>,
    },
    RemoveNodeFromStandard {
        node_id: String,
        reply: Sender<bool>,
    },
    ListStandardEdges {
        reply: Sender<Vec<Edge>>,
    },
    UpdateStandardEdge {
        old_edge: Edge,
        new_edge: Edge,
        reply: Sender<bool>,
    },
    RemoveStandardEdge {
        edge: Edge,
        reply: Sender<bool>,
    },
    ListCommonWords {
        reply: Sender<Vec<String>>,
    },
    AddCommonWord {
        word: String,
        reply: Sender<bool>,
    },
    RenameCommonWord {
        old_word: String,
        new_word: String,
        reply: Sender<bool>,
    },
    RemoveCommonWord {
        word: String,
        reply: Sender<bool>,
    },
    ListCustomConnectors {
        reply: Sender<Vec<CustomConnector>>,
    },
    AddCustomConnector {
        phrase: String,
        kind: EdgeKind,
        reply: Sender<bool>,
    },
    UpdateCustomConnector {
        old_phrase: String,
        new_phrase: String,
        kind: EdgeKind,
        reply: Sender<bool>,
    },
    RemoveCustomConnector {
        phrase: String,
        reply: Sender<bool>,
    },
    AddAlias {
        node_id: String,
        alias: String,
        reply: Sender<bool>,
    },
    RemoveAlias {
        node_id: String,
        alias: String,
        reply: Sender<bool>,
    },
    RenameAlias {
        node_id: String,
        old_alias: String,
        new_alias: String,
        reply: Sender<bool>,
    },
    ExportPackToml {
        reply: Sender<Result<String, String>>,
    },
    ImportPackToml {
        toml: String,
        reply: Sender<Result<ImportSummary, String>>,
    },
    Validate {
        reply: Sender<Vec<ValidationError>>,
    },
    Shutdown,
}

/// Commands sent from the UI thread (Tauri / egui) to the Client Worker thread.
pub enum ClientCommand {
    SuggestLinks {
        post_text: String,
        query: String,
        reply: Sender<Vec<LinkSuggestion>>,
    },
    ListNodes {
        reply: Sender<Vec<Node>>,
    },
    AddNode {
        node: Node,
        reply: Sender<bool>,
    },
    UpdateNode {
        node_id: String,
        title: String,
        summary: String,
        reply: Sender<bool>,
    },
    RemoveNode {
        node_id: String,
        reply: Sender<bool>,
    },
    SetNodeCategory {
        node_id: String,
        category: NodeCategory,
        reply: Sender<bool>,
    },
    AddEdge {
        edge: Edge,
        reply: Sender<bool>,
    },
    RemoveEdge {
        edge: Edge,
        reply: Sender<bool>,
    },
    PromoteEdgesToStandard {
        edges: Vec<Edge>,
        reply: Sender<usize>,
    },
    PromoteNodeToStandard {
        node: Node,
        reply: Sender<bool>,
    },
    ListStandardNodeIds {
        reply: Sender<Vec<String>>,
    },
    RemoveNodeFromStandard {
        node_id: String,
        reply: Sender<bool>,
    },
    ListStandardEdges {
        reply: Sender<Vec<Edge>>,
    },
    UpdateStandardEdge {
        old_edge: Edge,
        new_edge: Edge,
        reply: Sender<bool>,
    },
    RemoveStandardEdge {
        edge: Edge,
        reply: Sender<bool>,
    },
    ListCommonWords {
        reply: Sender<Vec<String>>,
    },
    AddCommonWord {
        word: String,
        reply: Sender<bool>,
    },
    RenameCommonWord {
        old_word: String,
        new_word: String,
        reply: Sender<bool>,
    },
    RemoveCommonWord {
        word: String,
        reply: Sender<bool>,
    },
    ListCustomConnectors {
        reply: Sender<Vec<CustomConnector>>,
    },
    AddCustomConnector {
        phrase: String,
        kind: EdgeKind,
        reply: Sender<bool>,
    },
    UpdateCustomConnector {
        old_phrase: String,
        new_phrase: String,
        kind: EdgeKind,
        reply: Sender<bool>,
    },
    RemoveCustomConnector {
        phrase: String,
        reply: Sender<bool>,
    },
    AddAlias {
        node_id: String,
        alias: String,
        reply: Sender<bool>,
    },
    RemoveAlias {
        node_id: String,
        alias: String,
        reply: Sender<bool>,
    },
    RenameAlias {
        node_id: String,
        old_alias: String,
        new_alias: String,
        reply: Sender<bool>,
    },
    ExportPackToml {
        reply: Sender<Result<String, String>>,
    },
    ImportPackToml {
        toml: String,
        reply: Sender<Result<ImportSummary, String>>,
    },
    ImportZipBytes {
        bytes: Vec<u8>,
        source: ImportSource,
        reply: Sender<Result<Vec<ImportedMemory>, String>>,
    },
    CreatePost {
        post: MemoryPost,
        reply: Sender<MemoryPost>,
    },
    UpdatePost {
        post_id: String,
        text: String,
        edges: Option<Vec<Edge>>,
        reply: Sender<bool>,
    },
    DeletePost {
        post_id: String,
        edges_to_remove: Vec<Edge>,
        reply: Sender<bool>,
    },
    ListPosts {
        reply: Sender<Vec<MemoryPost>>,
    },
    Validate {
        reply: Sender<Vec<ValidationError>>,
    },
    Shutdown,
}

/// UI-thread handle to the 3-thread hexagonal runtime (ADR-17).
/// Swappable across Tauri, egui, or CLI/tests.
#[derive(Clone)]
pub struct ClientHandle {
    tx: Sender<ClientCommand>,
}

impl ClientHandle {
    pub fn suggest_links(&self, post_text: String, query: String) -> Vec<LinkSuggestion> {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::SuggestLinks {
                post_text,
                query,
                reply,
            })
            .is_err()
        {
            return Vec::new();
        }
        rx.recv().unwrap_or_default()
    }

    pub fn list_nodes(&self) -> Vec<Node> {
        let (reply, rx) = mpsc::channel();
        if self.tx.send(ClientCommand::ListNodes { reply }).is_err() {
            return Vec::new();
        }
        rx.recv().unwrap_or_default()
    }

    pub fn add_node(&self, node: Node) -> bool {
        let (reply, rx) = mpsc::channel();
        if self.tx.send(ClientCommand::AddNode { node, reply }).is_err() {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn update_node(&self, node_id: String, title: String, summary: String) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::UpdateNode {
                node_id,
                title,
                summary,
                reply,
            })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn remove_node(&self, node_id: String) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::RemoveNode { node_id, reply })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn set_node_category(&self, node_id: String, category: NodeCategory) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::SetNodeCategory {
                node_id,
                category,
                reply,
            })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn add_edge(&self, edge: Edge) -> bool {
        let (reply, rx) = mpsc::channel();
        if self.tx.send(ClientCommand::AddEdge { edge, reply }).is_err() {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn remove_edge(&self, edge: Edge) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::RemoveEdge { edge, reply })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn promote_edges_to_standard(&self, edges: Vec<Edge>) -> usize {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::PromoteEdgesToStandard { edges, reply })
            .is_err()
        {
            return 0;
        }
        rx.recv().unwrap_or(0)
    }

    pub fn promote_node_to_standard(&self, node: Node) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::PromoteNodeToStandard { node, reply })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn list_standard_node_ids(&self) -> Vec<String> {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::ListStandardNodeIds { reply })
            .is_err()
        {
            return Vec::new();
        }
        rx.recv().unwrap_or_default()
    }

    pub fn remove_node_from_standard(&self, node_id: String) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::RemoveNodeFromStandard { node_id, reply })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn list_standard_edges(&self) -> Vec<Edge> {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::ListStandardEdges { reply })
            .is_err()
        {
            return Vec::new();
        }
        rx.recv().unwrap_or_default()
    }

    pub fn update_standard_edge(&self, old_edge: Edge, new_edge: Edge) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::UpdateStandardEdge {
                old_edge,
                new_edge,
                reply,
            })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn remove_standard_edge(&self, edge: Edge) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::RemoveStandardEdge { edge, reply })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn list_common_words(&self) -> Vec<String> {
        let (reply, rx) = mpsc::channel();
        if self.tx.send(ClientCommand::ListCommonWords { reply }).is_err() {
            return Vec::new();
        }
        rx.recv().unwrap_or_default()
    }

    pub fn add_common_word(&self, word: String) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::AddCommonWord { word, reply })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn rename_common_word(&self, old_word: String, new_word: String) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::RenameCommonWord {
                old_word,
                new_word,
                reply,
            })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn remove_common_word(&self, word: String) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::RemoveCommonWord { word, reply })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn list_custom_connectors(&self) -> Vec<CustomConnector> {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::ListCustomConnectors { reply })
            .is_err()
        {
            return Vec::new();
        }
        rx.recv().unwrap_or_default()
    }

    pub fn add_custom_connector(&self, phrase: String, kind: EdgeKind) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::AddCustomConnector {
                phrase,
                kind,
                reply,
            })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn update_custom_connector(
        &self,
        old_phrase: String,
        new_phrase: String,
        kind: EdgeKind,
    ) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::UpdateCustomConnector {
                old_phrase,
                new_phrase,
                kind,
                reply,
            })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn remove_custom_connector(&self, phrase: String) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::RemoveCustomConnector { phrase, reply })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn add_alias(&self, node_id: String, alias: String) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::AddAlias {
                node_id,
                alias,
                reply,
            })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn remove_alias(&self, node_id: String, alias: String) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::RemoveAlias {
                node_id,
                alias,
                reply,
            })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn rename_alias(&self, node_id: String, old_alias: String, new_alias: String) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::RenameAlias {
                node_id,
                old_alias,
                new_alias,
                reply,
            })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn export_pack_toml(&self) -> Result<String, String> {
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(ClientCommand::ExportPackToml { reply })
            .map_err(|_| "client runtime stopped".to_string())?;
        rx.recv()
            .unwrap_or_else(|_| Err("backend reply channel closed".to_string()))
    }

    pub fn import_pack_toml(&self, toml: String) -> Result<ImportSummary, String> {
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(ClientCommand::ImportPackToml { toml, reply })
            .map_err(|_| "client runtime stopped".to_string())?;
        rx.recv()
            .unwrap_or_else(|_| Err("backend reply channel closed".to_string()))
    }

    pub fn import_zip_bytes(
        &self,
        bytes: Vec<u8>,
        source: ImportSource,
    ) -> Result<Vec<ImportedMemory>, String> {
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(ClientCommand::ImportZipBytes {
                bytes,
                source,
                reply,
            })
            .map_err(|_| "client runtime stopped".to_string())?;
        rx.recv()
            .unwrap_or_else(|_| Err("worker reply channel closed".to_string()))
    }

    pub fn create_post(&self, post: MemoryPost) -> Option<MemoryPost> {
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(ClientCommand::CreatePost { post, reply })
            .ok()?;
        rx.recv().ok()
    }

    pub fn update_post(&self, post_id: String, text: String) -> bool {
        self.update_post_with_edges(post_id, text, None)
    }

    pub fn update_post_with_edges(
        &self,
        post_id: String,
        text: String,
        edges: Option<Vec<Edge>>,
    ) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::UpdatePost {
                post_id,
                text,
                edges,
                reply,
            })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn delete_post(&self, post_id: String, edges_to_remove: Vec<Edge>) -> bool {
        let (reply, rx) = mpsc::channel();
        if self
            .tx
            .send(ClientCommand::DeletePost {
                post_id,
                edges_to_remove,
                reply,
            })
            .is_err()
        {
            return false;
        }
        rx.recv().unwrap_or(false)
    }

    pub fn list_posts(&self) -> Vec<MemoryPost> {
        let (reply, rx) = mpsc::channel();
        if self.tx.send(ClientCommand::ListPosts { reply }).is_err() {
            return Vec::new();
        }
        rx.recv().unwrap_or_default()
    }

    pub fn validate(&self) -> Vec<ValidationError> {
        let (reply, rx) = mpsc::channel();
        if self.tx.send(ClientCommand::Validate { reply }).is_err() {
            return Vec::new();
        }
        rx.recv().unwrap_or_default()
    }

    pub fn shutdown(&self) {
        let _ = self.tx.send(ClientCommand::Shutdown);
    }
}

pub struct ClientRuntime {
    pub handle: ClientHandle,
    backend_thread: Option<JoinHandle<()>>,
    worker_thread: Option<JoinHandle<()>>,
}

impl ClientRuntime {
    /// Spawns the 3-thread hexagonal runtime:
    /// 1. `kg-lsp-backend` thread (owns Pack + SymbolTable + validation)
    /// 2. `kg-client-worker` thread (owns feed/data state & calls backend)
    /// 3. Caller's UI thread (interacts via `ClientHandle`)
    pub fn start(pack: Pack) -> Self {
        Self::start_inner(pack, None)
    }

    /// Starts the runtime backed by a TOML pack file (e.g. `packs/personal.toml`).
    /// Loads existing nodes/edges if the file exists, and persists every node/alias
    /// mutation back to the same TOML file used by `kg-lsp`.
    pub fn start_with_pack_file(pack_path: PathBuf) -> Self {
        let pack = load_pack_from_file(&pack_path).unwrap_or_else(|| Pack {
            id: "personal".to_string(),
            scope: None,
            nodes: Vec::new(),
            edges: Vec::new(),
        });
        Self::start_inner(pack, Some(pack_path))
    }

    fn start_inner(pack: Pack, pack_path: Option<PathBuf>) -> Self {
        let (backend_tx, backend_rx) = mpsc::channel::<BackendRequest>();
        let (worker_tx, worker_rx) = mpsc::channel::<ClientCommand>();
        let memories_dir = pack_path
            .as_deref()
            .and_then(|p| p.parent())
            .map(|p| p.join("personal").join("memories"));

        let backend_thread = thread::Builder::new()
            .name("kg-lsp-backend".to_string())
            .spawn(move || run_backend_loop(pack, pack_path, backend_rx))
            .expect("failed to spawn kg-lsp-backend thread");

        let worker_thread = thread::Builder::new()
            .name("kg-client-worker".to_string())
            .spawn(move || run_worker_loop(worker_rx, backend_tx, memories_dir))
            .expect("failed to spawn kg-client-worker thread");

        Self {
            handle: ClientHandle { tx: worker_tx },
            backend_thread: Some(backend_thread),
            worker_thread: Some(worker_thread),
        }
    }
}

impl Drop for ClientRuntime {
    fn drop(&mut self) {
        self.handle.shutdown();
        if let Some(h) = self.worker_thread.take() {
            let _ = h.join();
        }
        if let Some(h) = self.backend_thread.take() {
            let _ = h.join();
        }
    }
}

fn merge_imported_pack(target: &mut Pack, incoming: Pack) -> ImportSummary {
    let mut nodes_added = 0usize;
    let mut aliases_added = 0usize;

    for node in incoming.nodes {
        if let Some(existing) = target.nodes.iter().find(|n| n.id == node.id) {
            let id = existing.id.clone();
            for alias in node.aliases {
                if target.add_alias(&id, &alias) {
                    aliases_added += 1;
                }
            }
        } else {
            let id = node.id.clone();
            let incoming_aliases = node.aliases.clone();
            let mut clean = node;
            clean.aliases.clear();
            target.nodes.push(clean);
            nodes_added += 1;
            for alias in incoming_aliases {
                if target.add_alias(&id, &alias) {
                    aliases_added += 1;
                }
            }
        }
    }

    ImportSummary {
        nodes_added,
        aliases_added,
    }
}

fn load_pack_from_file(path: &Path) -> Option<Pack> {
    let raw = fs::read_to_string(path).ok()?;
    if raw.trim().is_empty() {
        return None;
    }
    parse_pack_toml(&raw).ok()
}

fn persist_pack_if_configured(pack: &Pack, pack_path: Option<&Path>) {
    let Some(path) = pack_path else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(toml) = serialize_pack_toml(pack) {
        let _ = fs::write(path, toml);
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct CommonWordsFile {
    #[serde(default)]
    words: Vec<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct PredicatesFile {
    #[serde(default)]
    predicates: Vec<CustomConnector>,
}

fn sibling_pack_file(pack_path: Option<&Path>, filename: &str) -> Option<PathBuf> {
    let parent = pack_path?.parent()?;
    Some(parent.join(filename))
}

fn load_common_words(pack_path: Option<&Path>) -> Vec<String> {
    let Some(path) = sibling_pack_file(pack_path, "common_words.toml") else {
        return Vec::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    toml::from_str::<CommonWordsFile>(&raw)
        .map(|f| f.words)
        .unwrap_or_default()
}

fn persist_common_words(words: &[String], pack_path: Option<&Path>) {
    let Some(path) = sibling_pack_file(pack_path, "common_words.toml") else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let doc = CommonWordsFile {
        words: words.to_vec(),
    };
    if let Ok(rendered) = toml::to_string_pretty(&doc) {
        let _ = fs::write(path, rendered);
    }
}

fn load_custom_connectors(pack_path: Option<&Path>) -> Vec<CustomConnector> {
    let Some(path) = sibling_pack_file(pack_path, "predicates_en.toml") else {
        return Vec::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    toml::from_str::<PredicatesFile>(&raw)
        .map(|f| f.predicates)
        .unwrap_or_default()
}

fn persist_custom_connectors(predicates: &[CustomConnector], pack_path: Option<&Path>) {
    let Some(path) = sibling_pack_file(pack_path, "predicates_en.toml") else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let doc = PredicatesFile {
        predicates: predicates.to_vec(),
    };
    if let Ok(rendered) = toml::to_string_pretty(&doc) {
        let _ = fs::write(path, rendered);
    }
}

fn run_backend_loop(mut pack: Pack, pack_path: Option<PathBuf>, rx: Receiver<BackendRequest>) {
    let mut symbols = SymbolTable::build(&pack);
    let mut common_words = load_common_words(pack_path.as_deref());
    let mut custom_connectors = load_custom_connectors(pack_path.as_deref());
    while let Ok(req) = rx.recv() {
        match req {
            BackendRequest::SuggestLinks {
                post_text,
                query,
                reply,
            } => {
                let hits = suggest_links(&pack, &symbols, &post_text, &query);
                let _ = reply.send(hits);
            }
            BackendRequest::ListNodes { reply } => {
                let _ = reply.send(pack.nodes.clone());
            }
            BackendRequest::AddNode { node, reply } => {
                let id_trimmed = node.id.trim();
                let title_trimmed = node.title.trim();
                let exists = pack.nodes.iter().any(|n| {
                    n.id.eq_ignore_ascii_case(id_trimmed)
                        || n.title.eq_ignore_ascii_case(title_trimmed)
                        || n.aliases
                            .iter()
                            .any(|a| a.eq_ignore_ascii_case(title_trimmed))
                });
                let added = if id_trimmed.is_empty() || title_trimmed.is_empty() || exists {
                    false
                } else {
                    pack.nodes.push(node);
                    symbols = SymbolTable::build(&pack);
                    persist_pack_if_configured(&pack, pack_path.as_deref());
                    true
                };
                let _ = reply.send(added);
            }
            BackendRequest::ListStandardNodeIds { reply } => {
                let ids = sibling_pack_file(pack_path.as_deref(), "standard.toml")
                    .and_then(|p| load_pack_from_file(&p))
                    .map(|p| p.nodes.into_iter().map(|n| n.id).collect())
                    .unwrap_or_default();
                let _ = reply.send(ids);
            }
            BackendRequest::RemoveNodeFromStandard { node_id, reply } => {
                let mut removed = false;
                if let Some(std_path) = sibling_pack_file(pack_path.as_deref(), "standard.toml")
                    && let Some(mut std_pack) = load_pack_from_file(&std_path)
                {
                    let before = std_pack.nodes.len();
                    std_pack
                        .nodes
                        .retain(|n| !n.id.eq_ignore_ascii_case(&node_id));
                    if std_pack.nodes.len() != before {
                        persist_pack_if_configured(&std_pack, Some(&std_path));
                        removed = true;
                    }
                }
                let _ = reply.send(removed);
            }
            BackendRequest::UpdateNode {
                node_id,
                title,
                summary,
                reply,
            } => {
                let t = title.trim();
                let updated = if t.is_empty() {
                    false
                } else if let Some(node) = pack
                    .nodes
                    .iter_mut()
                    .find(|n| n.id.eq_ignore_ascii_case(&node_id))
                {
                    node.title = t.to_string();
                    node.summary = summary.trim().to_string();
                    symbols = SymbolTable::build(&pack);
                    persist_pack_if_configured(&pack, pack_path.as_deref());
                    true
                } else {
                    false
                };
                let _ = reply.send(updated);
            }
            BackendRequest::RemoveNode { node_id, reply } => {
                let before = pack.nodes.len();
                pack.nodes.retain(|n| !n.id.eq_ignore_ascii_case(&node_id));
                pack.edges.retain(|e| {
                    !e.from.eq_ignore_ascii_case(&node_id) && !e.to.eq_ignore_ascii_case(&node_id)
                });
                let removed = pack.nodes.len() != before;
                if removed {
                    symbols = SymbolTable::build(&pack);
                    persist_pack_if_configured(&pack, pack_path.as_deref());
                }
                let _ = reply.send(removed);
            }
            BackendRequest::SetNodeCategory {
                node_id,
                category,
                reply,
            } => {
                let updated = if let Some(node) = pack
                    .nodes
                    .iter_mut()
                    .find(|n| n.id.eq_ignore_ascii_case(&node_id))
                {
                    node.category = category;
                    persist_pack_if_configured(&pack, pack_path.as_deref());
                    true
                } else {
                    false
                };
                let _ = reply.send(updated);
            }
            BackendRequest::AddEdge { edge, reply } => {
                let added = if edge.from.trim().is_empty()
                    || edge.to.trim().is_empty()
                    || edge.from.eq_ignore_ascii_case(&edge.to)
                {
                    false
                } else if let Some(existing) = pack.edges.iter_mut().find(|e| {
                    e.from.eq_ignore_ascii_case(&edge.from)
                        && e.to.eq_ignore_ascii_case(&edge.to)
                        && e.kind == edge.kind
                }) {
                    if existing.modality != edge.modality || existing.note != edge.note {
                        existing.modality = edge.modality;
                        existing.note = edge.note;
                        persist_pack_if_configured(&pack, pack_path.as_deref());
                        true
                    } else {
                        false
                    }
                } else {
                    pack.edges.push(edge);
                    persist_pack_if_configured(&pack, pack_path.as_deref());
                    true
                };
                let _ = reply.send(added);
            }
            BackendRequest::RemoveEdge { edge, reply } => {
                let before = pack.edges.len();
                pack.edges.retain(|e| {
                    !(e.from.eq_ignore_ascii_case(&edge.from)
                        && e.to.eq_ignore_ascii_case(&edge.to)
                        && e.kind == edge.kind)
                });
                let removed = pack.edges.len() != before;
                if removed {
                    persist_pack_if_configured(&pack, pack_path.as_deref());
                }
                let _ = reply.send(removed);
            }
            BackendRequest::PromoteEdgesToStandard { edges, reply } => {
                let mut added_count = 0usize;
                if let Some(std_path) = sibling_pack_file(pack_path.as_deref(), "standard.toml") {
                    let mut std_pack = load_pack_from_file(&std_path).unwrap_or_else(|| Pack {
                        id: "standard".to_string(),
                        scope: None,
                        nodes: Vec::new(),
                        edges: Vec::new(),
                    });
                    for edge in edges {
                        let duplicate = std_pack.edges.iter().any(|e| {
                            e.from.eq_ignore_ascii_case(&edge.from)
                                && e.to.eq_ignore_ascii_case(&edge.to)
                                && e.kind == edge.kind
                        });
                        if !duplicate
                            && !edge.from.trim().is_empty()
                            && !edge.to.trim().is_empty()
                        {
                            std_pack.edges.push(edge);
                            added_count += 1;
                        }
                    }
                    if added_count > 0 {
                        persist_pack_if_configured(&std_pack, Some(&std_path));
                    }
                }
                let _ = reply.send(added_count);
            }
            BackendRequest::PromoteNodeToStandard { node, reply } => {
                let mut added = false;
                if let Some(std_path) = sibling_pack_file(pack_path.as_deref(), "standard.toml") {
                    let mut std_pack = load_pack_from_file(&std_path).unwrap_or_else(|| Pack {
                        id: "standard".to_string(),
                        scope: None,
                        nodes: Vec::new(),
                        edges: Vec::new(),
                    });
                    let exists = std_pack
                        .nodes
                        .iter()
                        .any(|n| n.id.eq_ignore_ascii_case(&node.id));
                    if !exists && !node.id.trim().is_empty() && !node.title.trim().is_empty() {
                        std_pack.nodes.push(node);
                        persist_pack_if_configured(&std_pack, Some(&std_path));
                        added = true;
                    }
                }
                let _ = reply.send(added);
            }
            BackendRequest::ListStandardEdges { reply } => {
                let edges = sibling_pack_file(pack_path.as_deref(), "standard.toml")
                    .and_then(|p| load_pack_from_file(&p))
                    .map(|p| p.edges)
                    .unwrap_or_default();
                let _ = reply.send(edges);
            }
            BackendRequest::UpdateStandardEdge {
                old_edge,
                new_edge,
                reply,
            } => {
                let mut updated = false;
                if let Some(std_path) = sibling_pack_file(pack_path.as_deref(), "standard.toml")
                    && let Some(mut std_pack) = load_pack_from_file(&std_path)
                    && let Some(slot) = std_pack.edges.iter_mut().find(|e| {
                        e.from.eq_ignore_ascii_case(&old_edge.from)
                            && e.to.eq_ignore_ascii_case(&old_edge.to)
                            && e.kind == old_edge.kind
                            && e.note == old_edge.note
                    })
                {
                    *slot = new_edge;
                    persist_pack_if_configured(&std_pack, Some(&std_path));
                    updated = true;
                }
                let _ = reply.send(updated);
            }
            BackendRequest::RemoveStandardEdge { edge, reply } => {
                let mut removed = false;
                if let Some(std_path) = sibling_pack_file(pack_path.as_deref(), "standard.toml")
                    && let Some(mut std_pack) = load_pack_from_file(&std_path)
                {
                    let before = std_pack.edges.len();
                    std_pack.edges.retain(|e| {
                        !(e.from.eq_ignore_ascii_case(&edge.from)
                            && e.to.eq_ignore_ascii_case(&edge.to)
                            && e.kind == edge.kind
                            && e.note == edge.note)
                    });
                    if std_pack.edges.len() != before {
                        persist_pack_if_configured(&std_pack, Some(&std_path));
                        removed = true;
                    }
                }
                let _ = reply.send(removed);
            }
            BackendRequest::ListCommonWords { reply } => {
                let _ = reply.send(common_words.clone());
            }
            BackendRequest::AddCommonWord { word, reply } => {
                let normalized = word.trim().to_lowercase();
                let added = if normalized.is_empty()
                    || common_words.iter().any(|w| w.eq_ignore_ascii_case(&normalized))
                {
                    false
                } else {
                    common_words.push(normalized);
                    common_words.sort();
                    persist_common_words(&common_words, pack_path.as_deref());
                    true
                };
                let _ = reply.send(added);
            }
            BackendRequest::RenameCommonWord {
                old_word,
                new_word,
                reply,
            } => {
                let next = new_word.trim().to_lowercase();
                let updated = if next.is_empty()
                    || common_words.iter().any(|w| w.eq_ignore_ascii_case(&next))
                {
                    false
                } else if let Some(slot) = common_words
                    .iter_mut()
                    .find(|w| w.eq_ignore_ascii_case(old_word.trim()))
                {
                    *slot = next;
                    common_words.sort();
                    persist_common_words(&common_words, pack_path.as_deref());
                    true
                } else {
                    false
                };
                let _ = reply.send(updated);
            }
            BackendRequest::RemoveCommonWord { word, reply } => {
                let before = common_words.len();
                common_words.retain(|w| !w.eq_ignore_ascii_case(word.trim()));
                let removed = common_words.len() != before;
                if removed {
                    persist_common_words(&common_words, pack_path.as_deref());
                }
                let _ = reply.send(removed);
            }
            BackendRequest::ListCustomConnectors { reply } => {
                let _ = reply.send(custom_connectors.clone());
            }
            BackendRequest::AddCustomConnector {
                phrase,
                kind,
                reply,
            } => {
                let normalized = phrase.trim().to_lowercase();
                let added = if normalized.is_empty()
                    || custom_connectors
                        .iter()
                        .any(|c| c.phrase.eq_ignore_ascii_case(&normalized))
                {
                    false
                } else {
                    custom_connectors.push(CustomConnector {
                        phrase: normalized,
                        kind,
                    });
                    persist_custom_connectors(&custom_connectors, pack_path.as_deref());
                    true
                };
                let _ = reply.send(added);
            }
            BackendRequest::UpdateCustomConnector {
                old_phrase,
                new_phrase,
                kind,
                reply,
            } => {
                let next = new_phrase.trim().to_lowercase();
                let updated = if next.is_empty() {
                    false
                } else if let Some(slot) = custom_connectors
                    .iter_mut()
                    .find(|c| c.phrase.eq_ignore_ascii_case(old_phrase.trim()))
                {
                    slot.phrase = next;
                    slot.kind = kind;
                    persist_custom_connectors(&custom_connectors, pack_path.as_deref());
                    true
                } else {
                    false
                };
                let _ = reply.send(updated);
            }
            BackendRequest::RemoveCustomConnector { phrase, reply } => {
                let before = custom_connectors.len();
                custom_connectors.retain(|c| !c.phrase.eq_ignore_ascii_case(phrase.trim()));
                let removed = custom_connectors.len() != before;
                if removed {
                    persist_custom_connectors(&custom_connectors, pack_path.as_deref());
                }
                let _ = reply.send(removed);
            }
            BackendRequest::AddAlias {
                node_id,
                alias,
                reply,
            } => {
                let changed = pack.add_alias(&node_id, &alias);
                if changed {
                    symbols = SymbolTable::build(&pack);
                    persist_pack_if_configured(&pack, pack_path.as_deref());
                }
                let _ = reply.send(changed);
            }
            BackendRequest::RemoveAlias {
                node_id,
                alias,
                reply,
            } => {
                let changed = pack.remove_alias(&node_id, &alias);
                if changed {
                    symbols = SymbolTable::build(&pack);
                    persist_pack_if_configured(&pack, pack_path.as_deref());
                }
                let _ = reply.send(changed);
            }
            BackendRequest::RenameAlias {
                node_id,
                old_alias,
                new_alias,
                reply,
            } => {
                let changed = pack.rename_alias(&node_id, &old_alias, &new_alias);
                if changed {
                    symbols = SymbolTable::build(&pack);
                    persist_pack_if_configured(&pack, pack_path.as_deref());
                }
                let _ = reply.send(changed);
            }
            BackendRequest::ExportPackToml { reply } => {
                let res = serialize_pack_toml(&pack).map_err(|e| e.to_string());
                let _ = reply.send(res);
            }
            BackendRequest::ImportPackToml { toml, reply } => {
                let res = parse_pack_toml(&toml)
                    .map(|incoming| {
                        let summary = merge_imported_pack(&mut pack, incoming);
                        if summary.nodes_added > 0 || summary.aliases_added > 0 {
                            symbols = SymbolTable::build(&pack);
                            persist_pack_if_configured(&pack, pack_path.as_deref());
                        }
                        summary
                    })
                    .map_err(|e| e.to_string());
                let _ = reply.send(res);
            }
            BackendRequest::Validate { reply } => {
                let errs = validate_pack(&pack);
                let _ = reply.send(errs);
            }
            BackendRequest::Shutdown => break,
        }
    }
}

fn post_year_month(date_label: Option<&str>) -> (String, String) {
    if let Some(raw) = date_label {
        let parts: Vec<&str> = raw.trim().split('-').collect();
        if parts.len() >= 2 && parts[0].len() == 4 && parts[1].len() == 2 {
            return (parts[0].to_string(), parts[1].to_string());
        }
    }
    ("undated".to_string(), "00".to_string())
}

fn sanitize_post_filename(id: &str) -> String {
    id.chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect()
}

fn persist_post_to_disk(memories_dir: Option<&Path>, post: &MemoryPost) {
    let Some(base) = memories_dir else {
        return;
    };
    let (year, month) = post_year_month(post.date_label.as_deref());
    let dir = base.join(&year).join(&month);
    let _ = fs::create_dir_all(&dir);
    let file_path = dir.join(format!("{}.json", sanitize_post_filename(&post.id)));
    if let Ok(json) = serde_json::to_string_pretty(post) {
        let _ = fs::write(file_path, json);
    }
    // Copy any existing local photo files into personal/memories/YYYY/MM/photos/
    if !post.media.is_empty() {
        let photos_dir = dir.join("photos");
        for media_path in &post.media {
            let src = Path::new(media_path);
            if src.is_file()
                && let Some(fname) = src.file_name()
            {
                let _ = fs::create_dir_all(&photos_dir);
                let _ = fs::copy(src, photos_dir.join(fname));
            }
        }
    }
}

fn delete_post_from_disk(memories_dir: Option<&Path>, post: &MemoryPost) {
    let Some(base) = memories_dir else {
        return;
    };
    let (year, month) = post_year_month(post.date_label.as_deref());
    let file_path = base
        .join(year)
        .join(month)
        .join(format!("{}.json", sanitize_post_filename(&post.id)));
    let _ = fs::remove_file(file_path);
}

fn load_posts_from_disk(memories_dir: Option<&Path>) -> Vec<MemoryPost> {
    let Some(base) = memories_dir else {
        return Vec::new();
    };
    let mut loaded = Vec::new();
    let Ok(years) = fs::read_dir(base) else {
        return loaded;
    };
    for year_entry in years.flatten() {
        let Ok(months) = fs::read_dir(year_entry.path()) else {
            continue;
        };
        for month_entry in months.flatten() {
            let Ok(files) = fs::read_dir(month_entry.path()) else {
                continue;
            };
            for file_entry in files.flatten() {
                let path = file_entry.path();
                if path.extension().and_then(|e| e.to_str()) != Some("json") {
                    continue;
                }
                if let Ok(raw) = fs::read_to_string(&path)
                    && let Ok(post) = serde_json::from_str::<MemoryPost>(&raw)
                {
                    loaded.push(post);
                }
            }
        }
    }
    loaded.sort_by(|a, b| b.id.cmp(&a.id));
    loaded
}

fn run_worker_loop(
    rx: Receiver<ClientCommand>,
    backend: Sender<BackendRequest>,
    memories_dir: Option<PathBuf>,
) {
    let mut posts: Vec<MemoryPost> = load_posts_from_disk(memories_dir.as_deref());
    while let Ok(cmd) = rx.recv() {
        match cmd {
            ClientCommand::SuggestLinks {
                post_text,
                query,
                reply,
            } => {
                let _ = backend.send(BackendRequest::SuggestLinks {
                    post_text,
                    query,
                    reply,
                });
            }
            ClientCommand::ListNodes { reply } => {
                let _ = backend.send(BackendRequest::ListNodes { reply });
            }
            ClientCommand::AddNode { node, reply } => {
                let _ = backend.send(BackendRequest::AddNode { node, reply });
            }
            ClientCommand::UpdateNode {
                node_id,
                title,
                summary,
                reply,
            } => {
                let _ = backend.send(BackendRequest::UpdateNode {
                    node_id,
                    title,
                    summary,
                    reply,
                });
            }
            ClientCommand::RemoveNode { node_id, reply } => {
                let _ = backend.send(BackendRequest::RemoveNode { node_id, reply });
            }
            ClientCommand::SetNodeCategory {
                node_id,
                category,
                reply,
            } => {
                let _ = backend.send(BackendRequest::SetNodeCategory {
                    node_id,
                    category,
                    reply,
                });
            }
            ClientCommand::AddEdge { edge, reply } => {
                let _ = backend.send(BackendRequest::AddEdge { edge, reply });
            }
            ClientCommand::RemoveEdge { edge, reply } => {
                let _ = backend.send(BackendRequest::RemoveEdge { edge, reply });
            }
            ClientCommand::PromoteEdgesToStandard { edges, reply } => {
                let _ = backend.send(BackendRequest::PromoteEdgesToStandard { edges, reply });
            }
            ClientCommand::PromoteNodeToStandard { node, reply } => {
                let _ = backend.send(BackendRequest::PromoteNodeToStandard { node, reply });
            }
            ClientCommand::ListStandardNodeIds { reply } => {
                let _ = backend.send(BackendRequest::ListStandardNodeIds { reply });
            }
            ClientCommand::RemoveNodeFromStandard { node_id, reply } => {
                let _ = backend.send(BackendRequest::RemoveNodeFromStandard { node_id, reply });
            }
            ClientCommand::ListStandardEdges { reply } => {
                let _ = backend.send(BackendRequest::ListStandardEdges { reply });
            }
            ClientCommand::UpdateStandardEdge {
                old_edge,
                new_edge,
                reply,
            } => {
                let _ = backend.send(BackendRequest::UpdateStandardEdge {
                    old_edge,
                    new_edge,
                    reply,
                });
            }
            ClientCommand::RemoveStandardEdge { edge, reply } => {
                let _ = backend.send(BackendRequest::RemoveStandardEdge { edge, reply });
            }
            ClientCommand::ListCommonWords { reply } => {
                let _ = backend.send(BackendRequest::ListCommonWords { reply });
            }
            ClientCommand::AddCommonWord { word, reply } => {
                let _ = backend.send(BackendRequest::AddCommonWord { word, reply });
            }
            ClientCommand::RenameCommonWord {
                old_word,
                new_word,
                reply,
            } => {
                let _ = backend.send(BackendRequest::RenameCommonWord {
                    old_word,
                    new_word,
                    reply,
                });
            }
            ClientCommand::RemoveCommonWord { word, reply } => {
                let _ = backend.send(BackendRequest::RemoveCommonWord { word, reply });
            }
            ClientCommand::ListCustomConnectors { reply } => {
                let _ = backend.send(BackendRequest::ListCustomConnectors { reply });
            }
            ClientCommand::AddCustomConnector {
                phrase,
                kind,
                reply,
            } => {
                let _ = backend.send(BackendRequest::AddCustomConnector {
                    phrase,
                    kind,
                    reply,
                });
            }
            ClientCommand::UpdateCustomConnector {
                old_phrase,
                new_phrase,
                kind,
                reply,
            } => {
                let _ = backend.send(BackendRequest::UpdateCustomConnector {
                    old_phrase,
                    new_phrase,
                    kind,
                    reply,
                });
            }
            ClientCommand::RemoveCustomConnector { phrase, reply } => {
                let _ = backend.send(BackendRequest::RemoveCustomConnector { phrase, reply });
            }
            ClientCommand::AddAlias {
                node_id,
                alias,
                reply,
            } => {
                let _ = backend.send(BackendRequest::AddAlias {
                    node_id,
                    alias,
                    reply,
                });
            }
            ClientCommand::RemoveAlias {
                node_id,
                alias,
                reply,
            } => {
                let _ = backend.send(BackendRequest::RemoveAlias {
                    node_id,
                    alias,
                    reply,
                });
            }
            ClientCommand::RenameAlias {
                node_id,
                old_alias,
                new_alias,
                reply,
            } => {
                let _ = backend.send(BackendRequest::RenameAlias {
                    node_id,
                    old_alias,
                    new_alias,
                    reply,
                });
            }
            ClientCommand::ExportPackToml { reply } => {
                let _ = backend.send(BackendRequest::ExportPackToml { reply });
            }
            ClientCommand::ImportPackToml { toml, reply } => {
                let _ = backend.send(BackendRequest::ImportPackToml { toml, reply });
            }
            ClientCommand::ImportZipBytes {
                bytes,
                source,
                reply,
            } => {
                let res = import::import_zip_bytes(&bytes, source)
                    .inspect(|imported| {
                        posts.splice(0..0, imported.iter().map(|m| m.post.clone()));
                    })
                    .map_err(|e| e.to_string());
                let _ = reply.send(res);
            }
            ClientCommand::CreatePost { post, reply } => {
                persist_post_to_disk(memories_dir.as_deref(), &post);
                posts.insert(0, post.clone());
                let _ = reply.send(post);
            }
            ClientCommand::UpdatePost {
                post_id,
                text,
                edges,
                reply,
            } => {
                let updated = if let Some(p) = posts.iter_mut().find(|p| p.id == post_id) {
                    p.text = text;
                    if let Some(next_edges) = edges {
                        p.edges = next_edges;
                    }
                    persist_post_to_disk(memories_dir.as_deref(), p);
                    true
                } else {
                    false
                };
                let _ = reply.send(updated);
            }
            ClientCommand::DeletePost {
                post_id,
                edges_to_remove,
                reply,
            } => {
                let removed_post = posts.iter().find(|p| p.id == post_id).cloned();
                let before = posts.len();
                posts.retain(|p| p.id != post_id);
                let deleted = posts.len() != before;
                if deleted {
                    if let Some(p) = removed_post {
                        delete_post_from_disk(memories_dir.as_deref(), &p);
                    }
                    for edge in edges_to_remove {
                        let (tx, rx) = mpsc::channel();
                        if backend
                            .send(BackendRequest::RemoveEdge { edge, reply: tx })
                            .is_ok()
                        {
                            let _ = rx.recv();
                        }
                    }
                }
                let _ = reply.send(deleted);
            }
            ClientCommand::ListPosts { reply } => {
                let _ = reply.send(posts.clone());
            }
            ClientCommand::Validate { reply } => {
                let _ = backend.send(BackendRequest::Validate { reply });
            }
            ClientCommand::Shutdown => {
                let _ = backend.send(BackendRequest::Shutdown);
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use kg_core::model::Node;

    use super::*;
    use crate::capture::Visibility;

    #[test]
    fn three_thread_runtime_suggests_and_stores_posts() {
        let pack = Pack {
            id: "test".to_string(),
            scope: None,
            nodes: vec![Node::new(
                "love:kovan".to_string(),
                "Kovan".to_string(),
                vec![],
                "First dinner".to_string(),
            )],
            edges: Vec::new(),
        };

        let rt = ClientRuntime::start(pack);
        let hits = rt
            .handle
            .suggest_links("Dinner at Kovan".to_string(), String::new());
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].node_id, "love:kovan");

        let created = rt
            .handle
            .create_post(MemoryPost {
                id: "post-1".to_string(),
                text: "Dinner at Kovan".to_string(),
                media: Vec::new(),
                date_label: Some("Nov 2024".to_string()),
                place_label: Some("Kovan".to_string()),
                visibility: Visibility::Private,
                linked_nodes: vec!["love:kovan".to_string()],
                edges: Vec::new(),
                ..Default::default()
            })
            .expect("post should be created");
        assert_eq!(created.id, "post-1");
        assert_eq!(rt.handle.list_posts().len(), 1);
    }

    #[test]
    fn alias_refinement_rebuilds_matcher_and_round_trips_toml() {
        let pack = Pack {
            id: "personal".to_string(),
            scope: None,
            nodes: vec![Node::new(
                "love:kovan".to_string(),
                "Kovan".to_string(),
                vec![],
                "First dinner".to_string(),
            )],
            edges: Vec::new(),
        };

        let rt = ClientRuntime::start(pack);
        assert!(
            rt.handle
                .suggest_links("Supper near heartland mall".to_string(), String::new())
                .is_empty()
        );

        assert!(
            rt.handle
                .add_alias("love:kovan".to_string(), "heartland mall".to_string())
        );
        let hits = rt
            .handle
            .suggest_links("Supper near heartland mall".to_string(), String::new());
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].node_id, "love:kovan");

        assert!(rt.handle.rename_alias(
            "love:kovan".to_string(),
            "heartland mall".to_string(),
            "Kovan MRT".to_string()
        ));
        assert!(
            rt.handle
                .suggest_links("Supper near heartland mall".to_string(), String::new())
                .is_empty()
        );
        assert_eq!(
            rt.handle
                .suggest_links("Met at Kovan MRT".to_string(), String::new())
                .len(),
            1
        );

        let exported = rt.handle.export_pack_toml().expect("export should succeed");
        assert!(exported.contains("Kovan MRT"));

        let incoming = r#"
id = "backup"

[[nodes]]
id = "love:kovan"
title = "Kovan"
aliases = ["Kovan MRT", "supper spot"]
summary = "First dinner"

[[nodes]]
id = "love:touch"
title = "TOUCH Marriage Prep"
aliases = ["TOUCH"]
summary = "Course"
"#;
        let summary = rt
            .handle
            .import_pack_toml(incoming.to_string())
            .expect("import should succeed");
        assert_eq!(
            summary,
            ImportSummary {
                nodes_added: 1,
                aliases_added: 2,
            }
        );
        assert_eq!(rt.handle.list_nodes().len(), 2);

        assert_eq!(
            rt.handle
                .suggest_links("Meet at our supper spot".to_string(), String::new())
                .len(),
            1
        );
        assert!(
            rt.handle
                .remove_alias("love:kovan".to_string(), "supper spot".to_string())
        );
        assert!(
            rt.handle
                .suggest_links("Meet at our supper spot".to_string(), String::new())
                .is_empty()
        );
    }

    #[test]
    fn worker_imports_zip_bytes_and_prepends_posts_to_feed() {
        use std::io::{Cursor, Write};
        use zip::CompressionMethod;
        use zip::write::SimpleFileOptions;

        let rt = ClientRuntime::start(Pack {
            id: "personal".to_string(),
            scope: None,
            nodes: Vec::new(),
            edges: Vec::new(),
        });

        rt.handle
            .create_post(MemoryPost {
                id: "existing-1".to_string(),
                text: "Existing memory".to_string(),
                media: Vec::new(),
                date_label: None,
                place_label: None,
                visibility: Visibility::Private,
                linked_nodes: Vec::new(),
                edges: Vec::new(),
                ..Default::default()
            })
            .expect("existing post should be created");

        let mut buf = Cursor::new(Vec::new());
        {
            let mut writer = zip::ZipWriter::new(&mut buf);
            let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            writer
                .start_file("Takeout/Google Photos/dinner.jpg", opts)
                .unwrap();
            writer.write_all(b"img").unwrap();
            writer
                .start_file(
                    "Takeout/Google Photos/dinner.jpg.supplemental-metadata.json",
                    opts,
                )
                .unwrap();
            writer
                .write_all(
                    br#"{
                        "title": "dinner.jpg",
                        "description": "Imported Kovan dinner",
                        "photoTakenTime": { "formatted": "Nov 3, 2024, 7:30:00 PM UTC" }
                    }"#,
                )
                .unwrap();
            writer.finish().unwrap();
        }

        let imported = rt
            .handle
            .import_zip_bytes(buf.into_inner(), ImportSource::Auto)
            .expect("runtime zip import should succeed");
        assert_eq!(imported.len(), 1);
        assert_eq!(imported[0].post.text, "Imported Kovan dinner");

        let feed = rt.handle.list_posts();
        assert_eq!(feed.len(), 2);
        assert_eq!(feed[0].text, "Imported Kovan dinner");
        assert_eq!(feed[1].text, "Existing memory");
    }

    #[test]
    fn pack_file_persists_nodes_and_aliases_across_restarts() {
        let dir = std::env::temp_dir().join(format!(
            "kg_client_pack_persist_{}",
            std::process::id()
        ));
        let pack_path = dir.join("packs").join("personal.toml");
        let _ = fs::remove_dir_all(&dir);

        {
            let rt = ClientRuntime::start_with_pack_file(pack_path.clone());
            assert!(rt.handle.add_node(Node::new(
                "love:date-night".to_string(),
                "Date Night".to_string(),
                vec!["date-night".to_string()],
                String::new(),
            )));
            assert!(
                rt.handle
                    .add_alias("love:date-night".to_string(), "Friday Dinner".to_string())
            );
        }

        assert!(pack_path.exists());
        let rt2 = ClientRuntime::start_with_pack_file(pack_path.clone());
        let nodes = rt2.handle.list_nodes();
        assert_eq!(nodes.len(), 1);
        assert_eq!(nodes[0].id, "love:date-night");
        assert_eq!(nodes[0].aliases, vec!["date-night", "Friday Dinner"]);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn update_post_persists_nested_compound_nodes_and_edges() {
        let dir = std::env::temp_dir().join(format!(
            "kg_client_nested_compound_{}",
            std::process::id()
        ));
        let pack_path = dir.join("packs").join("personal.toml");
        let _ = fs::remove_dir_all(&dir);

        {
            let rt = ClientRuntime::start_with_pack_file(pack_path.clone());
            // 1. Seed base nodes & create initial post
            assert!(rt.handle.add_node(Node::new(
                "alice".to_string(),
                "Alice".to_string(),
                Vec::new(),
                String::new(),
            )));
            assert!(rt.handle.add_node(Node::new(
                "home".to_string(),
                "home".to_string(),
                Vec::new(),
                String::new(),
            )));
            assert!(rt.handle.add_node(Node::new(
                "yesterday".to_string(),
                "yesterday".to_string(),
                Vec::new(),
                String::new(),
            )));
            rt.handle.create_post(MemoryPost {
                id: "post-1".to_string(),
                text: "I went to Alice's home.".to_string(),
                media: Vec::new(),
                date_label: Some("2026-12-24".to_string()),
                place_label: None,
                visibility: Visibility::Private,
                linked_nodes: vec!["alice".to_string(), "home".to_string()],
                edges: Vec::new(),
                ..Default::default()
            });

            // 2. Confirm 1st-level belongs_to edge + materialize compound node + 2nd-level nested edge
            let belongs_edge = Edge {
                from: "home".to_string(),
                to: "alice".to_string(),
                kind: kg_core::model::EdgeKind::BelongsTo,
                modality: kg_core::model::Modality::Fact,
                note: None,
                citation: None,
            };
            assert!(rt.handle.add_edge(belongs_edge.clone()));

            let compound_title =
                kg_core::model::Compound::format_possessive("home", "Alice", None);
            assert_eq!(compound_title, "Alice's home");
            assert!(rt.handle.add_node(Node::new_compound(
                "alices-home".to_string(),
                compound_title,
                vec!["home".to_string(), "alice".to_string()],
                vec![belongs_edge.clone()],
                kg_core::model::CompoundKind::Possessive,
            )));

            let nested_edge = Edge {
                from: "alices-home".to_string(),
                to: "yesterday".to_string(),
                kind: kg_core::model::EdgeKind::RelatesTo,
                modality: kg_core::model::Modality::Past,
                note: Some("went".to_string()),
                citation: None,
            };
            assert!(rt.handle.add_edge(nested_edge.clone()));

            // 3. Update post text + compounding edges and assert they persist on the memory itself
            assert!(rt.handle.update_post_with_edges(
                "post-1".to_string(),
                "I went to Alice's home yesterday.".to_string(),
                Some(vec![belongs_edge, nested_edge]),
            ));
            let posts = rt.handle.list_posts();
            assert_eq!(posts.len(), 1);
            assert_eq!(posts[0].text, "I went to Alice's home yesterday.");
            assert_eq!(posts[0].edges.len(), 2);
        }

        // 4. Reload from personal.toml + memories dir and assert compound node + memory edges survived
        let rt2 = ClientRuntime::start_with_pack_file(pack_path.clone());
        let reloaded_posts = rt2.handle.list_posts();
        assert_eq!(reloaded_posts.len(), 1);
        assert_eq!(reloaded_posts[0].edges.len(), 2);
        let nodes = rt2.handle.list_nodes();
        let compound = nodes
            .iter()
            .find(|n| n.id == "alices-home")
            .expect("compound node should persist in personal.toml");
        assert_eq!(compound.title, "Alice's home");
        assert_eq!(compound.category, kg_core::model::NodeCategory::Compound);
        assert!(compound.is_compound());
        let meta = compound.compound.as_ref().expect("compound metadata");
        assert_eq!(meta.parts, vec!["home", "alice"]);
        assert_eq!(meta.edges.len(), 1);

        let _ = fs::remove_dir_all(&dir);
    }
}
