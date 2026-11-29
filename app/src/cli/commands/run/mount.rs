//! `dopbase run --mount`: secrets handed to the command as files.
//!
//! Some tools only take a path: `ssh -i`, a Java keystore, a service account
//! file. A mounted secret is written to a file only the current user can
//! read, its variable is set to that path, and `{KEY}` in the command is
//! replaced by it. A binary file secret is decoded first.
//!
//! A plain `dopbase run` replaces itself with the command. A mounted run
//! can't, because something has to delete the files afterwards, so Dopbase
//! stays alive as the parent, passes the terminal through, and exits with
//! the command's exit code.
//!
//! Each run gets its own folder and holds a lock on it. A run that was
//! killed before it could clean up leaves a folder nobody holds, and the
//! next run removes it.

use std::{
  collections::{BTreeMap, HashMap},
  fs::{self, File, OpenOptions},
  io::{ErrorKind, Write},
  path::{Component, Path, PathBuf},
  process::ExitStatus,
};

use anyhow::{Context, Result, bail};
use tempfile::TempDir;
use zeroize::Zeroizing;

use crate::{cli::secret_file, models::SecretInput, modules::secrets::model::SecretFile};

const SESSION_PREFIX: &str = "session-";
const LOCK_NAME: &str = ".lock";

/// Where mounted runs keep their folders. On Linux `$XDG_RUNTIME_DIR` is
/// memory only, so the files never reach a disk; everywhere else this is
/// the user's temporary directory.
pub fn root() -> PathBuf {
  let base = std::env::var_os("XDG_RUNTIME_DIR")
    .map(PathBuf::from)
    .filter(|path| path.is_absolute() && path.is_dir())
    .unwrap_or_else(std::env::temp_dir);
  #[cfg(unix)]
  let name = format!("dopbase-run-{}", nix::unistd::geteuid());
  #[cfg(not(unix))]
  let name = "dopbase-run".to_owned();
  base.join(name)
}

/// The private folder of one mounted run. Dropping it deletes the folder
/// and everything written into it.
pub struct Session {
  directory: TempDir,
  // Held for the life of the run, so another run can tell this folder is
  // in use.
  _lock: File,
}

impl Session {
  /// Makes this run's folder under `root`, after removing folders that
  /// earlier runs left behind.
  pub fn create(root: &Path) -> Result<Self> {
    secure_root(root)?;
    // Creating and sweeping share this lock, so a folder is never swept
    // between being made and being locked by its own run.
    let registry = open_lock(&root.join(LOCK_NAME))?;
    registry
      .lock()
      .context("could not lock the folder for mounted secrets")?;
    sweep(root)?;
    let mut builder = tempfile::Builder::new();
    builder.prefix(SESSION_PREFIX);
    // Private from the moment it exists, whatever the umask says.
    #[cfg(unix)]
    {
      use std::os::unix::fs::PermissionsExt;
      builder.permissions(fs::Permissions::from_mode(0o700));
    }
    let directory = builder
      .tempdir_in(root)
      .context("could not create a folder for mounted secrets")?;
    let lock = open_lock(&directory.path().join(LOCK_NAME))?;
    lock
      .lock()
      .context("could not lock the folder for mounted secrets")?;
    Ok(Self {
      directory,
      _lock: lock,
    })
  }

  pub fn path(&self) -> &Path {
    self.directory.path()
  }

  /// Writes one secret and returns the path of its file. A file secret
  /// keeps the name it was uploaded with, inside a folder named after its
  /// key, so two files with the same name never meet. Any other secret is
  /// written to a file named after the key.
  pub fn write(
    &self,
    key: &str,
    file: Option<&SecretFile>,
    value: &str,
  ) -> Result<PathBuf> {
    let bytes = file_contents(value, file)?;
    let path = match file.and_then(|file| plain_file_name(&file.name)) {
      Some(name) => {
        let folder = self.path().join(key);
        create_private_dir(&folder)?;
        folder.join(name)
      }
      None => self.path().join(key),
    };
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
      use std::os::unix::fs::OpenOptionsExt;
      options.mode(0o600);
    }
    options
      .open(&path)
      .and_then(|mut file| file.write_all(&bytes))
      .with_context(|| format!("could not write the file for {key}"))?;
    Ok(path)
  }

  /// Deletes the folder now and reports a failure, which dropping the
  /// session would hide.
  pub fn remove(self) -> Result<()> {
    let path = self.directory.path().to_owned();
    self.directory.close().with_context(|| {
      format!(
        "could not remove the mounted secret files at {}",
        path.display()
      )
    })
  }
}

