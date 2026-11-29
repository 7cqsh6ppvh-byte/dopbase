//! Secret references: `${KEY}` and `${KEY:-fallback}` inside a value, filled
//! in from the other secrets of the same environment when values leave the
//! server for an app.
//!
//! Values are stored exactly as written. Nothing here runs on save or delete,
//! and it never fails: whatever can't be filled in goes out as written.
//!
//! - A reference is `${`, a key (a letter or `_`, then letters, digits or
//!   `_`, at most 128 bytes), then `}`. With `:-` after the key, the text up
//!   to the next `}` is the fallback. Anything else, such as `$KEY`,
//!   `${ KEY }` or `${env.KEY}`, is plain text.
//! - A key that exists is replaced by its final value. A missing key leaves
//!   the reference as written, or uses the fallback when there is one. An
//!   empty value also uses the fallback.
//! - File secrets are invisible: never scanned, never a target.
//! - Chains resolve to the end. A reference into a loop (two or more
//!   secrets that reach each other, or one that names itself) stays as
//!   written.
//! - Text a reference brings in is never scanned again.
//! - A secret whose final value would pass 64 KiB is delivered as written,
//!   and references to it stay as written. If the whole environment would
//!   pass the collection limit, every value goes out as written, so a run
//!   never fails on size because of references.

use std::collections::{HashMap, HashSet};

use crate::{
  constants::limits::MAX_SECRET_COLLECTION_BYTES, models::SecretInput,
  modules::secrets::repository::SecretRow, services::features::Feature, state::AppState,
};

/// The longest key a reference can name, the same limit stored keys have.
const MAX_KEY_BYTES: usize = 128;
/// The largest final value of one secret, the same limit stored values have.
pub const MAX_RESOLVED_VALUE_BYTES: usize = 64 * 1024;
/// The largest environment after resolving, counted as `dopbase run`
/// counts it: key bytes plus value bytes, file secrets included.
pub const MAX_RESOLVED_COLLECTION_BYTES: usize = MAX_SECRET_COLLECTION_BYTES;

/// One piece of a value: plain text, or a reference.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Part<'a> {
  Text(&'a str),
  Reference(Reference<'a>),
}

/// A `${KEY}` or `${KEY:-fallback}` found in a value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Reference<'a> {
  pub key: &'a str,
  pub fallback: Option<&'a str>,
  /// The reference exactly as written, from `$` to `}`.
  pub raw: &'a str,
}

/// Splits `value` into text and references. Joining the parts back gives
/// `value` again.
pub fn scan(value: &str) -> Vec<Part<'_>> {
  let mut parts = Vec::new();
  let mut text_start = 0;
  let mut cursor = 0;
  while let Some(offset) = value[cursor..].find("${") {
    let start = cursor + offset;
    match reference_at(value, start) {
      Some(reference) => {
        if text_start < start {
          parts.push(Part::Text(&value[text_start..start]));
        }
        let end = start + reference.raw.len();
        parts.push(Part::Reference(reference));
        text_start = end;
        cursor = end;
      }
      // `$` is one byte, so the next scan starts on a character boundary.
      None => cursor = start + 1,
    }
  }
  if text_start < value.len() {
    parts.push(Part::Text(&value[text_start..]));
  }
  parts
}

/// The reference starting at `start`, where `value` has `${`.
fn reference_at(
  value: &str,
  start: usize,
) -> Option<Reference<'_>> {
  let body = &value[start + 2..];
  let key_len = body
    .bytes()
    .take_while(|byte| byte.is_ascii_alphanumeric() || *byte == b'_')
    .count();
  // Only ASCII bytes were counted, so `key_len` is a character boundary.
  let key = &body[..key_len];
  if key.is_empty()
    || key_len > MAX_KEY_BYTES
    || key.as_bytes().first().is_some_and(u8::is_ascii_digit)
  {
    return None;
  }
  let rest = &body[key_len..];
  let (fallback, tail) = if rest.starts_with('}') {
    (None, 1)
  } else {
    let after = rest.strip_prefix(":-")?;
    let close = after.find('}')?;
    (Some(&after[..close]), 2 + close + 1)
  };
  let end = start + 2 + key_len + tail;
  Some(Reference {
    key,
    fallback,
    raw: &value[start..end],
  })
}

/// Fills in the references in `entries` when the server has them turned on.
/// `rows` are the stored rows the entries were decrypted from, which say
/// which secrets are files.
pub(crate) fn resolve_when_on(
  state: &AppState,
  entries: &mut [SecretInput],
  rows: &[SecretRow],
) {
  if !state.config.features.enabled(Feature::SecretReferences) {
    return;
  }
  let files: HashSet<&str> = rows
    .iter()
    .filter(|row| row.file.is_file())
    .map(|row| row.key.as_str())
    .collect();
  resolve(entries, &files);
}

/// Fills in the references in `entries`, all from one environment. `files`
/// names the file secrets, which are left alone and can't be named.
pub fn resolve(
  entries: &mut [SecretInput],
  files: &HashSet<&str>,
) {
  let Some(resolved) = resolved_values(entries, files) else {
    return;
  };
  for (entry, value) in entries.iter_mut().zip(resolved) {
    if let Some(value) = value {
      entry.value = value;
    }
  }
}

/// How a secret goes out after resolving.
#[derive(Clone, Copy)]
enum Outcome {
  /// Its final value has this many bytes.
  Resolved(usize),
  /// It goes out as written, and references to it stay as written.
  AsWritten,
}

