use std::collections::BTreeSet;
use std::fmt;
use std::io::{self, Cursor, Read};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use zip::ZipArchive;

use crate::capture::{MemoryPost, Visibility};

const MEDIA_EXTENSIONS: &[&str] = &[
    ".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic", ".heif", ".bmp", ".avif", ".tif", ".tiff",
    ".mp4", ".mov", ".m4v",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImportSource {
    GoogleTakeout,
    MetaExport,
    #[default]
    Auto,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImportedMemory {
    pub post: MemoryPost,
    #[serde(default)]
    pub picture_path: Option<String>,
    #[serde(default)]
    pub taken_at: Option<String>,
    #[serde(default)]
    pub location: Option<String>,
}

#[derive(Debug)]
pub enum ImportError {
    Zip(zip::result::ZipError),
    Io(io::Error),
    Json {
        path: String,
        source: serde_json::Error,
    },
}

impl fmt::Display for ImportError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Zip(err) => write!(f, "ZIP archive error: {err}"),
            Self::Io(err) => write!(f, "ZIP I/O error: {err}"),
            Self::Json { path, source } => write!(f, "invalid JSON in {path}: {source}"),
        }
    }
}

impl std::error::Error for ImportError {}

impl From<zip::result::ZipError> for ImportError {
    fn from(err: zip::result::ZipError) -> Self {
        Self::Zip(err)
    }
}

