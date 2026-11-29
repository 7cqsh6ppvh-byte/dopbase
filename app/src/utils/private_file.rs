use std::{
  fs::{self, OpenOptions},
  io::{ErrorKind, Write},
  path::{Path, PathBuf},
};

#[cfg(unix)]
use std::fs::File;

use anyhow::{Context, Result, bail};

/// Atomically writes a mode-0600 file through a unique sibling temporary.
/// `replace = false` commits with `hard_link`, whose destination creation is
/// atomic and cannot overwrite a file created by a competing process.
pub fn write(
  path: &Path,
  contents: &[u8],
  replace: bool,
) -> Result<()> {
  let mode = if replace {
    ExistingFile::Replace
  } else {
    ExistingFile::Reject
  };
  write_with_mode(path, contents, mode).map(|_| ())
}

/// Create a private file atomically, leaving an existing destination untouched.
/// Returns true when created, or false when the destination already exists.
pub fn write_if_missing(
  path: &Path,
  contents: &[u8],
) -> Result<bool> {
  match fs::symlink_metadata(path) {
    Ok(_) => return Ok(false),
    Err(error) if error.kind() == ErrorKind::NotFound => {}
    Err(error) => {
      return Err(error).with_context(|| format!("failed to inspect {}", path.display()));
    }
  }
  write_with_mode(path, contents, ExistingFile::Preserve)
}

#[derive(Clone, Copy)]
enum ExistingFile {
  Replace,
  Reject,
  Preserve,
}

fn write_with_mode(
  path: &Path,
  contents: &[u8],
  mode: ExistingFile,
) -> Result<bool> {
  let mut pending = Pending::open(path, mode)?;
  pending.write_all(contents)?;
  pending.finish()
}

/// A private file written in pieces. It grows in a unique sibling temporary
/// with mode 0600, and nothing appears at the destination until
/// [`Pending::commit`]. Dropping it uncommitted removes the temporary.
pub struct Pending {
  path: PathBuf,
  temporary: PathBuf,
  file: fs::File,
  mode: ExistingFile,
  committed: bool,
}

impl Pending {
  /// Start writing `path`. With `replace = false` a destination that
  /// already exists is refused now, before any work, and again at commit,
  /// where the hard link decides a race with another writer.
  pub fn create(
    path: &Path,
    replace: bool,
  ) -> Result<Self> {
    Self::open(
      path,
      if replace {
        ExistingFile::Replace
      } else {
        ExistingFile::Reject
      },
    )
  }

  fn open(
    path: &Path,
    mode: ExistingFile,
  ) -> Result<Self> {
    let open = || {
      if matches!(mode, ExistingFile::Reject) && fs::symlink_metadata(path).is_ok() {
        bail!(already_exists(path));
      }
      if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
          .with_context(|| format!("failed to create parent directory for {}", path.display()))?;
      }
      let temporary = unique_temporary(path)?;
      let mut options = OpenOptions::new();
      options.write(true).create_new(true);
      #[cfg(unix)]
      {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
      }
      let file = options.open(&temporary)?;
      Ok(Self {
        path: path.to_owned(),
        temporary,
        file,
        mode,
        committed: false,
      })
    };
    open().with_context(|| format!("failed to write {}", path.display()))
  }

  pub fn write_all(
    &mut self,
    bytes: &[u8],
  ) -> Result<()> {
    self
      .file
      .write_all(bytes)
      .with_context(|| format!("failed to write {}", self.path.display()))
  }

  /// Move the finished file to its destination.
  pub fn commit(self) -> Result<()> {
    self.finish().map(|_| ())
  }

  /// [`Pending::commit`], answering false when the destination was already
  /// there and this writer was told to leave it alone.
  fn finish(mut self) -> Result<bool> {
    let result = self.place();
    // Placed, or left to `Drop` to remove.
    self.committed = result.is_ok();
    result.with_context(|| format!("failed to write {}", self.path.display()))
  }

  fn place(&self) -> Result<bool> {
    self.file.sync_all()?;
    if matches!(self.mode, ExistingFile::Replace) {
      replace_file(&self.temporary, &self.path)?;
    } else {
      match fs::hard_link(&self.temporary, &self.path) {
        Ok(()) => fs::remove_file(&self.temporary)?,
        Err(error) if error.kind() == ErrorKind::AlreadyExists => {
          if matches!(self.mode, ExistingFile::Preserve) {
            fs::remove_file(&self.temporary)?;
            return Ok(false);
          }
          bail!(already_exists(&self.path))
        }
        Err(error) => return Err(error.into()),
      }
    }
    #[cfg(unix)]
    if let Some(parent) = self
      .path
      .parent()
      .filter(|parent| !parent.as_os_str().is_empty())
    {
      File::open(parent)?.sync_all()?;
    }
    Ok(true)
  }
}

impl Drop for Pending {
  fn drop(&mut self) {
    if !self.committed {
      // Best effort: the temporary may already be gone, and nothing can
      // be reported from here.
      let _ = fs::remove_file(&self.temporary);
    }
  }
}

fn already_exists(path: &Path) -> String {
  format!(
    "{} already exists. Pass --force to overwrite it",
    path.display()
  )
}

fn replace_file(
  source: &Path,
  destination: &Path,
) -> std::io::Result<()> {
  fs::rename(source, destination)
}

fn unique_temporary(path: &Path) -> Result<PathBuf> {
  let name = path
    .file_name()
    .and_then(|name| name.to_str())
    .unwrap_or("dopbase");
  for _ in 0..16 {
    let mut random = [0_u8; 12];
    getrandom::fill(&mut random)?;
    let suffix = random
      .iter()
      .map(|byte| format!("{byte:02x}"))
      .collect::<String>();
    let candidate = path.with_file_name(format!(".{name}.{suffix}.tmp"));
    if !candidate.exists() {
      return Ok(candidate);
    }
  }
  bail!("could not allocate a unique temporary file")
}
