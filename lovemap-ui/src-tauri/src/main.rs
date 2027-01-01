#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use kg_client::capture::{LinkSuggestion, MemoryPost};
use kg_client::import::{ImportSource, ImportedMemory};
use kg_client::picture;
use kg_client::runtime::{ClientHandle, ClientRuntime, CustomConnector, ImportSummary};
use kg_core::model::{Edge, EdgeKind, Node, NodeCategory, PictureAddress};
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
fn add_node(state: State<'_, AppState>, node: Node) -> bool {
    state.client.add_node(node)
}

#[tauri::command]
fn update_node(state: State<'_, AppState>, node_id: String, title: String, summary: String) -> bool {
    state.client.update_node(node_id, title, summary)
}

#[tauri::command]
fn remove_node(state: State<'_, AppState>, node_id: String) -> bool {
    state.client.remove_node(node_id)
}

#[tauri::command]
fn set_node_category(state: State<'_, AppState>, node_id: String, category: NodeCategory) -> bool {
    state.client.set_node_category(node_id, category)
}

#[tauri::command]
fn add_edge(state: State<'_, AppState>, edge: Edge) -> bool {
    state.client.add_edge(edge)
}

#[tauri::command]
fn remove_edge(state: State<'_, AppState>, edge: Edge) -> bool {
    state.client.remove_edge(edge)
}

#[tauri::command]
fn promote_edges_to_standard(state: State<'_, AppState>, edges: Vec<Edge>) -> usize {
    state.client.promote_edges_to_standard(edges)
}

#[tauri::command]
fn promote_node_to_standard(state: State<'_, AppState>, node: Node) -> bool {
    state.client.promote_node_to_standard(node)
}

#[tauri::command]
fn list_standard_node_ids(state: State<'_, AppState>) -> Vec<String> {
    state.client.list_standard_node_ids()
}

#[tauri::command]
fn remove_node_from_standard(state: State<'_, AppState>, node_id: String) -> bool {
    state.client.remove_node_from_standard(node_id)
}

#[tauri::command]
fn list_standard_edges(state: State<'_, AppState>) -> Vec<Edge> {
    state.client.list_standard_edges()
}

#[tauri::command]
fn update_standard_edge(state: State<'_, AppState>, old_edge: Edge, new_edge: Edge) -> bool {
    state.client.update_standard_edge(old_edge, new_edge)
}

#[tauri::command]
fn remove_standard_edge(state: State<'_, AppState>, edge: Edge) -> bool {
    state.client.remove_standard_edge(edge)
}

#[tauri::command]
fn list_common_words(state: State<'_, AppState>) -> Vec<String> {
    state.client.list_common_words()
}

#[tauri::command]
fn add_common_word(state: State<'_, AppState>, word: String) -> bool {
    state.client.add_common_word(word)
}

#[tauri::command]
fn rename_common_word(state: State<'_, AppState>, old_word: String, new_word: String) -> bool {
    state.client.rename_common_word(old_word, new_word)
}

#[tauri::command]
fn remove_common_word(state: State<'_, AppState>, word: String) -> bool {
    state.client.remove_common_word(word)
}

#[tauri::command]
fn list_custom_connectors(state: State<'_, AppState>) -> Vec<CustomConnector> {
    state.client.list_custom_connectors()
}

#[tauri::command]
fn add_custom_connector(state: State<'_, AppState>, phrase: String, kind: EdgeKind) -> bool {
    state.client.add_custom_connector(phrase, kind)
}

#[tauri::command]
fn update_custom_connector(
    state: State<'_, AppState>,
    old_phrase: String,
    new_phrase: String,
    kind: EdgeKind,
) -> bool {
    state
        .client
        .update_custom_connector(old_phrase, new_phrase, kind)
}

#[tauri::command]
fn remove_custom_connector(state: State<'_, AppState>, phrase: String) -> bool {
    state.client.remove_custom_connector(phrase)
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

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<usize> {
    let mut count = 0usize;
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)?.flatten() {
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if from.is_dir() {
            count += copy_dir_recursive(&from, &to)?;
        } else if from.is_file() {
            std::fs::copy(&from, &to)?;
            count += 1;
        }
    }
    Ok(count)
}

