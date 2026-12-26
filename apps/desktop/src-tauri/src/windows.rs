//! One window per open file. Each window runs its own copy of the web app; this keeps track of
//! what they have open, so that a file is never open in two windows (they'd overwrite each
//! other's changes), menus and files from the OS reach the right one, and quitting asks about
//! each window's unsaved changes in turn.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use serde::Deserialize;
use serde_json::{Value, json};
use tauri::{
    AppHandle, Emitter, LogicalPosition, Manager, State, WebviewWindow, WebviewWindowBuilder,
    Window, WindowEvent,
};

/// The first window (in tauri.conf.json). The others are "game-1", "game-2"…
pub const MAIN: &str = "main";
/// How far a new window is from the one it was opened from.
const CASCADE: f64 = 28.0;

/// Which file: its id in the web app's library, and where it is on disk, if it is.
#[derive(Clone, Default, Deserialize)]
pub struct FileKey {
    id: Option<String>,
    path: Option<String>,
}

impl FileKey {
    /// With the path as the file system has it, so links and "..", etc. compare equal.
    fn resolved(self) -> Self {
        let path = self.path.map(|p| {
            let real = std::fs::canonicalize(Path::new(&p)).ok();
            real.and_then(|r| r.to_str().map(String::from)).unwrap_or(p)
        });
        Self { path, ..self }
    }

    fn same(&self, other: &Self) -> bool {
        (self.id.is_some() && self.id == other.id)
            || (self.path.is_some() && self.path == other.path)
    }
}

/// What a window tells us about itself, whenever it changes.
#[derive(Default, Deserialize)]
pub struct Report {
    file: FileKey,
    /// Nothing in it yet: a file can open there rather than in a new window.
    blank: bool,
    /// Has unsaved changes.
    edited: bool,
}

#[derive(Default)]
struct GameWindow {
    /// What it should open once it has loaded (an OpenRequest in files/windows.ts).
    request: Option<Value>,
    report: Report,
    /// Its engine is in use.
    engine: bool,
}

#[derive(Default)]
struct Inner {
    windows: HashMap<String, GameWindow>,
    created: u32,
    /// Labels, the last focused one last.
    focused: Vec<String>,
    /// While quitting: the window that was in front.
    quitting: Option<String>,
}

impl Inner {
    /// The window other than `except` that has this file.
    fn holder(&self, file: &FileKey, except: &str) -> Option<String> {
        let has = |(l, w): &(&String, &GameWindow)| *l != except && w.report.file.same(file);
        self.windows.iter().find(has).map(|(l, _)| l.clone())
    }

    fn focus(&mut self, label: &str) {
        self.focused.retain(|l| l != label);
        self.focused.push(label.to_string());
    }

    /// The last focused window of those that `pick` accepts.
    fn front(&self, pick: impl Fn(&GameWindow) -> bool) -> Option<String> {
        let ok = |l: &&String| self.windows.get(*l).is_some_and(&pick);
        let by_focus = self.focused.iter().rev().find(ok);
        by_focus.or_else(|| self.windows.keys().find(ok)).cloned()
    }

    /// The window to close next when quitting. Those with unsaved changes go first, so that
    /// Cancel leaves as much open as it can.
    fn next_to_close(&self) -> Option<String> {
        self.front(|w| w.report.edited).or_else(|| self.front(|_| true))
    }

    fn engines(&self) -> usize {
        self.windows.values().filter(|w| w.engine).count()
    }
}

pub struct Windows(Mutex<Inner>);

impl Windows {
    /// Just the first window, which Tauri opens itself.
    pub fn new() -> Self {
        let windows = HashMap::from([(MAIN.to_string(), GameWindow::default())]);
        Self(Mutex::new(Inner { windows, ..Default::default() }))
    }

