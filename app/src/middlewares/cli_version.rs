//! The CLI version floor and the server version header.

use axum::{
  extract::Request,
  http::HeaderValue,
  middleware::Next,
  response::{IntoResponse, Response},
};

use crate::{
  constants::{
    api,
    client::{MIN_CLI_VERSION, VERSION_HEADER},
  },
  services::client_version::require_cli,
};

/// Refuse a CLI older than [`MIN_CLI_VERSION`] before auth runs, and name
/// the server's version on every API response. Health always answers, so
/// any CLI can still connect and learn the version.
pub async fn check(
  request: Request,
  next: Next,
) -> Response {
  let path = request.uri().path();
  let is_api = path.starts_with(api::PREFIX);
  let refusal = (is_api && path != api::health::ROOT)
    .then(|| require_cli(request.headers(), MIN_CLI_VERSION).err())
    .flatten();
  let mut response = match refusal {
    Some(error) => error.into_response(),
    None => next.run(request).await,
  };
  if is_api {
    response.headers_mut().insert(
      VERSION_HEADER,
      HeaderValue::from_static(env!("CARGO_PKG_VERSION")),
    );
  }
  response
}
