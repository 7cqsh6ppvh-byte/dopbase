//! How the CLI and the server tell each other their versions.

/// Sent on every CLI request, such as `dopbase/0.2.0`. CLIs before 0.2.0
/// send no User-Agent at all.
pub const USER_AGENT: &str = concat!("dopbase/", env!("CARGO_PKG_VERSION"));