impl From<io::Error> for ImportError {
    fn from(err: io::Error) -> Self {
        Self::Io(err)
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TakeoutSidecar {
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    photo_taken_time: Option<TakeoutTime>,
    #[serde(default)]
    creation_time: Option<TakeoutTime>,
    #[serde(default)]
    geo_data: Option<TakeoutGeo>,
    #[serde(default)]
    geo_data_exif: Option<TakeoutGeo>,
}

#[derive(Debug, Deserialize)]
struct TakeoutTime {
    #[serde(default)]
    timestamp: Option<Value>,
    #[serde(default)]
    formatted: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TakeoutGeo {
    #[serde(default)]
    latitude: Option<f64>,
    #[serde(default)]
    longitude: Option<f64>,
}

struct TakeoutCandidate {
    sidecar_path: String,
    sidecar: TakeoutSidecar,
}

struct MetaCandidate {
    text: String,
    media_uris: Vec<String>,
    taken_at: Option<String>,
    location: Option<String>,
}

/// Parses an offline export ZIP archive (Google Takeout and/or Meta Download Your Information)
/// into `ImportedMemory` records without touching the filesystem.
pub fn import_zip_bytes(
    bytes: &[u8],
    source: ImportSource,
) -> Result<Vec<ImportedMemory>, ImportError> {
    let mut archive = ZipArchive::new(Cursor::new(bytes))?;
    let mut all_paths: Vec<String> = Vec::new();
    let mut takeout_candidates: Vec<TakeoutCandidate> = Vec::new();
    let mut meta_candidates: Vec<MetaCandidate> = Vec::new();

    for index in 0..archive.len() {
        let mut entry = archive.by_index(index)?;
        if entry.is_dir() {
            continue;
        }
        let path = entry.name().to_string();
        if should_ignore_zip_path(&path) {
            continue;
        }

        all_paths.push(path.clone());

        if !has_extension_ignore_ascii_case(&path, ".json") {
            continue;
        }

        if is_takeout_sidecar_path(&path) {
            if matches!(source, ImportSource::GoogleTakeout | ImportSource::Auto) {
                let raw = read_entry_to_string(&mut entry)?;
                let sidecar: TakeoutSidecar =
                    serde_json::from_str(&raw).map_err(|err| ImportError::Json {
                        path: path.clone(),
                        source: err,
                    })?;
                takeout_candidates.push(TakeoutCandidate {
                    sidecar_path: path,
                    sidecar,
                });
            }
            continue;
        }

        if matches!(source, ImportSource::MetaExport | ImportSource::Auto) {
            let raw = read_entry_to_string(&mut entry)?;
            let value: Value = match serde_json::from_str(&raw) {
                Ok(val) => val,
                Err(err) => {
                    if is_known_meta_filename(&path) || source == ImportSource::MetaExport {
                        return Err(ImportError::Json { path, source: err });
                    }
                    continue;
                }
            };
            extract_meta_candidates(&path, &value, &mut meta_candidates);
        }
    }

    let mut memories = Vec::with_capacity(takeout_candidates.len() + meta_candidates.len());

    for (idx, candidate) in takeout_candidates.into_iter().enumerate() {
        memories.push(build_takeout_memory(idx, candidate, &all_paths));
    }

    for (idx, candidate) in meta_candidates.into_iter().enumerate() {
        memories.push(build_meta_memory(idx, candidate, &all_paths));
    }

    Ok(memories)
}

fn should_ignore_zip_path(path: &str) -> bool {
    let trimmed = path.trim_start_matches("./");
    if trimmed.is_empty() || trimmed.starts_with("__MACOSX/") {
        return true;
    }
    let file_name = trimmed.rsplit('/').next().unwrap_or(trimmed);
    file_name.starts_with("._")
}

fn read_entry_to_string<R: Read>(reader: &mut R) -> Result<String, io::Error> {
    let mut text = String::new();
    reader.read_to_string(&mut text)?;
    Ok(text)
}

fn has_extension_ignore_ascii_case(path: &str, ext: &str) -> bool {
    path.len() >= ext.len()
        && path[path.len() - ext.len()..].eq_ignore_ascii_case(ext)
}

fn looks_like_media_filename(name: &str) -> bool {
    MEDIA_EXTENSIONS
        .iter()
        .any(|ext| has_extension_ignore_ascii_case(name, ext))
}

fn strip_takeout_sidecar_suffix(path: &str) -> Option<&str> {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".supplemental-metadata.json") {
        let end = path.len() - ".supplemental-metadata.json".len();
        return Some(&path[..end]);
    }
    if lower.ends_with(".json") {
        let stem = &path[..path.len() - ".json".len()];
        if looks_like_media_filename(stem) {
            return Some(stem);
        }
    }
    None
}

fn is_takeout_sidecar_path(path: &str) -> bool {
    strip_takeout_sidecar_suffix(path).is_some()
}

fn is_known_meta_filename(path: &str) -> bool {
    let file_name = path
        .rsplit('/')
        .next()
        .unwrap_or(path)
        .to_ascii_lowercase();
    file_name.starts_with("posts_")
        || file_name.starts_with("your_posts")
        || file_name.starts_with("archived_posts")
        || file_name.starts_with("recently_deleted")
}

fn resolve_takeout_picture_path(
    sidecar_path: &str,
    title: Option<&str>,
    all_paths: &[String],
) -> Option<String> {
    if let Some(stem) = strip_takeout_sidecar_suffix(sidecar_path)
        && let Some(found) = find_path_in_archive(stem, all_paths)
    {
        return Some(found);
    }

    if let Some(title_str) = title.map(str::trim).filter(|t| !t.is_empty()) {
        let candidate = match sidecar_path.rsplit_once('/') {
            Some((dir, _)) => format!("{dir}/{title_str}"),
            None => title_str.to_string(),
        };
        if let Some(found) = find_path_in_archive(&candidate, all_paths) {
            return Some(found);
        }
    }

    None
}

fn find_path_in_archive(target: &str, all_paths: &[String]) -> Option<String> {
    if let Some(exact) = all_paths.iter().find(|p| p.as_str() == target) {
        return Some(exact.clone());
    }
    all_paths
        .iter()
        .find(|p| p.eq_ignore_ascii_case(target))
        .cloned()
}

fn resolve_meta_media_path(uri: &str, all_paths: &[String]) -> String {
    let normalized = uri.trim().trim_start_matches("./");
    if let Some(found) = find_path_in_archive(normalized, all_paths) {
        return found;
    }
    let suffix = format!("/{normalized}");
    if let Some(found) = all_paths
        .iter()
        .find(|p| p.ends_with(&suffix) || p.to_ascii_lowercase().ends_with(&suffix.to_ascii_lowercase()))
    {
        return found.clone();
    }
    normalized.to_string()
}

fn parse_takeout_time(time: &TakeoutTime) -> Option<String> {
    if let Some(formatted) = time.formatted.as_deref().map(str::trim)
        && !formatted.is_empty()
    {
        return Some(formatted.to_string());
    }
    time.timestamp.as_ref().and_then(format_timestamp_value)
}

fn format_timestamp_value(value: &Value) -> Option<String> {
    match value {
        Value::Number(num) => num.as_i64().and_then(format_unix_seconds_if_nonzero),
        Value::String(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() || trimmed == "0" {
                return None;
            }
            if let Ok(secs) = trimmed.parse::<i64>() {
                format_unix_seconds_if_nonzero(secs)
            } else {
                Some(trimmed.to_string())
            }
        }
        _ => None,
    }
}

fn format_unix_seconds_if_nonzero(secs: i64) -> Option<String> {
    if secs <= 0 {
        return None;
    }
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;
    let (year, month, day) = civil_from_days(days);
    Some(format!(
        "{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z"
    ))
}

/// Converts days since 1970-01-01 to proleptic Gregorian `(year, month, day)`.
fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    (year, m, d)
}

fn format_geo(geo: &TakeoutGeo) -> Option<String> {
    let (Some(lat), Some(lon)) = (geo.latitude, geo.longitude) else {
        return None;
    };
    if !lat.is_finite() || !lon.is_finite() {
        return None;
    }
    if lat.abs() < 1e-9 && lon.abs() < 1e-9 {
        return None;
    }
    Some(format!("{lat}, {lon}"))
}

fn build_takeout_memory(
    idx: usize,
    candidate: TakeoutCandidate,
    all_paths: &[String],
) -> ImportedMemory {
    let sidecar = candidate.sidecar;
    let picture_path = resolve_takeout_picture_path(
        &candidate.sidecar_path,
        sidecar.title.as_deref(),
        all_paths,
    );

    let title = sidecar.title.as_deref().map(str::trim).unwrap_or("");
    let description = sidecar.description.as_deref().map(str::trim).unwrap_or("");

    let text = if !description.is_empty() {
        if !title.is_empty() && !looks_like_media_filename(title) && title != description {
            format!("{title}\n{description}")
        } else {
            description.to_string()
        }
    } else if !title.is_empty() {
        title.to_string()
    } else if let Some(path) = picture_path.as_deref() {
        path.rsplit('/').next().unwrap_or(path).to_string()
    } else {
        candidate
            .sidecar_path
            .rsplit('/')
            .next()
            .unwrap_or("Imported photo")
            .to_string()
    };

    let taken_at = sidecar
        .photo_taken_time
        .as_ref()
        .and_then(parse_takeout_time)
        .or_else(|| sidecar.creation_time.as_ref().and_then(parse_takeout_time));

    let location = sidecar
        .geo_data
        .as_ref()
        .and_then(format_geo)
        .or_else(|| sidecar.geo_data_exif.as_ref().and_then(format_geo));

    let media = picture_path.iter().cloned().collect();

    ImportedMemory {
        post: MemoryPost {
            id: format!("import-takeout-{}", idx + 1),
            text,
            media,
            date_label: taken_at.clone(),
            place_label: location.clone(),
            visibility: Visibility::Private,
            linked_nodes: Vec::new(),
            edges: Vec::new(),
            ..Default::default()
        },
        picture_path,
        taken_at,
        location,
    }
}

fn extract_meta_candidates(path: &str, value: &Value, out: &mut Vec<MetaCandidate>) {
    let known_file = is_known_meta_filename(path);
    match value {
        Value::Array(items) => {
            if looks_like_meta_post_array(items, known_file) {
                for item in items {
                    if let Some(candidate) = parse_meta_post_object(item) {
                        out.push(candidate);
                    }
                }
            }
        }
        Value::Object(map) => {
            let preferred_keys = [
                "posts",
                "posts_v2",
                "your_posts",
                "status_updates_v2",
                "ig_other_media",
                "media",
            ];
            let mut handled = false;
            for key in preferred_keys {
                if let Some(Value::Array(items)) = map.get(key)
                    && looks_like_meta_post_array(items, known_file)
                {
                    for item in items {
                        if let Some(candidate) = parse_meta_post_object(item) {
                            out.push(candidate);
                        }
                    }
                    handled = true;
                }
            }
            if !handled {
                for val in map.values() {
                    if let Value::Array(items) = val
                        && looks_like_meta_post_array(items, known_file)
                    {
                        for item in items {
                            if let Some(candidate) = parse_meta_post_object(item) {
                                out.push(candidate);
                            }
                        }
                    }
                }
            }
        }
        _ => {}
    }
}

fn looks_like_meta_post_array(items: &[Value], known_file: bool) -> bool {
    items.iter().any(|item| {
        let Some(obj) = item.as_object() else {
            return false;
        };
        if obj.contains_key("photoTakenTime") || obj.contains_key("geoData") {
            return false;
        }
        let has_media = obj.get("media").is_some_and(Value::is_array);
        let has_caption = obj.contains_key("caption");
        let has_timestamp =
            obj.contains_key("timestamp") || obj.contains_key("creation_timestamp");
        let has_title = obj.contains_key("title");
        let has_fb_data = obj.get("data").is_some_and(Value::is_array);
        let has_attachments = obj.get("attachments").is_some_and(Value::is_array);

        if known_file {
            has_media || has_caption || has_timestamp || has_title || has_fb_data || has_attachments
        } else {
            has_media
                || has_caption
                || (has_title && has_timestamp)
                || (has_fb_data && has_timestamp)
        }
    })
}

fn push_unique_non_empty(parts: &mut Vec<String>, seen: &mut BTreeSet<String>, raw: Option<&str>) {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return;
    };
    if seen.insert(trimmed.to_string()) {
        parts.push(trimmed.to_string());
    }
}

