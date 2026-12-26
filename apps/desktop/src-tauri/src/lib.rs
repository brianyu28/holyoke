//! Holyoke's desktop app: the web app (apps/web) in a native window, plus what a browser
//! can't do: native file dialogs, reading and saving files by path, opening .pgn files from
//! the OS (double-click, "Open with", drag onto the Dock icon), native menus, and a native
//! Stockfish (see `externalBin` in tauri.conf.json, used from the web app via the shell
//! plugin). Each open file has a window of its own (windows.rs).

mod windows;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::menu::{AboutMetadata, Menu, MenuBuilder, MenuItem, SubmenuBuilder};
use tauri::{AppHandle, Manager, RunEvent, Runtime};

/// Files the OS asked us to open that the web app hasn't taken yet.
#[derive(Default)]
struct PendingFiles(Mutex<Vec<String>>);

/// Only chess files: the app has no business reading or writing anything else.
fn chess_file(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    let ext = p.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase);
    match ext.as_deref() {
        Some("pgn") | Some("txt") => Ok(p),
        _ => Err(format!("Holyoke only opens .pgn files: {path}")),
    }
}

#[tauri::command]
fn read_pgn(path: String) -> Result<String, String> {
    let p = chess_file(&path)?;
    let bytes = std::fs::read(&p).map_err(|e| format!("Couldn’t read {}: {e}", p.display()))?;
    // PGN is usually UTF-8, sometimes Latin-1: never fail on encoding
    Ok(String::from_utf8(bytes)
        .unwrap_or_else(|e| e.into_bytes().iter().map(|&b| b as char).collect()))
}

/// Save atomically: write a temporary file next to it, then rename over it, so a crash or a
/// full disk never leaves a half-written file.
#[tauri::command]
fn write_pgn(path: String, text: String) -> Result<(), String> {
    let p = chess_file(&path)?;
    let dir = p.parent().unwrap_or(Path::new("."));
    let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("game.pgn");
    let tmp = dir.join(format!(".{name}.holyoke-tmp"));
    std::fs::write(&tmp, text).map_err(|e| format!("Couldn’t save {}: {e}", p.display()))?;
    std::fs::rename(&tmp, &p).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("Couldn’t save {}: {e}", p.display())
    })
}

