import { Button, Modal, Stack, Text } from '@mantine/core';
import { positionFromFen, playUci } from '@holyoke/core';
import { gameStore, useGame, type MoveChoice } from '../state/game';

/** Asks how to add a move that differs from the game ("Ask each time" move entry). */
export function MoveEntryModal() {
  const pending = useGame((s) => s.pendingMove);
  const doc = useGame((s) => s.doc);
  const san = pending && playUci(positionFromFen(doc.nodes[pending.at]!.fen), pending.uci)?.san;
  const choose = (c: MoveChoice | null) => gameStore.getState().resolvePendingMove(c);

  return (
    <Modal opened={!!pending} onClose={() => choose(null)} title={`Add ${san ?? 'move'}`} centered>
      <Text size="sm" c="dimmed" mb="md">
        This position already has a continuation.
      </Text>
      <Stack gap="xs">
        <Button data-autofocus onClick={() => choose('variation')}>
          New variation
        </Button>
        <Button variant="default" onClick={() => choose('mainline')}>
          New main line
        </Button>
        <Button variant="default" color="red" onClick={() => choose('overwrite')}>
          Overwrite (delete the other moves)
        </Button>
      </Stack>
    </Modal>
  );
}
