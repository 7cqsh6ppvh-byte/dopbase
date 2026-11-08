//! AI agents. The rules for who may see and change an account are shared
//! with people, so this asks the users service with the agent kind and
//! shapes the answer as an agent.

use super::model::*;
use crate::{
  http::HttpError,
  models::{AdminRole, AuthIdentity},
  modules::{
    accounts::Kind,
    users::{
      model::{CreateUserRequest, UpdateUserRequest, UserStatus},
      service as accounts,
    },
  },
  state::AppState,
};
use axum::http::HeaderMap;

pub async fn list(
  state: &AppState,
  identity: &AuthIdentity,
) -> Result<Vec<AgentResponse>, HttpError> {
  Ok(
    accounts::list(state, identity, Kind::Agent)
      .await?
      .into_iter()
      .map(AgentResponse::from)
      .collect(),
  )
}

pub async fn get(
  state: &AppState,
  identity: &AuthIdentity,
  id: &str,
) -> Result<AgentResponse, HttpError> {
  Ok(
    accounts::get(state, identity, id, Kind::Agent)
      .await?
      .into(),
  )
}

pub async fn create(
  state: &AppState,
  identity: &AuthIdentity,
  headers: &HeaderMap,
  request: CreateAgentRequest,
) -> Result<AgentResponse, HttpError> {
  let role = request.role_id.is_none().then_some(AdminRole::AiAgent);
  let request = CreateUserRequest {
    email: request.name,
    password: None,
    role_id: request.role_id,
    role,
    owner_id: request.owner_id,
  };
  Ok(
    accounts::create(state, identity, headers, request, Kind::Agent)
      .await?
      .into(),
  )
}

pub async fn update(
  state: &AppState,
  identity: &AuthIdentity,
  headers: &HeaderMap,
  id: &str,
  request: UpdateAgentRequest,
) -> Result<AgentResponse, HttpError> {
  let request = UpdateUserRequest {
    email: request.name,
    password: None,
    role: None,
    role_id: request.role_id,
    owner_id: request.owner_id,
  };
  Ok(
    accounts::update(state, identity, headers, id, request, Kind::Agent)
      .await?
      .into(),
  )
}

pub async fn delete(
  state: &AppState,
  identity: &AuthIdentity,
  headers: &HeaderMap,
  id: &str,
) -> Result<(), HttpError> {
  accounts::delete(state, identity, headers, id, Kind::Agent).await
}

pub async fn set_status(
  state: &AppState,
  identity: &AuthIdentity,
  headers: &HeaderMap,
  id: &str,
  status: UserStatus,
) -> Result<AgentResponse, HttpError> {
  Ok(
    accounts::set_status(state, identity, headers, id, status, Kind::Agent)
      .await?
      .into(),
  )
}
