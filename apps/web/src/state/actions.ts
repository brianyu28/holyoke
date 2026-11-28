import { commands, type Evaluation, type GameDoc, type NodeId } from '@holyoke/core';
import type { BoardShape } from '@holyoke/board';
import { gameStore } from './game';

/** Whether some move on the path to `id` has a later sibling to swap with. */
export function canDemote(doc: GameDoc, id: NodeId): boolean {
  for (let n = doc.nodes[id]!; n.parentId; n = doc.nodes[n.parentId]!) {
    const sib = doc.nodes[n.parentId]!.children;
    if (sib.indexOf(n.id) < sib.length - 1) return true;
  }
  return false;
}

/** Edits used from several places (menus, keyboard, annotation bar). */
export const actions = {
  toggleNag(id: NodeId, nag: number) {
    if (id === gameStore.getState().doc.rootId) return;
    gameStore.getState().apply('Annotate', (d) => commands.toggleNag(d, id, nag));
  },
  setComment(id: NodeId, text: string) {
    if (!gameStore.getState().doc.nodes[id]) return; // deleted while editing
    const comments = text.split(/\n\s*\n/);
    gameStore.getState().apply('Edit comment', (d) => commands.setComments(d, id, comments));
  },
  drawShape(id: NodeId, shape: BoardShape) {
    const color = shape.brush;
    if (color === 'paleBlue' || color === 'paleGrey' || color === 'engine') return; // not drawable
    gameStore
      .getState()
      .apply('Draw', (d) => commands.toggleShape(d, id, { color, from: shape.from, to: shape.to }));
  },
  /** Add moves (e.g. an engine line) from `id`, reusing moves already there, and go to the end. */
  playLine(id: NodeId, ucis: readonly string[]) {
    gameStore.getState().apply(
      'Add engine line',
      (d) => commands.addLine(d, id, ucis),
      (end) => end,
    );
  },
  /** Store an evaluation on a position, as `[%eval]` in the PGN. */
  setEval(id: NodeId, evaluation: Evaluation | undefined) {
    gameStore.getState().apply('Save evaluation', (d) => commands.setEval(d, id, evaluation));
  },
  clearShapes(id: NodeId) {
    gameStore.getState().apply('Clear arrows', (d) => commands.setShapes(d, id, []));
  },
  deleteFrom(id: NodeId) {
    const parent = gameStore.getState().doc.nodes[id]?.parentId;
    if (!parent) return;
    gameStore.getState().apply(
      'Delete',
      (d) => commands.deleteNode(d, id),
      () => parent,
    );
  },
  deleteAfter(id: NodeId) {
    gameStore.getState().apply('Delete', (d) => commands.truncateAfter(d, id));
  },
  promote(id: NodeId) {
    gameStore.getState().apply('Promote variation', (d) => commands.promoteVariation(d, id));
  },
  demote(id: NodeId) {
    gameStore.getState().apply('Demote variation', (d) => commands.demoteVariation(d, id));
  },
  makeMainline(id: NodeId) {
    gameStore.getState().apply('Make main line', (d) => commands.makeMainline(d, id));
  },
  setHeader(name: string, value: string | null) {
    gameStore.getState().apply('Edit header', (d) => commands.setHeader(d, name, value));
  },
};
