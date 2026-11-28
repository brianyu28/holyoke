import type { ReactNode } from 'react';
import { ActionIcon, Tooltip, type ActionIconProps } from '@mantine/core';

/** A small icon button with a tooltip, for view toolbars. */
export function ToolButton({
  label,
  onClick,
  disabled,
  size,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  size?: ActionIconProps['size'];
  children: ReactNode;
}) {
  return (
    <Tooltip label={label} openDelay={400}>
      <ActionIcon
        variant="subtle"
        color="gray"
        size={size}
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
      >
        {children}
      </ActionIcon>
    </Tooltip>
  );
}