/// The new value of each entry that changes, or `None` when nothing does or
/// the environment would grow past its limit.
fn resolved_values(
  entries: &[SecretInput],
  files: &HashSet<&str>,
) -> Option<Vec<Option<String>>> {
  let scanned: Vec<Vec<Part<'_>>> = entries
    .iter()
    .map(|entry| {
      if files.contains(entry.key.as_str()) {
        Vec::new()
      } else {
        scan(&entry.value)
      }
    })
    .collect();
  if !scanned
    .iter()
    .flatten()
    .any(|part| matches!(part, Part::Reference(_)))
  {
    return None;
  }

  let index: HashMap<&str, usize> = entries
    .iter()
    .enumerate()
    .filter(|(_, entry)| !files.contains(entry.key.as_str()))
    .map(|(position, entry)| (entry.key.as_str(), position))
    .collect();
  let target = |reference: &Reference<'_>| index.get(reference.key).copied();
  let edges: Vec<Vec<usize>> = scanned
    .iter()
    .map(|parts| {
      parts
        .iter()
        .filter_map(|part| match part {
          Part::Reference(reference) => target(reference),
          Part::Text(_) => None,
        })
        .collect()
    })
    .collect();

  // Components come out with everything they point at before them, so each
  // target is settled before the secrets that name it.
  let components = strongly_connected(&edges);
  let mut in_loop = vec![false; entries.len()];
  for component in &components {
    let looped = match component.as_slice() {
      [single] => edges[*single].contains(single),
      _ => true,
    };
    for member in component {
      in_loop[*member] = looped;
    }
  }

  let mut outcomes = vec![Outcome::AsWritten; entries.len()];
  for &node in components.iter().flatten() {
    let length = scanned[node].iter().fold(0_usize, |total, part| {
      let piece = match part {
        Part::Text(text) => text.len(),
        Part::Reference(reference) => match target(reference) {
          None => reference.fallback.map_or(reference.raw.len(), str::len),
          Some(other) if in_loop[other] => reference.raw.len(),
          Some(other) => match outcomes[other] {
            Outcome::AsWritten => reference.raw.len(),
            Outcome::Resolved(0) => reference.fallback.map_or(0, str::len),
            Outcome::Resolved(bytes) => bytes,
          },
        },
      };
      total.saturating_add(piece)
    });
    outcomes[node] = if length > MAX_RESOLVED_VALUE_BYTES {
      Outcome::AsWritten
    } else {
      Outcome::Resolved(length)
    };
  }

  let total = entries
    .iter()
    .zip(&outcomes)
    .fold(0_usize, |total, (entry, outcome)| {
      let value = match outcome {
        Outcome::Resolved(bytes) => *bytes,
        Outcome::AsWritten => entry.value.len(),
      };
      total.saturating_add(entry.key.len()).saturating_add(value)
    });
  if total > MAX_RESOLVED_COLLECTION_BYTES {
    return None;
  }

  let mut built: Vec<Option<String>> = vec![None; entries.len()];
  for &node in components.iter().flatten() {
    let Outcome::Resolved(length) = outcomes[node] else {
      continue;
    };
    if !scanned[node]
      .iter()
      .any(|part| matches!(part, Part::Reference(_)))
    {
      continue;
    }
    let mut value = String::with_capacity(length);
    for part in &scanned[node] {
      match part {
        Part::Text(text) => value.push_str(text),
        Part::Reference(reference) => match target(reference) {
          None => value.push_str(reference.fallback.unwrap_or(reference.raw)),
          Some(other) if in_loop[other] => value.push_str(reference.raw),
          Some(other) => match outcomes[other] {
            Outcome::AsWritten => value.push_str(reference.raw),
            Outcome::Resolved(_) => {
              let text = built[other]
                .as_deref()
                .unwrap_or(entries[other].value.as_str());
              match reference.fallback {
                Some(fallback) if text.is_empty() => value.push_str(fallback),
                _ => value.push_str(text),
              }
            }
          },
        },
      }
    }
    built[node] = Some(value);
  }
  Some(built)
}

/// Tarjan's strongly connected components, without recursion so a long
/// chain can't overflow the stack. Each component comes out after every
/// component it points at.
fn strongly_connected(edges: &[Vec<usize>]) -> Vec<Vec<usize>> {
  let count = edges.len();
  let mut order: Vec<Option<usize>> = vec![None; count];
  let mut low = vec![0_usize; count];
  let mut on_stack = vec![false; count];
  let mut stack = Vec::new();
  let mut components = Vec::new();
  let mut next = 0_usize;
  // Each frame is a node and how many of its edges were followed.
  let mut frames: Vec<(usize, usize)> = Vec::new();
  for root in 0..count {
    if order[root].is_some() {
      continue;
    }
    order[root] = Some(next);
    low[root] = next;
    next += 1;
    stack.push(root);
    on_stack[root] = true;
    frames.push((root, 0));
    while let Some(&(node, followed)) = frames.last() {
      if let Some(&target) = edges[node].get(followed) {
        if let Some(frame) = frames.last_mut() {
          frame.1 += 1;
        }
        match order[target] {
          None => {
            order[target] = Some(next);
            low[target] = next;
            next += 1;
            stack.push(target);
            on_stack[target] = true;
            frames.push((target, 0));
          }
          Some(seen) if on_stack[target] => low[node] = low[node].min(seen),
          Some(_) => {}
        }
        continue;
      }
      frames.pop();
      if let Some(&(parent, _)) = frames.last() {
        low[parent] = low[parent].min(low[node]);
      }
      if order[node] == Some(low[node]) {
        let mut component = Vec::new();
        while let Some(member) = stack.pop() {
          on_stack[member] = false;
          component.push(member);
          if member == node {
            break;
          }
        }
        components.push(component);
      }
    }
  }
  components
}
