# Holyoke

A PGN editor for chess: read, analyze, and edit games, databases, and annotated opening repertoires.

Runs in the browser or as a desktop app.

## Development

Requires Node 22+ and pnpm 11.

```sh
pnpm install
pnpm dev        # Launch web app
pnpm check      # Typecheck, lint, unit tests
pnpm e2e        # Playwright tests
pnpm build
```

### Desktop app

Also requires Rust.

```sh
pnpm --filter @holyoke/desktop stockfish   # Build with locally installed stockfish
#   (or: … stockfish --download            # the latest official release
pnpm --filter @holyoke/desktop dev         # Run development version
pnpm --filter @holyoke/desktop build       # Build application
pnpm --filter @holyoke/desktop tauri build --bundles app   # Build only the .app, no .dmg
```

Each open file has its own window, running its own copy of the web app; `src-tauri/src/windows.rs`
keeps track of them.

## Architecture

| Path              | What                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------- |
| `packages/core`   | Game tree model, PGN reading/writing, edit commands, undo/redo, merging. No React.    |
| `packages/board`  | SVG chessboard component: themes, piece sets, drag/click moves, promotion, arrows.    |
| `packages/engine` | UCI engine client (Stockfish), over a Web Worker or the desktop app's native engine.  |
| `apps/web`        | The web app (Vite, React, Mantine, Zustand, SCSS modules).                            |
| `apps/desktop`    | The desktop app: a Tauri shell around `apps/web` with native files, menus, Stockfish. |

## License

GPL-3.0-or-later.

Holyoke uses [chessops](https://github.com/niklasf/chessops) (GPL-3.0) and
[Stockfish](https://github.com/official-stockfish/Stockfish) (GPL-3.0). Piece sets come from lichess; see
[packages/board/src/pieces/LICENSES.md](packages/board/src/pieces/LICENSES.md).
