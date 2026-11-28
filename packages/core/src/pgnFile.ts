import { parseGame, writeGame } from './game';
import type { GameDoc } from './types';

/**
 * A PGN file as an index of games. Games are parsed lazily (`openGame`) and untouched games are
 * written back from their original text, byte for byte.
 */
export interface PgnFile {
  games: GameEntry[];
}

export interface GameEntry {
  /** Original text of the game, trimmed. Null for games created in the app. */
  raw: string | null;
  /** Tag pairs read from the raw header section (or from `doc` once edited). */
  headers: Record<string, string>;
  /** Parsed tree, once opened. */
  doc: GameDoc | null;
  /** True when `doc` has changes that `raw` doesn't have. */
  dirty: boolean;
  /** Errors from the last parse. */
  errors: string[];
}

const TAG_LINE = /^\s*\[([A-Za-z0-9_+#=:-]+)\s+"((?:[^"\\]|\\.)*)"\s*\]/;
const RESULT_AT_END = /(?:^|\s)(?:1-0|0-1|1\/2-1\/2|\*)\s*$/;

/**
 * Split PGN text into the text of each game. Linear scan that tracks `{}` comments and `;`
 * line comments so a `[` inside a comment never starts a new game.
 */
export function splitGames(text: string): string[] {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const games: string[] = [];
  let start = 0;
  let inMovetext = false; // seen movetext since the current game's headers
  let terminated = false; // movetext ended with a result token
  let braceDepth = 0;
  let lineStart = 0;
  const cut = (at: number) => {
    games.push(src.slice(start, at));
    start = at;
    inMovetext = false;
    terminated = false;
  };
  while (lineStart <= src.length) {
    let lineEnd = src.indexOf('\n', lineStart);
    if (lineEnd < 0) lineEnd = src.length;
    const line = src.slice(lineStart, lineEnd);

    if (braceDepth === 0 && TAG_LINE.test(line)) {
      if (inMovetext) cut(lineStart);
    } else if (braceDepth > 0 || (line.trim() !== '' && !line.startsWith('%'))) {
      // ('%' lines are escape lines, ignored by PGN readers)
      if (braceDepth === 0 && terminated) cut(lineStart); // headerless game after a result
      let outside = '';
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (braceDepth > 0) {
          if (ch === '}') braceDepth--;
        } else if (ch === '{') braceDepth++;
        else if (ch === ';')
          break; // rest-of-line comment
        else outside += ch;
      }
      if (outside.trim() !== '') {
        inMovetext = true;
        terminated = braceDepth === 0 && RESULT_AT_END.test(outside);
      }
    }
    lineStart = lineEnd + 1;
  }
  games.push(src.slice(start));
  return games.map((g) => g.trim()).filter((g) => g !== '');
}

export function readHeaders(raw: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const m = TAG_LINE.exec(line);
    if (!m) {
      if (/^\s*(?:[;%].*)?$/.test(line)) continue; // blank, comment or escape line
      break; // headers end at the first non-tag line
    }
    headers[m[1]!] = m[2]!.replace(/\\(["\\])/g, '$1');
  }
  return headers;
}

export function loadPgnFile(text: string): PgnFile {
  return {
    games: splitGames(text).map((raw) => ({
      raw,
      headers: readHeaders(raw),
      doc: null,
      dirty: false,
      errors: [],
    })),
  };
}

/** Parse a game entry's tree if needed. Returns a new entry; doesn't mutate. */
export function openGame(entry: GameEntry): GameEntry {
  if (entry.doc) return entry;
  const { doc, errors } = parseGame(entry.raw ?? '');
  return { ...entry, doc, errors };
}

/** Replace a game's tree with an edited version. */
export function updateGame(entry: GameEntry, doc: GameDoc): GameEntry {
  return { ...entry, doc, dirty: true, headers: Object.fromEntries(doc.headers) };
}

export function entryFromDoc(doc: GameDoc): GameEntry {
  return { raw: null, headers: Object.fromEntries(doc.headers), doc, dirty: true, errors: [] };
}

export function serializeGame(entry: GameEntry): string {
  if (entry.doc && (entry.dirty || entry.raw === null)) return writeGame(entry.doc).trimEnd();
  return entry.raw ?? '';
}

/** Serialize a whole file: games separated by a blank line, ending with a newline. */
export function serializePgnFile(file: PgnFile): string {
  return file.games.map(serializeGame).join('\n\n') + '\n';
}

const known = (v: string | undefined) => (v && v.trim() !== '' && v !== '?' ? v.trim() : '');

/** A short title for a game: "White – Black", else the event, else "Game n". */
export function gameTitle(headers: Record<string, string>, index: number): string {
  const white = known(headers.White);
  const black = known(headers.Black);
  if (white || black) return `${white || '?'} – ${black || '?'}`;
  return known(headers.Event) || `Game ${index + 1}`;
}
