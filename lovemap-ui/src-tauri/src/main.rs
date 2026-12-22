#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::Path;

use kg_client::capture::{LinkSuggestion, MemoryPost};
use kg_client::import::{ImportSource, ImportedMemory};
use kg_client::picture;
use kg_client::runtime::{ClientHandle, ClientRuntime, ImportSummary};
use kg_core::model::{Node, Pack, PictureAddress};
use tauri::State;

struct AppState {
    client: ClientHandle,
}

#[tauri::command]
fn suggest_links(state: State<'_, AppState>, post_text: String, query: String) -> Vec<LinkSuggestion> {
    state.client.suggest_links(post_text, query)
}

#[tauri::command]
fn list_nodes(state: State<'_, AppState>) -> Vec<Node> {
    state.client.list_nodes()
}

#[tauri::command]
fn add_alias(state: State<'_, AppState>, node_id: String, alias: String) -> bool {
    state.client.add_alias(node_id, alias)
}

#[tauri::command]
fn remove_alias(state: State<'_, AppState>, node_id: String, alias: String) -> bool {
    state.client.remove_alias(node_id, alias)
}

#[tauri::command]
fn rename_alias(
    state: State<'_, AppState>,
    node_id: String,
    old_alias: String,
    new_alias: String,
) -> bool {
    state.client.rename_alias(node_id, old_alias, new_alias)
}

#[tauri::command]
fn export_pack_toml(state: State<'_, AppState>) -> Result<String, String> {
    state.client.export_pack_toml()
}

#[tauri::command]
fn import_pack_toml(state: State<'_, AppState>, toml: String) -> Result<ImportSummary, String> {
    state.client.import_pack_toml(toml)
}

#[tauri::command]
fn import_zip_bytes(
    state: State<'_, AppState>,
    bytes: Vec<u8>,
    source: Option<ImportSource>,
) -> Result<Vec<ImportedMemory>, String> {
    state
        .client
        .import_zip_bytes(bytes, source.unwrap_or(ImportSource::Auto))
}

#[tauri::command]
fn create_post(state: State<'_, AppState>, post: MemoryPost) -> Option<MemoryPost> {
    state.client.create_post(post)
}

#[tauri::command]
fn list_posts(state: State<'_, AppState>) -> Vec<MemoryPost> {
    state.client.list_posts()
}

#[tauri::command]
fn load_picture_blob(address: PictureAddress) -> Result<Vec<u8>, String> {
    picture::load_picture_blob(&address).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_local_picture(path: String, blob: Vec<u8>) -> Result<PictureAddress, String> {
    picture::save_local_picture(Path::new(&path), &blob).map_err(|e| e.to_string())
}

fn main() {
    let runtime = ClientRuntime::start(Pack {
        id: "personal".to_string(),
        scope: None,
        nodes: Vec::new(),
        edges: Vec::new(),
    });

    tauri::Builder::default()
        .manage(AppState {
            client: runtime.handle.clone(),
        })
        .invoke_handler(tauri::generate_handler![
            suggest_links,
            list_nodes,
            add_alias,
            remove_alias,
            rename_alias,
            export_pack_toml,
            import_pack_toml,
            import_zip_bytes,
            create_post,
            list_posts,
            load_picture_blob,
            save_local_picture,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Love Map Tauri application");
}
