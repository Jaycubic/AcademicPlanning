// rust-planning-service/src/lib.rs
// Library export for rust-planning-service, enabling integration tests and engine reuse.

#[cfg(feature = "database")]
pub mod apply;
pub mod auth;
pub mod config;
pub mod contract;
#[cfg(feature = "database")]
pub mod db;
pub mod dto;
pub mod engine;
pub mod errors;
pub mod handlers;
#[cfg(feature = "database")]
pub mod validate;