/// The bytes a mounted secret's file holds: the original file for a file
/// secret, the value as stored for any other.
///
/// `ssh` refuses a private key file with no final line break, and a key
/// pasted into a form often loses it. A pasted PEM value gets it back here.
/// An uploaded file is written exactly as it was uploaded.
pub fn file_contents(
  value: &str,
  file: Option<&SecretFile>,
) -> Result<Zeroizing<Vec<u8>>> {
  let mut bytes = secret_file::contents(value, file)?;
  if file.is_none() && value.starts_with("-----BEGIN ") && !value.ends_with('\n') {
    bytes.push(b'\n');
  }
  Ok(bytes)
}

/// Replaces `{KEY}` in one command argument with the path of that mounted
/// secret. Braces around anything else are left as they were typed.
pub fn substitute(
  argument: &str,
  paths: &HashMap<&str, String>,
) -> String {
  let mut replaced = String::with_capacity(argument.len());
  let mut rest = argument;
  while let Some(open) = rest.find('{') {
    replaced.push_str(&rest[..open]);
    let after = &rest[open + 1..];
    let mounted = after
      .find('}')
      .and_then(|close| paths.get(&after[..close]).map(|path| (close, path)));
    match mounted {
      Some((close, path)) => {
        replaced.push_str(path);
        rest = &after[close + 1..];
      }
      None => {
        replaced.push('{');
        rest = after;
      }
    }
  }
  replaced.push_str(rest);
  replaced
}

/// Writes the mounted secrets, runs the command with their paths, deletes
/// the files and returns the command's exit code.
pub(super) async fn run(
  command: &[String],
  inject: Vec<SecretInput>,
  mount: &[SecretInput],
  files: &BTreeMap<String, SecretFile>,
) -> Result<i32> {
  let session = Session::create(&root())?;
  let mut paths = HashMap::with_capacity(mount.len());
  for secret in mount {
    let path = session
      .write(&secret.key, files.get(&secret.key), &secret.value)?
      .into_os_string()
      .into_string()
      .map_err(|_| anyhow::anyhow!("the folder for mounted secrets has a path that is not text"))?;
    paths.insert(secret.key.as_str(), path);
  }
  let arguments: Vec<String> = command
    .iter()
    .map(|argument| substitute(argument, &paths))
    .collect();
  let (program, rest) = arguments
    .split_first()
    .context("run requires a child command")?;
  let mut child = tokio::process::Command::new(program);
  child.args(rest).env_remove("DOPBASE_TOKEN");
  for entry in inject {
    child.env(entry.key, entry.value);
  }
  for (key, path) in &paths {
    child.env(key, path);
  }
  let status = match child.spawn() {
    Ok(child) => wait(child).await,
    Err(error) => Err(error).with_context(|| format!("failed to start {program}")),
  };
  // The files go whether the command ran, failed or never started.
  let removed = session.remove();
  let status = status?;
  removed?;
  Ok(exit_code(status))
}

/// A file name that is one plain path part: no folders, no `.` or `..`.
fn plain_file_name(name: &str) -> Option<&str> {
  let mut parts = Path::new(name).components();
  match (parts.next(), parts.next()) {
    (Some(Component::Normal(part)), None) if part == name => Some(name),
    _ => None,
  }
}

/// Makes sure `root` is a folder only the current user can open. Another
/// user could have made a folder with this name in a shared `/tmp`, and
/// files written there would be theirs to read.
fn secure_root(root: &Path) -> Result<()> {
  #[cfg(unix)]
  {
    use std::os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt};
    match fs::DirBuilder::new().mode(0o700).create(root) {
      Ok(()) => {}
      Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
      Err(error) => {
        return Err(error).with_context(|| format!("could not create {}", root.display()));
      }
    }
    let metadata = fs::symlink_metadata(root)
      .with_context(|| format!("could not inspect {}", root.display()))?;
    if !metadata.is_dir()
      || metadata.uid() != nix::unistd::geteuid().as_raw()
      || metadata.permissions().mode() & 0o077 != 0
    {
      bail!(
        "{} must be a folder that only you can open. Remove it and run the command again.",
        root.display()
      );
    }
  }
  #[cfg(not(unix))]
  fs::create_dir_all(root).with_context(|| format!("could not create {}", root.display()))?;
  Ok(())
}