fn parse_meta_post_object(value: &Value) -> Option<MetaCandidate> {
    let obj = value.as_object()?;

    let mut text_parts: Vec<String> = Vec::new();
    let mut seen_text: BTreeSet<String> = BTreeSet::new();
    let mut media_uris: Vec<String> = Vec::new();
    let mut seen_media: BTreeSet<String> = BTreeSet::new();
    let mut taken_at = obj
        .get("timestamp")
        .and_then(format_timestamp_value)
        .or_else(|| {
            obj.get("creation_timestamp")
                .and_then(format_timestamp_value)
        });
    let mut location = extract_meta_location(obj.get("location"));

    push_unique_non_empty(
        &mut text_parts,
        &mut seen_text,
        obj.get("caption").and_then(Value::as_str),
    );
    push_unique_non_empty(
        &mut text_parts,
        &mut seen_text,
        obj.get("text").and_then(Value::as_str),
    );

    if let Some(data_arr) = obj.get("data").and_then(Value::as_array) {
        for entry in data_arr {
            if let Some(post_str) = entry.get("post").and_then(Value::as_str) {
                push_unique_non_empty(&mut text_parts, &mut seen_text, Some(post_str));
            }
        }
    }

    push_unique_non_empty(
        &mut text_parts,
        &mut seen_text,
        obj.get("title").and_then(Value::as_str),
    );

    if let Some(media_arr) = obj.get("media").and_then(Value::as_array) {
        for item in media_arr {
            if let Some(uri) = item.as_str() {
                let trimmed = uri.trim();
                if !trimmed.is_empty() && seen_media.insert(trimmed.to_string()) {
                    media_uris.push(trimmed.to_string());
                }
                continue;
            }
            let Some(m) = item.as_object() else {
                continue;
            };
            if let Some(uri) = m.get("uri").and_then(Value::as_str).map(str::trim)
                && !uri.is_empty()
                && seen_media.insert(uri.to_string())
            {
                media_uris.push(uri.to_string());
            }
            if taken_at.is_none() {
                taken_at = m
                    .get("creation_timestamp")
                    .and_then(format_timestamp_value)
                    .or_else(|| m.get("timestamp").and_then(format_timestamp_value));
            }
            if location.is_none() {
                location = extract_exif_location(m);
            }
            push_unique_non_empty(
                &mut text_parts,
                &mut seen_text,
                m.get("caption").and_then(Value::as_str),
            );
            push_unique_non_empty(
                &mut text_parts,
                &mut seen_text,
                m.get("description").and_then(Value::as_str),
            );
            push_unique_non_empty(
                &mut text_parts,
                &mut seen_text,
                m.get("title").and_then(Value::as_str),
            );
        }
    }

    if let Some(attachments) = obj.get("attachments").and_then(Value::as_array) {
        for attachment in attachments {
            let Some(data_arr) = attachment.get("data").and_then(Value::as_array) else {
                continue;
            };
            for data_item in data_arr {
                if let Some(media) = data_item.get("media").and_then(Value::as_object) {
                    if let Some(uri) = media.get("uri").and_then(Value::as_str).map(str::trim)
                        && !uri.is_empty()
                        && seen_media.insert(uri.to_string())
                    {
                        media_uris.push(uri.to_string());
                    }
                    if taken_at.is_none() {
                        taken_at = media
                            .get("creation_timestamp")
                            .and_then(format_timestamp_value)
                            .or_else(|| media.get("timestamp").and_then(format_timestamp_value));
                    }
                    push_unique_non_empty(
                        &mut text_parts,
                        &mut seen_text,
                        media.get("description").and_then(Value::as_str),
                    );
                    push_unique_non_empty(
                        &mut text_parts,
                        &mut seen_text,
                        media.get("title").and_then(Value::as_str),
                    );
                }
                if location.is_none() {
                    location = extract_meta_location(data_item.get("place"));
                }
            }
        }
    }

    if text_parts.is_empty() && media_uris.is_empty() && taken_at.is_none() && location.is_none() {
        return None;
    }

    let text = if text_parts.is_empty() {
        media_uris
            .first()
            .map(|u| u.rsplit('/').next().unwrap_or(u).to_string())
            .unwrap_or_else(|| "Imported post".to_string())
    } else {
        text_parts.join("\n")
    };

    Some(MetaCandidate {
        text,
        media_uris,
        taken_at,
        location,
    })
}

