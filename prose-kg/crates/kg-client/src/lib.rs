/// ADR-15 social-feed memory capture & deterministic 3-slot link suggestions.
pub mod capture;
/// Offline ZIP import adapters for Google Takeout and Meta exports (refs #13).
pub mod import;
/// Platform adapters converting `kg_core::model::PictureAddress` to/from raw bytes.
pub mod picture;
/// ADR-17 three-thread hexagonal client-server runtime (LSP backend, worker, UI port).
pub mod runtime;
