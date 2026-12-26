/**
 * The desktop app (Tauri) runs this same web app in a native window. These helpers reach its
 * native side; the Tauri libraries load only there, so the web app doesn't carry them.
 */
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(command, args);
}

/** Listen for an event sent to this window (or to all of them). */
export async function listen<T>(event: string, handler: (payload: T) => void) {
  // (the plain `listen` would also get the events for other windows)
  const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
  return getCurrentWebviewWindow().listen<T>(event, (e) => handler(e.payload));
}