#[tauri::command]
fn save_personal_photo(key: String, data_url: Option<String>) -> Result<bool, String> {
    let pack_path = resolve_personal_pack_path();
    let photos_dir = pack_path
        .parent()
        .ok_or_else(|| "cannot resolve packs directory".to_string())?
        .join("personal")
        .join("photos");
    std::fs::create_dir_all(&photos_dir).map_err(|e| e.to_string())?;
    let index_path = photos_dir.join("photos.json");
    let mut map: BTreeMap<String, String> = std::fs::read_to_string(&index_path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    match data_url {
        Some(url) if !url.trim().is_empty() => {
            map.insert(key, url);
        }
        _ => {
            map.remove(&key);
        }
    }
    let rendered = serde_json::to_string_pretty(&map).map_err(|e| e.to_string())?;
    std::fs::write(index_path, rendered).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn load_personal_photos() -> Result<BTreeMap<String, String>, String> {
    let pack_path = resolve_personal_pack_path();
    let index_path = pack_path
        .parent()
        .ok_or_else(|| "cannot resolve packs directory".to_string())?
        .join("personal")
        .join("photos")
        .join("photos.json");
    let map: BTreeMap<String, String> = std::fs::read_to_string(&index_path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    Ok(map)
}

#[tauri::command]
fn save_personal_places(places_json: String) -> Result<bool, String> {
    let pack_path = resolve_personal_pack_path();
    let personal_dir = pack_path
        .parent()
        .ok_or_else(|| "cannot resolve packs directory".to_string())?
        .join("personal");
    std::fs::create_dir_all(&personal_dir).map_err(|e| e.to_string())?;
    std::fs::write(personal_dir.join("places.json"), places_json).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn load_personal_places() -> Result<Option<String>, String> {
    let pack_path = resolve_personal_pack_path();
    let path = pack_path
        .parent()
        .ok_or_else(|| "cannot resolve packs directory".to_string())?
        .join("personal")
        .join("places.json");
    Ok(std::fs::read_to_string(path).ok())
}

fn copy_pack_files_to_dir(target_dir: &Path) -> Result<usize, String> {
    let pack_path = resolve_personal_pack_path();
    let src_dir = pack_path
        .parent()
        .ok_or_else(|| "cannot resolve packs directory".to_string())?;
    std::fs::create_dir_all(target_dir).map_err(|e| e.to_string())?;
    let files = [
        "personal.toml",
        "standard.toml",
        "predicates_en.toml",
        "common_words.toml",
    ];
    let mut copied = 0usize;
    for name in files {
        let src = src_dir.join(name);
        if src.exists() {
            std::fs::copy(&src, target_dir.join(name)).map_err(|e| e.to_string())?;
            copied += 1;
        }
    }
    let personal_dir = src_dir.join("personal");
    if personal_dir.is_dir() {
        copied += copy_dir_recursive(&personal_dir, &target_dir.join("personal"))
            .map_err(|e| e.to_string())?;
    }
    Ok(copied)
}

#[tauri::command]
fn sync_export_folder(dest_dir: String) -> Result<usize, String> {
    let trimmed = dest_dir.trim();
    if trimmed.is_empty() {
        return Ok(0);
    }
    copy_pack_files_to_dir(Path::new(trimmed))
}

#[tauri::command]
fn export_pack_folder(last_dir: Option<String>) -> Result<Option<String>, String> {
    let mut dialog = rfd::FileDialog::new().set_title("Choose Love Map Export Folder");
    if let Some(dir) = last_dir
        && !dir.trim().is_empty()
    {
        let p = PathBuf::from(dir.trim());
        if p.exists() {
            dialog = dialog.set_directory(p);
        }
    }
    let Some(target_dir) = dialog.pick_folder() else {
        return Ok(None);
    };
    let copied = copy_pack_files_to_dir(&target_dir)?;
    Ok(Some(format!(
        "{}|Exported {copied} file(s) to {}",
        target_dir.display(),
        target_dir.display()
    )))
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
fn update_post(
    state: State<'_, AppState>,
    post_id: String,
    text: String,
    edges: Option<Vec<Edge>>,
) -> bool {
    state.client.update_post_with_edges(post_id, text, edges)
}

#[tauri::command]
fn delete_post(state: State<'_, AppState>, post_id: String, edges_to_remove: Vec<Edge>) -> bool {
    state.client.delete_post(post_id, edges_to_remove)
}

fn zip_dir_recursive(
    root: &Path,
    current: &Path,
    zip: &mut zip::ZipWriter<std::fs::File>,
    opts: zip::write::SimpleFileOptions,
) -> Result<usize, String> {
    let mut count = 0usize;
    let Ok(entries) = std::fs::read_dir(current) else {
        return Ok(0);
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            count += zip_dir_recursive(root, &path, zip, opts)?;
        } else if path.is_file() {
            let rel = path
                .strip_prefix(root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            let bytes = std::fs::read(&path).map_err(|e| format!("failed to read {}: {e}", path.display()))?;
            zip.start_file(&rel, opts).map_err(|e| e.to_string())?;
            std::io::Write::write_all(zip, &bytes).map_err(|e| e.to_string())?;
            count += 1;
        }
    }
    Ok(count)
}

fn reveal_in_file_manager(path: &Path) {
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer")
            .arg(format!("/select,{}", path.display()))
            .spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open")
            .arg("-R")
            .arg(path)
            .spawn();
    }
    #[cfg(target_os = "linux")]
    {
        let dir = path.parent().unwrap_or(path);
        let _ = std::process::Command::new("xdg-open").arg(dir).spawn();
    }
}

#[tauri::command]
fn export_private_zip_for_drive(
    last_dir: Option<String>,
    drive_url: Option<String>,
) -> Result<Option<String>, String> {
    let mut dialog = rfd::FileDialog::new()
        .set_title("Save Private Love Map Backup (.zip) for Google Drive")
        .set_file_name("lovemap-private-backup.zip")
        .add_filter("ZIP archive", &["zip"]);
    if let Some(dir) = last_dir
        && !dir.trim().is_empty()
    {
        let p = PathBuf::from(dir.trim());
        if p.exists() {
            dialog = dialog.set_directory(p);
        }
    }
    let Some(zip_path) = dialog.save_file() else {
        return Ok(None);
    };

    let personal_toml = resolve_personal_pack_path();
    let packs_dir = personal_toml
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));
    let file = std::fs::File::create(&zip_path)
        .map_err(|e| format!("failed to create {}: {e}", zip_path.display()))?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);

    let mut count = 0usize;
    if personal_toml.is_file() {
        let bytes = std::fs::read(&personal_toml).map_err(|e| e.to_string())?;
        zip.start_file("personal.toml", opts).map_err(|e| e.to_string())?;
        std::io::Write::write_all(&mut zip, &bytes).map_err(|e| e.to_string())?;
        count += 1;
    }
    let personal_dir = packs_dir.join("personal");
    if personal_dir.is_dir() {
        count += zip_dir_recursive(&packs_dir, &personal_dir, &mut zip, opts)?;
    }
    zip.finish().map_err(|e| e.to_string())?;

    let target_url = drive_url
        .map(|u| u.trim().to_string())
        .filter(|u| u.starts_with("https://") || u.starts_with("http://"))
        .unwrap_or_else(|| "https://drive.google.com/drive/my-drive".to_string());
    reveal_in_file_manager(&zip_path);
    let _ = open_external_url(target_url);
    Ok(Some(format!(
        "Saved {count} private file(s) to {} — opened folder & Google Drive",
        zip_path.display()
    )))
}

#[tauri::command]
fn import_private_zip_from_drive(
    state: State<'_, AppState>,
    last_dir: Option<String>,
    drive_url: Option<String>,
) -> Result<Option<String>, String> {
    if let Some(url) = drive_url
        .map(|u| u.trim().to_string())
        .filter(|u| u.starts_with("https://") || u.starts_with("http://"))
    {
        let _ = open_external_url(url);
    }

    let mut dialog = rfd::FileDialog::new()
        .set_title("Select Private Love Map Backup (.zip) to Import")
        .add_filter("ZIP archive", &["zip"]);
    if let Some(dir) = last_dir
        && !dir.trim().is_empty()
    {
        let p = PathBuf::from(dir.trim());
        if p.exists() {
            dialog = dialog.set_directory(p);
        }
    }
    let Some(zip_path) = dialog.pick_file() else {
        return Ok(None);
    };

    let personal_toml = resolve_personal_pack_path();
    let packs_dir = personal_toml
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));

    let file = std::fs::File::open(&zip_path)
        .map_err(|e| format!("failed to open {}: {e}", zip_path.display()))?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| format!("invalid zip archive: {e}"))?;

    let mut extracted = 0usize;
    let mut imported_nodes = 0usize;
    let mut imported_aliases = 0usize;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel_path) = entry.enclosed_name() else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        let dest = packs_dir.join(&rel_path);
        if let Some(parent) = dest.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let mut bytes = Vec::new();
        std::io::Read::read_to_end(&mut entry, &mut bytes).map_err(|e| e.to_string())?;
        std::fs::write(&dest, &bytes)
            .map_err(|e| format!("failed to write {}: {e}", dest.display()))?;
        extracted += 1;

        if rel_path.file_name().and_then(|n| n.to_str()) == Some("personal.toml")
            && let Ok(toml_str) = String::from_utf8(bytes)
            && let Ok(summary) = state.client.import_pack_toml(toml_str)
        {
            imported_nodes += summary.nodes_added;
            imported_aliases += summary.aliases_added;
        }
    }

    Ok(Some(format!(
        "Imported {extracted} file(s) from {} (+{imported_nodes} nodes, +{imported_aliases} aliases)",
        zip_path.display()
    )))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("Only http:// and https:// URLs can be opened".to_string());
    }
    #[cfg(target_os = "linux")]
    let status = std::process::Command::new("gio")
        .args(["open", trimmed])
        .spawn()
        .or_else(|_| std::process::Command::new("xdg-open").arg(trimmed).spawn());
    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(trimmed).spawn();
    #[cfg(target_os = "windows")]
    let status = std::process::Command::new("cmd")
        .args(["/C", "start", "", trimmed])
        .spawn();
    status
        .map(|_| ())
        .map_err(|e| format!("failed to open URL: {e}"))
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

