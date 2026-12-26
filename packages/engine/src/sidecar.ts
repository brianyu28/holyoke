import type { Transport } from './client';

const EXIT_TIMEOUT_MS = 1000;

/**
 * Talk UCI to a native engine bundled with the desktop app (a Tauri sidecar), through
 * Tauri's shell plugin. Commands sent before the process is up are queued.
 */
export function sidecarTransport(program: string): Transport {
  type Child = { write(data: string): Promise<void>; kill(): Promise<void> };
  let child: Child | null = null;
  let writing: Promise<void> = Promise.resolve();
  let closed = false;
  const queue: string[] = [];
  let onLine: (line: string) => void = () => {};
  let onError: (error: Error) => void = () => {};

  const write = (command: string) => {
    // in order, one at a time
    writing = writing
      .then(() => child!.write(`${command}\n`))
      .catch((e: unknown) => onError(asError(e)));
  };

  let onExit: () => void = () => {};
  const exited = new Promise<void>((resolve) => (onExit = resolve));

  const spawned = (async () => {
    const { Command } = await import('@tauri-apps/plugin-shell');
    const cmd = Command.sidecar(program);
    cmd.stdout.on('data', (data: string) => {
      for (const l of data.split(/\r?\n/)) if (l.trim()) onLine(l.trimEnd());
    });
    cmd.on('error', (e: unknown) => onError(asError(e)));
    cmd.on('close', () => {
      onExit();
      if (!closed) onError(new Error('The engine stopped'));
    });
    child = await cmd.spawn();
    for (const c of queue.splice(0)) write(c);
  })().catch((e: unknown) => onError(asError(e)));

  return {
    send(command) {
      if (child) write(command);
      else queue.push(command);
    },
    listen(line, error) {
      onLine = line;
      onError = error;
    },
    async terminate() {
      closed = true;
      await spawned; // (it may still be starting)
      if (!child) return;
      await child.kill().catch(() => {});
      await Promise.race([exited, new Promise((r) => setTimeout(r, EXIT_TIMEOUT_MS))]);
    },
  };
}

const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));