    // (never held while calling into a window: that may wait for the main thread, which may
    // be waiting for this)
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

fn raise(app: &AppHandle, label: &str) {
    // (it doesn't get a focus event while another app is in front)
    app.state::<Windows>().lock().focus(label);
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Send a menu command to the window in front.
pub fn send_command(app: &AppHandle, id: &str) {
    let Some(label) = app.state::<Windows>().lock().front(|_| true) else { return };
    // (with every window minimized, show the one it happens in)
    let minimized = |w: WebviewWindow| w.is_minimized().unwrap_or(false);
    if app.get_webview_window(&label).is_some_and(minimized) {
        raise(app, &label);
    }
    let _ = app.emit_to(&label, "menu", id);
}

/// Tell a window that files from the OS are waiting: a blank one if there is one (it opens the
/// first there), else the one in front (it opens new windows for them).
pub fn announce_files(app: &AppHandle) {
    let (blank, front) = {
        let state = app.state::<Windows>();
        let inner = state.lock();
        (inner.front(|w| w.report.blank), inner.front(|_| true))
    };
    if let Some(label) = &blank {
        raise(app, label);
    }
    if let Some(label) = blank.or(front) {
        let _ = app.emit_to(&label, "files-waiting", ());
    }
}

/// Close every window, one at a time: each may ask about unsaved changes, and Cancel stops it.
/// The app quits with the last one.
pub fn quit(app: &AppHandle) {
    {
        let state = app.state::<Windows>();
        let mut inner = state.lock();
        inner.quitting = inner.front(|_| true);
    }
    close_next(app);
}

fn close_next(app: &AppHandle) {
    let (label, edited) = {
        let state = app.state::<Windows>();
        let inner = state.lock();
        if inner.quitting.is_none() {
            return;
        }
        let Some(label) = inner.next_to_close() else { return };
        let edited = inner.windows[&label].report.edited;
        (label, edited)
    };
    if edited {
        raise(app, &label); // it's about to ask
    }
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.close();
    }
}

pub fn on_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    let label = window.label();
    let state = app.state::<Windows>();
    match event {
        WindowEvent::Focused(true) => {
            state.lock().focus(label);
        }
        WindowEvent::Destroyed => {
            let engines = {
                let mut inner = state.lock();
                inner.focused.retain(|l| l != label);
                let gone = inner.windows.remove(label);
                gone.is_some_and(|w| w.engine).then(|| inner.engines())
            };
            if let Some(n) = engines {
                let _ = app.emit("engines", n);
            }
            close_next(app);
        }
        _ => {}
    }
}

fn build(app: &AppHandle, from: &WebviewWindow, label: &str) -> tauri::Result<()> {
    let windows = &app.config().app.windows;
    let mut config = windows.iter().find(|w| w.label == MAIN).expect("a main window").clone();
    config.label = label.to_string();
    let mut builder = WebviewWindowBuilder::from_config(app, &config)?;
    // The size of the window it's opened from, and a little below and to the right of it
    if !from.is_maximized()? && !from.is_fullscreen()? && !from.is_minimized()? {
        let scale = from.scale_factor()?;
        let size = from.inner_size()?.to_logical::<f64>(scale);
        let at = from.outer_position()?.to_logical::<f64>(scale);
        let mut at = LogicalPosition::new(at.x + CASCADE, at.y + CASCADE);
        if let Some(monitor) = from.current_monitor()? {
            // (unless it would leave the screen there: then back to the edge)
            let area = monitor.work_area();
            let origin = area.position.to_logical::<f64>(scale);
            let room = area.size.to_logical::<f64>(scale);
            if at.x + size.width > origin.x + room.width {
                at.x = origin.x;
            }
            if at.y + size.height > origin.y + room.height {
                at.y = origin.y;
            }
        }
        builder = builder.inner_size(size.width, size.height).position(at.x, at.y);
    }
    builder.build().map(|_| ())
}

/// Open something in a new window. If a window has the file already, that one comes to the
/// front instead. (async: creating a window in a synchronous command deadlocks on Windows)
#[tauri::command]
pub async fn open_window(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, Windows>,
    request: Value,
    file: FileKey,
) -> Result<(), String> {
    let file = file.resolved();
    // One step, so opening a file twice at once (a double click) can't make two windows
    let (label, front) = {
        let mut inner = state.lock();
        let front = inner.front(|_| true);
        let label = match inner.holder(&file, "") {
            Some(open) => Err(open),
            None => {
                inner.created += 1;
                let label = format!("game-{}", inner.created);
                let report = Report { file, ..Default::default() };
                let new = GameWindow { request: Some(request), report, engine: false };
                inner.windows.insert(label.clone(), new);
                inner.focus(&label);
                Ok(label)
            }
        };
        (label, front)
    };
    match label {
        Err(open) => raise(&app, &open),
        Ok(label) => {
            // (the newest one, when opening several)
            let from = front.and_then(|l| app.get_webview_window(&l)).unwrap_or(window);
            build(&app, &from, &label).map_err(|e| {
                state.lock().windows.remove(&label);
                format!("Couldn’t open a window: {e}")
            })?;
        }
    }
    Ok(())
}