fn resolve_personal_pack_path() -> PathBuf {
    if let Ok(explicit) = std::env::var("LOVEMAP_PACK_PATH") {
        let path = PathBuf::from(explicit);
        if !path.as_os_str().is_empty() {
            return path;
        }
    }
    let candidates = [
        PathBuf::from("packs/personal.toml"),
        PathBuf::from("prose-kg/packs/personal.toml"),
        PathBuf::from("../prose-kg/packs/personal.toml"),
        PathBuf::from("../../prose-kg/packs/personal.toml"),
    ];
    for candidate in &candidates {
        if candidate.exists() {
            return candidate.clone();
        }
    }
    PathBuf::from("packs/personal.toml")
}

fn main() {
    let runtime = ClientRuntime::start_with_pack_file(resolve_personal_pack_path());

    tauri::Builder::default()
        .manage(AppState {
            client: runtime.handle.clone(),
        })
        .invoke_handler(tauri::generate_handler![
            suggest_links,
            list_nodes,
            add_node,
            update_node,
            remove_node,
            set_node_category,
            add_edge,
            remove_edge,
            promote_edges_to_standard,
            promote_node_to_standard,
            list_standard_node_ids,
            remove_node_from_standard,
            list_standard_edges,
            update_standard_edge,
            remove_standard_edge,
            list_common_words,
            add_common_word,
            rename_common_word,
            remove_common_word,
            list_custom_connectors,
            add_custom_connector,
            update_custom_connector,
            remove_custom_connector,
            add_alias,
            remove_alias,
            rename_alias,
            export_pack_toml,
            export_pack_folder,
            export_private_zip_for_drive,
            import_private_zip_from_drive,
            sync_export_folder,
            save_personal_photo,
            load_personal_photos,
            save_personal_places,
            load_personal_places,
            import_pack_toml,
            import_zip_bytes,
            create_post,
            update_post,
            delete_post,
            list_posts,
            open_external_url,
            load_picture_blob,
            save_local_picture,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Love Map Tauri application");
}
