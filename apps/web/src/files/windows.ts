import { invoke } from '../desktop';
import { isBlankFile } from '../state/blank';
import { useFile } from '../state/file';
import { gameStore } from '../state/game';
import type { LichessGame, RoundDetails } from '../live/lichess';
import type { FileRef } from './backends';

/**
 * The desktop app has a window for each open file (see windows.rs), each running its own copy
 * of this app. Used only there: in a browser, opening a file replaces the open one.
 */

/** Something for a new window to open. It's sent as JSON. */
export type OpenRequest =
  | { kind: 'new'; fen?: string }
  | { kind: 'path'; path: string }
  /** A file in the library. */
  | { kind: 'recent'; id: string }
  | ({ kind: 'text'; name: string; text: string } & TextOptions)
  | { kind: 'round'; details: RoundDetails; pgn: string; gameId?: string }
  | { kind: 'game'; game: LichessGame; pov?: 'white' | 'black' };

export interface TextOptions {
  activeIndex?: number;
  orientation?: 'white' | 'black';
}

/** Which file it is, to tell whether a window has it open already. */
export interface FileKey {
  id?: string;
  path?: string;
}

export const pathOf = (ref: FileRef | null | undefined): string | undefined =>
  ref?.kind === 'desktop' ? ref.path : undefined;

/** Open something in a new window, or show the window that has the file already. */
export const openWindow = (request: OpenRequest, file: FileKey = {}) =>
  invoke<void>('open_window', { request, file });

/**
 * Take a file for this window. False if another window has it open; `raise` then brings that
 * one to the front.
 */
export const claimFile = (file: FileKey, raise: boolean) =>
  invoke<boolean>('claim_file', { file, raise });

/** What the native side should know about this window. */
export function windowReport() {
  const f = useFile.getState();
  const blank = isBlankFile(f, gameStore.getState().doc);
  return {
    file: { id: f.id, path: pathOf(f.handle) },
    blank,
    edited: f.modified && !blank,
  };
}

export const reportWindow = (report = windowReport()) => invoke<void>('report_window', { report });
