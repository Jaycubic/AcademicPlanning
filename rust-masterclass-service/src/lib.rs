// rust-masterclass-service/src/lib.rs
// Re-exports shared modules so both binaries can use them as a library.
//
// Usage from worker binary:
//   use rust_masterclass_service::{config, db};

pub mod cache;
pub mod config;
pub mod db;
pub mod models;
pub mod quality;
pub mod ocr;
pub mod utr_classifier;
pub mod drive;