/// Before a window opens a file itself: false if another window has it (`raise` brings that
/// one to the front).
#[tauri::command]
pub fn claim_file(
    app: AppHandle,
    window: WebviewWindow,
    state: State<Windows>,
    file: FileKey,
    raise: bool,
) -> bool {
    let file = file.resolved();
    let other = {
        let mut inner = state.lock();
        let other = inner.holder(&file, window.label());
        if other.is_none()
            && let Some(w) = inner.windows.get_mut(window.label())
        {
            w.report.file = file;
            w.report.blank = false;
        }
        other
    };
    if let (Some(label), true) = (&other, raise) {
        self::raise(&app, label);
    }
    other.is_none()
}

#[tauri::command]
pub fn report_window(window: WebviewWindow, state: State<Windows>, report: Report) {
    let report = Report { file: report.file.resolved(), ..report };
    if let Some(w) = state.lock().windows.get_mut(window.label()) {
        w.report = report;
    }
}

/// What a window that has just loaded should open. After a reload, that's what it had.
#[tauri::command]
pub fn take_request(window: WebviewWindow, state: State<Windows>) -> Option<Value> {
    let mut inner = state.lock();
    let w = inner.windows.get_mut(window.label())?;
    let again = w.report.file.id.as_ref().filter(|_| !w.report.blank);
    let again = again.map(|id| json!({ "kind": "recent", "id": id }));
    w.request.take().or(again)
}

/// Whether a closing window should be the one that opens next time: all but those closed
/// behind the front one when quitting.
#[tauri::command]
pub fn is_last_file(window: WebviewWindow, state: State<Windows>) -> bool {
    state.lock().quitting.as_ref().is_none_or(|front| front == window.label())
}

#[tauri::command]
pub fn cancel_quit(state: State<Windows>) {
    state.lock().quitting = None;
}

/// A window's engine starts or stops being used: tell them all how many share the processor.
#[tauri::command]
pub fn use_engine(app: AppHandle, window: WebviewWindow, state: State<Windows>, on: bool) {
    let engines = {
        let mut inner = state.lock();
        if let Some(w) = inner.windows.get_mut(window.label()) {
            w.engine = on;
        }
        inner.engines()
    };
    let _ = app.emit("engines", engines);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(id: &str, path: Option<&str>) -> FileKey {
        FileKey { id: Some(id.into()), path: path.map(String::from) }
    }

    fn window(file: FileKey, edited: bool) -> GameWindow {
        GameWindow { report: Report { file, edited, blank: false }, ..Default::default() }
    }

    fn three() -> Inner {
        Inner {
            windows: HashMap::from([
                ("main".into(), window(key("a", Some("/a.pgn")), false)),
                ("game-1".into(), window(key("b", None), true)),
                ("game-2".into(), window(key("c", Some("/c.pgn")), false)),
            ]),
            focused: ["game-1", "main", "game-2"].map(String::from).into(),
            ..Default::default()
        }
    }

    #[test]
    fn finds_the_window_with_a_file() {
        let inner = three();
        assert_eq!(inner.holder(&key("b", None), "main").as_deref(), Some("game-1"));
        // the same path, though opened under another id
        assert_eq!(inner.holder(&key("x", Some("/c.pgn")), "main").as_deref(), Some("game-2"));
        assert_eq!(inner.holder(&key("a", Some("/a.pgn")), "main"), None); // itself
        assert_eq!(inner.holder(&key("x", None), "main"), None);
        assert_eq!(inner.holder(&FileKey::default(), "main"), None);
    }

    #[test]
    fn quitting_closes_unsaved_windows_first() {
        let mut inner = three();
        for expected in ["game-1", "game-2", "main"] {
            assert_eq!(inner.next_to_close().as_deref(), Some(expected));
            inner.windows.remove(expected);
        }
        assert_eq!(inner.next_to_close(), None);
    }

    #[test]
    #[cfg(unix)]
    fn links_are_the_same_file() {
        let dir = std::env::temp_dir().join(format!("holyoke-links-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (file, link) = (dir.join("a.pgn"), dir.join("b.pgn"));
        std::fs::write(&file, "*").unwrap();
        std::os::unix::fs::symlink(&file, &link).unwrap();
        let resolved = |p: &Path| key("x", p.to_str()).resolved().path;
        assert_eq!(resolved(&file), resolved(&link));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