fn extract_meta_location(value: Option<&Value>) -> Option<String> {
    let val = value?;
    if let Some(s) = val.as_str().map(str::trim).filter(|s| !s.is_empty()) {
        return Some(s.to_string());
    }
    let obj = val.as_object()?;
    if let Some(name) = obj.get("name").and_then(Value::as_str).map(str::trim)
        && !name.is_empty()
    {
        return Some(name.to_string());
    }
    let coord = obj.get("coordinate").unwrap_or(val);
    let lat = coord.get("latitude").and_then(Value::as_f64);
    let lon = coord.get("longitude").and_then(Value::as_f64);
    format_geo(&TakeoutGeo {
        latitude: lat,
        longitude: lon,
    })
}

fn extract_exif_location(media_obj: &serde_json::Map<String, Value>) -> Option<String> {
    let exif_arr = media_obj
        .get("media_metadata")
        .and_then(|mm| mm.get("photo_metadata"))
        .and_then(|pm| pm.get("exif_data"))
        .and_then(Value::as_array)?;
    for entry in exif_arr {
        let geo = TakeoutGeo {
            latitude: entry.get("latitude").and_then(Value::as_f64),
            longitude: entry.get("longitude").and_then(Value::as_f64),
        };
        if let Some(formatted) = format_geo(&geo) {
            return Some(formatted);
        }
    }
    None
}

