// rust-planning-service/src/handlers/mod.rs
// HTTP route handlers module root.

pub mod health;
pub mod sectioning;
pub mod sectioning_plan;
#[cfg(feature = "database")]
pub mod validate;
