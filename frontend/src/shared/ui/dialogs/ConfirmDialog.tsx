import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { AppButton } from '../buttons/AppButton';
import { Text } from '../typography/Text';
import { AppDialog } from './AppDialog';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message?: React.ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  variant?: 'danger' | 'primary';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks before something that cannot be undone. The confirm button is red for deleting. */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  variant = 'danger',
  loading = false,
  onConfirm,
  onCancel,
}) => (
  <AppDialog
    open={open}
    onClose={!loading ? onCancel : undefined}
    size="xs"
    title={title}
    data-testid="confirm-dialog"
    actions={
      <>
        <AppButton variant="ghost" onClick={onCancel} disabled={loading} data-testid="confirm-dialog-cancel">
          {cancelLabel}
        </AppButton>
        <AppButton variant={variant === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading} data-testid="confirm-dialog-confirm">
          {confirmLabel}
        </AppButton>
      </>
    }
  >
    {typeof message === 'string' ? <Text tone="muted">{message}</Text> : message}
  </AppDialog>
);

export type ConfirmOptions = Omit<ConfirmDialogProps, 'open' | 'loading' | 'onConfirm' | 'onCancel'>;

/**
 * A promise-based confirmation, in place of `window.confirm`:
 * `if (await confirm({...})) remove();`. Render the returned `dialog` once in the component.
 */
export function useConfirm(): { confirm: (options: ConfirmOptions) => Promise<boolean>; dialog: React.ReactNode } {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((answer: boolean) => void) | null>(null);

  const confirm = useCallback((next: ConfirmOptions) => {
    resolver.current?.(false);
    setOptions(next);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const answer = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setOptions(null);
  };

  const dialog = options ? <ConfirmDialog open {...options} onConfirm={() => answer(true)} onCancel={() => answer(false)} /> : null;
  return { confirm, dialog };
}
