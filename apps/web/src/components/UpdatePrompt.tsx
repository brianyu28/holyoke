import { useEffect } from 'react';
import { Button, Group, Paper, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { flushAutosave } from '../files/autosave';
import styles from './UpdatePrompt.module.scss';

const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * Registers the service worker. When a new version has been downloaded, offers to reload into
 * it (after saving the open file to the library), rather than switching under the user.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // long-lived tabs and installed apps: look for updates now and then
      if (registration) setInterval(() => void registration.update(), CHECK_EVERY_MS);
    },
  });

  useEffect(() => {
    if (!offlineReady) return;
    notifications.show({ message: 'Holyoke is ready to work offline.', autoClose: 4000 });
    setOfflineReady(false);
  }, [offlineReady, setOfflineReady]);

  if (!needRefresh) return null;
  return (
    <Paper className={styles.prompt} shadow="md" withBorder role="alert">
      <Text size="sm">A new version of Holyoke is ready.</Text>
      <Group gap="xs" justify="flex-end" mt="xs">
        <Button size="xs" variant="default" onClick={() => setNeedRefresh(false)}>
          Later
        </Button>
        <Button
          size="xs"
          onClick={async () => {
            await flushAutosave();
            await updateServiceWorker(true);
          }}
        >
          Reload
        </Button>
      </Group>
    </Paper>
  );
}