fn build_meta_memory(
    idx: usize,
    candidate: MetaCandidate,
    all_paths: &[String],
) -> ImportedMemory {
    let media: Vec<String> = candidate
        .media_uris
        .into_iter()
        .map(|uri| resolve_meta_media_path(&uri, all_paths))
        .collect();
    let picture_path = media.first().cloned();

    ImportedMemory {
        post: MemoryPost {
            id: format!("import-meta-{}", idx + 1),
            text: candidate.text,
            media,
            date_label: candidate.taken_at.clone(),
            place_label: candidate.location.clone(),
            visibility: Visibility::Private,
            linked_nodes: Vec::new(),
            edges: Vec::new(),
            ..Default::default()
        },
        picture_path,
        taken_at: candidate.taken_at,
        location: candidate.location,
    }
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use zip::CompressionMethod;
    use zip::write::SimpleFileOptions;

    use super::*;

    fn build_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut writer = zip::ZipWriter::new(&mut buf);
            let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
            for (path, content) in entries {
                writer.start_file(*path, opts).expect("start_file");
                writer.write_all(content).expect("write_all");
            }
            writer.finish().expect("finish zip");
        }
        buf.into_inner()
    }

    #[test]
    fn imports_google_takeout_sidecars_and_skips_zero_coords() {
        let sidecar_kovan = br#"{
            "title": "IMG_20241103_193000.jpg",
            "description": "First dinner at Kovan after TOUCH",
            "photoTakenTime": {
                "timestamp": "1730633400",
                "formatted": "Nov 3, 2024, 11:30:00 AM UTC"
            },
            "geoData": {
                "latitude": 1.3602,
                "longitude": 103.8851
            }
        }"#;
        let sidecar_zero_geo = br#"{
            "title": "Kopi morning",
            "description": "",
            "photoTakenTime": {
                "timestamp": "1730719800"
            },
            "geoData": {
                "latitude": 0.0,
                "longitude": 0.0
            }
        }"#;

        let zip_bytes = build_zip(&[
            (
                "Takeout/Google Photos/Kovan/IMG_20241103_193000.jpg",
                b"fake-jpg-bytes",
            ),
            (
                "Takeout/Google Photos/Kovan/IMG_20241103_193000.jpg.supplemental-metadata.json",
                sidecar_kovan,
            ),
            ("Takeout/Google Photos/Kovan/kopi.png", b"fake-png-bytes"),
            ("Takeout/Google Photos/Kovan/kopi.png.json", sidecar_zero_geo),
        ]);

        let imported = import_zip_bytes(&zip_bytes, ImportSource::GoogleTakeout)
            .expect("google takeout import should succeed");
        assert_eq!(imported.len(), 2);

        let first = &imported[0];
        assert_eq!(first.post.text, "First dinner at Kovan after TOUCH");
        assert_eq!(first.post.visibility, Visibility::Private);
        assert_eq!(
            first.picture_path.as_deref(),
            Some("Takeout/Google Photos/Kovan/IMG_20241103_193000.jpg")
        );
        assert_eq!(
            first.post.media,
            vec!["Takeout/Google Photos/Kovan/IMG_20241103_193000.jpg"]
        );
        assert_eq!(
            first.taken_at.as_deref(),
            Some("Nov 3, 2024, 11:30:00 AM UTC")
        );
        assert_eq!(first.location.as_deref(), Some("1.3602, 103.8851"));
        assert_eq!(first.post.place_label.as_deref(), Some("1.3602, 103.8851"));

        let second = &imported[1];
        assert_eq!(second.post.text, "Kopi morning");
        assert_eq!(second.post.visibility, Visibility::Private);
        assert_eq!(
            second.picture_path.as_deref(),
            Some("Takeout/Google Photos/Kovan/kopi.png")
        );
        assert_eq!(second.taken_at.as_deref(), Some("2024-11-04T11:30:00Z"));
        assert_eq!(second.location, None);
        assert_eq!(second.post.place_label, None);
    }

    #[test]
    fn imports_meta_instagram_and_facebook_json_exports() {
        let ig_posts = br#"[
            {
                "media": [
                    {
                        "uri": "media/posts/202411/dinner.jpg",
                        "creation_timestamp": 1730633400,
                        "title": "Dinner at Kovan!",
                        "media_metadata": {
                            "photo_metadata": {
                                "exif_data": [
                                    { "latitude": 1.3602, "longitude": 103.8851 }
                                ]
                            }
                        }
                    }
                ],
                "title": "Dinner at Kovan!",
                "creation_timestamp": 1730633400
            }
        ]"#;

        let fb_posts = br#"[
            {
                "timestamp": 1730719800,
                "data": [
                    { "post": "Weekend kopi walk" }
                ],
                "attachments": [
                    {
                        "data": [
                            {
                                "media": {
                                    "uri": "posts/media/walk.jpg",
                                    "creation_timestamp": 1730719800
                                },
                                "place": {
                                    "name": "Kovan MRT",
                                    "coordinate": { "latitude": 1.3602, "longitude": 103.8851 }
                                }
                            }
                        ]
                    }
                ]
            }
        ]"#;

        let zip_bytes = build_zip(&[
            ("your_instagram_activity/content/posts_1.json", ig_posts),
            ("media/posts/202411/dinner.jpg", b"ig-jpg"),
            ("your_facebook_activity/posts/your_posts_1.json", fb_posts),
            ("your_facebook_activity/posts/media/walk.jpg", b"fb-jpg"),
        ]);

        let imported = import_zip_bytes(&zip_bytes, ImportSource::MetaExport)
            .expect("meta export import should succeed");
        assert_eq!(imported.len(), 2);

        let ig = &imported[0];
        assert_eq!(ig.post.text, "Dinner at Kovan!");
        assert_eq!(ig.post.visibility, Visibility::Private);
        assert_eq!(
            ig.picture_path.as_deref(),
            Some("media/posts/202411/dinner.jpg")
        );
        assert_eq!(ig.taken_at.as_deref(), Some("2024-11-03T11:30:00Z"));
        assert_eq!(ig.location.as_deref(), Some("1.3602, 103.8851"));

        let fb = &imported[1];
        assert_eq!(fb.post.text, "Weekend kopi walk");
        assert_eq!(fb.post.visibility, Visibility::Private);
        assert_eq!(
            fb.picture_path.as_deref(),
            Some("your_facebook_activity/posts/media/walk.jpg")
        );
        assert_eq!(fb.taken_at.as_deref(), Some("2024-11-04T11:30:00Z"));
        assert_eq!(fb.location.as_deref(), Some("Kovan MRT"));
    }

    #[test]
    fn auto_detects_both_takeout_and_meta_in_single_pass() {
        let takeout = br#"{
            "title": "sunset.jpg",
            "description": "Evening walk",
            "photoTakenTime": { "formatted": "Nov 5, 2024, 6:00:00 PM UTC" },
            "geoData": { "latitude": 0.0, "longitude": 0.0 }
        }"#;
        let meta = br#"{
            "posts": [
                {
                    "caption": "Morning coffee",
                    "timestamp": 1730806200,
                    "media": [{ "uri": "photos/coffee.jpg" }]
                }
            ]
        }"#;

        let zip_bytes = build_zip(&[
            ("Takeout/Google Photos/sunset.jpg", b"sunset-bytes"),
            (
                "Takeout/Google Photos/sunset.jpg.supplemental-metadata.json",
                takeout,
            ),
            ("meta/custom_memories.json", meta),
            ("meta/photos/coffee.jpg", b"coffee-bytes"),
            ("README.txt", b"unrelated archive note"),
        ]);

        let imported = import_zip_bytes(&zip_bytes, ImportSource::Auto)
            .expect("auto import should handle mixed archives");
        assert_eq!(imported.len(), 2);
        assert!(imported.iter().all(|m| m.post.visibility == Visibility::Private));
        assert!(imported.iter().any(|m| m.post.text == "Evening walk"));
        assert!(
            imported
                .iter()
                .any(|m| m.post.text == "Morning coffee"
                    && m.picture_path.as_deref() == Some("meta/photos/coffee.jpg"))
        );
    }

    #[test]
    fn rejects_invalid_zip_bytes() {
        let err = import_zip_bytes(b"not-a-zip", ImportSource::Auto).unwrap_err();
        assert!(matches!(err, ImportError::Zip(_)));
    }
}
