import { notifications } from '@mantine/notifications';
import { getHeader, moveNumber, pathTo, type GameDoc, type NodeId } from '@holyoke/core';
import { invoke, isDesktop } from './desktop';
import { forwardLine, gameStore } from './state/game';

/**
 * Sharing the game outside the app: the board as a PNG (shared, copied or saved), and the
 * line on lichess's analysis board.
 */

const SIZE = 1024;

/** A piece image (an SVG) as a data URL. */
const dataUrl = async (href: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await (await fetch(href)).text())}`;

/** The board as shown (pieces, highlights, arrows), as a square PNG. */
export async function boardPng(): Promise<Blob> {
  const live = document.querySelector<SVGSVGElement>('svg[aria-label="Chess board"]');
  if (!live) throw new Error('No board to export.');
  const svg = live.cloneNode(true) as SVGSVGElement;
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svg.setAttribute('width', String(SIZE));
  svg.setAttribute('height', String(SIZE));
  // pieces: inline their images (an SVG drawn as an image can't load others), at rest
  const urls = new Map<string, Promise<string>>();
  await Promise.all(
    [...svg.querySelectorAll('image')].map(async (img) => {
      const href = img.getAttribute('href')!;
      if (!urls.has(href)) urls.set(href, dataUrl(href));
      img.setAttribute('href', await urls.get(href)!);
      img.removeAttribute('style'); // (mid-animation transforms)
      img.removeAttribute('class');
    }),
  );
  // coordinates: their font comes from the page's CSS
  const liveText = live.querySelectorAll('text');
  svg.querySelectorAll('text').forEach((t, i) => {
    const css = getComputedStyle(liveText[i]!);
    t.setAttribute('font-family', css.fontFamily);
    t.setAttribute('font-size', css.fontSize);
    t.setAttribute('font-weight', css.fontWeight);
  });

  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }),
  );
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    canvas.getContext('2d')!.drawImage(img, 0, 0, SIZE, SIZE);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Couldn’t make the image.'))),
        'image/png',
      ),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** "Alice vs Bob, 12. Rfe1.png" */
function imageName(): string {
  const { doc, currentId } = gameStore.getState();
  const node = doc.nodes[currentId]!;
  const name = (h: string) => getHeader(doc, h)?.replace(/^\?$/, '').trim();
  const players = name('White') && name('Black') ? `${name('White')} vs ${name('Black')}` : 'Board';
  const move = node.parentId ? `, ${moveNumber(node)} ${node.san}` : '';
  return `${players}${move}.png`.replace(/[\\/:*?"<>|]/g, '');
}

const failed = (what: string) => (e: unknown) => {
  if (e instanceof DOMException && e.name === 'AbortError') return; // (share sheet dismissed)
  notifications.show({
    color: 'red',
    title: `Couldn’t ${what}`,
    message: e instanceof Error ? e.message : String(e),
  });
};

const canShareFiles = () =>
  typeof navigator.canShare === 'function' &&
  navigator.canShare({ files: [new File([], 'x.png', { type: 'image/png' })] });
const canCopyImages = () => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;

/** What this browser can do with the board image. */
export const imageExports = () => ({
  share: canShareFiles(),
  copy: canCopyImages(),
  save: !isDesktop, // (the desktop app's webview doesn't download)
});

/** Open the system share sheet (phones especially) with the board image. */
export function shareBoardImage() {
  boardPng()
    .then((png) =>
      navigator.share({ files: [new File([png], imageName(), { type: 'image/png' })] }),
    )
    .catch(failed('share the board'));
}

export function copyBoardImage() {
  // (the promise itself goes in, so Safari sees the click that asked for it)
  navigator.clipboard
    .write([new ClipboardItem({ 'image/png': boardPng() })])
    .then(() => notifications.show({ message: 'Copied the board image', autoClose: 1500 }))
    .catch(failed('copy the board'));
}

export function saveBoardImage() {
  boardPng()
    .then((png) => {
      const url = URL.createObjectURL(png);
      const a = document.createElement('a');
      a.href = url;
      a.download = imageName();
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    })
    .catch(failed('save the board'));
}

/**
 * Lichess's analysis board at the current move, with the line it's on (to its end), the
 * board turned the same way. A game from a set-up position opens at the position alone.
 */
export function lichessAnalysisUrl(
  doc: GameDoc,
  currentId: NodeId,
  line: readonly NodeId[],
  orientation: 'white' | 'black',
): string {
  const color = `?color=${orientation}`;
  const node = doc.nodes[currentId]!;
  if (getHeader(doc, 'FEN')) {
    return `https://lichess.org/analysis/standard/${node.fen.replaceAll(' ', '_')}${color}`;
  }
  const moves = [...pathTo(doc, currentId), ...line].map((id) => doc.nodes[id]!);
  const text = moves
    .map((n) => (n.ply % 2 === 1 ? `${(n.ply + 1) / 2}.${n.san}` : n.san))
    .join(' ');
  return `https://lichess.org/analysis/pgn/${encodeURIComponent(text)}${color}#${node.ply}`;
}

export function openInLichess() {
  const { doc, currentId, lastChild, orientation } = gameStore.getState();
  const url = lichessAnalysisUrl(
    doc,
    currentId,
    forwardLine(doc, lastChild, currentId),
    orientation,
  );
  if (isDesktop) void invoke('plugin:shell|open', { path: url });
  else window.open(url, '_blank', 'noopener');
}