fn create_private_dir(path: &Path) -> Result<()> {
  let mut builder = fs::DirBuilder::new();
  #[cfg(unix)]
  {
    use std::os::unix::fs::DirBuilderExt;
    builder.mode(0o700);
  }
  builder
    .create(path)
    .with_context(|| format!("could not create {}", path.display()))
}

fn open_lock(path: &Path) -> Result<File> {
  let mut options = OpenOptions::new();
  options.read(true).write(true).create(true).truncate(false);
  #[cfg(unix)]
  {
    use std::os::unix::fs::OpenOptionsExt;
    options.mode(0o600);
  }
  options
    .open(path)
    .with_context(|| format!("could not open {}", path.display()))
}

/// Removes the folders of runs that ended without cleaning up. A folder is
/// stale when nobody holds its lock. The caller holds the registry lock.
fn sweep(root: &Path) -> Result<()> {
  let entries = fs::read_dir(root).with_context(|| format!("could not read {}", root.display()))?;
  for entry in entries {
    let entry = entry.with_context(|| format!("could not read {}", root.display()))?;
    if !entry
      .file_name()
      .to_string_lossy()
      .starts_with(SESSION_PREFIX)
    {
      continue;
    }
    let path = entry.path();
    let is_folder = fs::symlink_metadata(&path).is_ok_and(|metadata| metadata.is_dir());
    if !is_folder {
      continue;
    }
    let in_use = match open_lock(&path.join(LOCK_NAME)) {
      Ok(lock) => lock.try_lock().is_err(),
      // No lock to ask means no run to own it.
      Err(_) => false,
    };
    if !in_use {
      fs::remove_dir_all(&path).with_context(|| {
        format!(
          "could not remove leftover secret files at {}",
          path.display()
        )
      })?;
    }
  }
  Ok(())
}

#[cfg(unix)]
async fn wait(mut child: tokio::process::Child) -> Result<ExitStatus> {
  use nix::sys::signal::Signal;
  use tokio::signal::unix::{SignalKind, signal};

  // Ctrl-C and Ctrl-\ reach the command straight from the terminal, so
  // listening for them here only keeps Dopbase alive to clean up. A stop
  // or hang-up signal is usually sent to Dopbase alone, so it is passed on.
  let mut interrupt = signal(SignalKind::interrupt())?;
  let mut quit = signal(SignalKind::quit())?;
  let mut terminate = signal(SignalKind::terminate())?;
  let mut hangup = signal(SignalKind::hangup())?;
  loop {
    tokio::select! {
      status = child.wait() => return status.context("failed to wait for the command"),
      _ = interrupt.recv() => {}
      _ = quit.recv() => {}
      _ = terminate.recv() => forward(&child, Signal::SIGTERM),
      _ = hangup.recv() => forward(&child, Signal::SIGHUP),
    }
  }
}

#[cfg(unix)]
fn forward(
  child: &tokio::process::Child,
  signal: nix::sys::signal::Signal,
) {
  let Some(pid) = child.id().and_then(|id| i32::try_from(id).ok()) else {
    return;
  };
  // The command may have just ended, and then there is nobody to signal.
  let _ = nix::sys::signal::kill(nix::unistd::Pid::from_raw(pid), signal);
}

#[cfg(not(unix))]
async fn wait(mut child: tokio::process::Child) -> Result<ExitStatus> {
  child.wait().await.context("failed to wait for the command")
}

/// The command's own exit code, or 128 plus the signal that ended it, as
/// shells report it.
fn exit_code(status: ExitStatus) -> i32 {
  if let Some(code) = status.code() {
    return code;
  }
  #[cfg(unix)]
  {
    use std::os::unix::process::ExitStatusExt;
    if let Some(signal) = status.signal() {
      return 128 + signal;
    }
  }
  1
}
