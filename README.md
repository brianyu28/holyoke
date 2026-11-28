# Holyoke

A PGN editor for chess: single games, game databases, and annotated opening repertoires.
Runs in the browser as an installable web app, with a desktop build planned (Tauri).

## Development

Requires Node 22+ and pnpm 11.

```sh
pnpm install
pnpm dev        # web app at http://localhost:5173
pnpm check      # typecheck, lint, format check, tests
pnpm build
```

## Layout

| Path            | What                                                                               |
| --------------- | ---------------------------------------------------------------------------------- |
| `packages/core` | Game tree model, PGN reading/writing, edit commands, undo/redo, merging. No React. |
| `apps/web`      | The web app (Vite, React, Mantine, Zustand, SCSS modules).                         |

## License

GPL-3.0-or-later. Holyoke uses [chessops](https://github.com/niklasf/chessops) (GPL-3.0).