#[tauri::command]
fn take_pending_files(state: tauri::State<PendingFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

/// Queue files to open and tell a window (it takes them with `take_pending_files`, also at
/// startup, so files that arrive before it's listening aren't lost).
fn queue_files(app: &AppHandle, paths: Vec<String>) {
    let paths: Vec<String> = paths.into_iter().filter(|p| chess_file(p).is_ok()).collect();
    if paths.is_empty() {
        return;
    }
    app.state::<PendingFiles>().0.lock().unwrap().extend(paths);
    windows::announce_files(app);
}

/// .pgn paths among command-line arguments (how Windows and Linux open files with us).
fn file_args(args: impl IntoIterator<Item = String>) -> Vec<String> {
    args.into_iter().filter(|a| !a.starts_with('-') && chess_file(a).is_ok()).collect()
}

const WINDOW_MENU: &str = "window-menu";

/// Menu items run the web app's commands (commands.ts) by id, in the window in front.
fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let item = |id: &str, label: &str, accel: Option<&str>| {
        MenuItem::with_id(app, id, label, true, accel)
    };
    let mac = cfg!(target_os = "macos");

    let mut file = SubmenuBuilder::new(app, "File")
        .item(&item("new", "New File", Some("CmdOrCtrl+N"))?)
        .item(&item("open", "Open…", Some("CmdOrCtrl+O"))?)
        .item(&item("recent", "Recent Files…", None)?)
        .item(&item("mergeFiles", "Merge Files into One Tree…", None)?)
        .separator()
        // (a lone & would mark a keyboard mnemonic, and not show)
        .item(&item("online", "Lichess && Chess.com Games…", Some("CmdOrCtrl+Shift+R"))?)
        .item(&item("live", "Follow Live Game…", None)?)
        .item(&item("paste", "Paste PGN or FEN…", None)?)
        .item(&item("setup", "Set Up a Position…", None)?)
        .separator()
        .item(&item("save", "Save", Some("CmdOrCtrl+S"))?)
        .item(&item("saveAs", "Save As…", Some("CmdOrCtrl+Shift+S"))?)
        .separator();
    if !mac {
        file = file.item(&item("settings", "Settings…", Some("Ctrl+,"))?).separator();
    }
    file = file.close_window();
    if !mac {
        file = file.item(&item("quit", "Quit", Some("Ctrl+Q"))?);
    }

    // Standard items, so copy, paste and undo work in text fields. (The game's own undo is
    // ⌘Z / Ctrl+Z outside text fields, and the buttons in the header.)
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let view = SubmenuBuilder::new(app, "View")
        .item(&item("palette", "Command Palette…", Some("CmdOrCtrl+K"))?)
        .separator()
        .item(&item("flip", "Flip Board", None)?)
        .item(&item("engine", "Engine On/Off", None)?)
        .item(&item("review", "Analyze This Game", None)?)
        .item(&item("customize", "Customize the Panel", None)?)
        .separator()
        .fullscreen()
        .build()?;
    let window =
        SubmenuBuilder::with_id(app, WINDOW_MENU, "Window").minimize().maximize().build()?;

    let mut menu = MenuBuilder::new(app);
    if mac {
        let about = AboutMetadata {
            name: Some("Holyoke".into()),
            comments: Some("Read, annotate and edit chess games and PGN files.".into()),
            license: Some("GPL-3.0-or-later".into()),
            ..Default::default()
        };
        let app_menu = SubmenuBuilder::new(app, "Holyoke")
            .about(Some(about))
            .separator()
            .item(&item("settings", "Settings…", Some("Cmd+,"))?)
            .separator()
            .services()
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator()
            // (not the standard Quit, which exits at once: closing the windows asks to save)
            .item(&item("quit", "Quit Holyoke", Some("Cmd+Q"))?)
            .build()?;
        menu = menu.item(&app_menu);
    }
    menu.item(&file.build()?).item(&edit).item(&view).item(&window).build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // A second launch (Windows/Linux "Open with") hands its files to this one.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            queue_files(app, file_args(args));
        }))
        .plugin(
            // (the others open next to the window they're opened from)
            tauri_plugin_window_state::Builder::default()
                .with_filter(|label| label == windows::MAIN)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(PendingFiles(Mutex::new(file_args(std::env::args().skip(1)))))
        .manage(windows::Windows::new())
        .invoke_handler(tauri::generate_handler![
            read_pgn,
            write_pgn,
            take_pending_files,
            windows::open_window,
            windows::claim_file,
            windows::report_window,
            windows::take_request,
            windows::is_last_file,
            windows::cancel_quit,
            windows::use_engine,
        ])
        .on_window_event(windows::on_event)
        .setup(|app| {
            let handle = app.handle();
            let menu = menu(handle)?;
            app.set_menu(menu.clone())?;
            // macOS lists the open windows there
            #[cfg(target_os = "macos")]
            if let Some(window) = menu.get(WINDOW_MENU).as_ref().and_then(|m| m.as_submenu()) {
                window.set_as_windows_menu_for_nsapp()?;
            }
            app.on_menu_event(|app, event| match event.id().0.as_str() {
                "quit" => windows::quit(app),
                id => windows::send_command(app, id),
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("couldn’t start Holyoke")
        .run(|app, event| {
            // macOS: double-clicked files, "Open with", files dropped on the Dock icon
            #[cfg(target_os = "macos")]
            if let RunEvent::Opened { urls } = &event {
                let paths = urls
                    .iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .filter_map(|p| p.to_str().map(String::from))
                    .collect();
                queue_files(app, paths);
            }
            let _ = (app, event);
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_chess_files() {
        assert!(chess_file("/tmp/a.pgn").is_ok());
        assert!(chess_file("/tmp/a.PGN").is_ok());
        assert!(chess_file("/tmp/a.txt").is_ok());
        assert!(chess_file("/etc/passwd").is_err());
        assert!(chess_file("/tmp/a.pgn.sh").is_err());
    }

    #[test]
    fn saves_atomically_and_reads_back() {
        let dir = std::env::temp_dir().join(format!("holyoke-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("game.pgn").to_str().unwrap().to_string();
        write_pgn(path.clone(), "1. e4 *\n".into()).unwrap();
        write_pgn(path.clone(), "1. d4 *\n".into()).unwrap();
        assert_eq!(read_pgn(path.clone()).unwrap(), "1. d4 *\n");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1); // no temporary file left
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reads_latin1() {
        let dir = std::env::temp_dir();
        let path = dir.join(format!("holyoke-latin1-{}.pgn", std::process::id()));
        std::fs::write(&path, b"[White \"M\xfcller\"]").unwrap();
        let text = read_pgn(path.to_str().unwrap().into()).unwrap();
        assert!(text.contains("Müller"));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn file_arguments() {
        let args = ["--flag", "/x/a.pgn", "/x/b.zip"].map(String::from);
        assert_eq!(file_args(args), vec!["/x/a.pgn".to_string()]);
    }
}
