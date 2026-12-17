import { Alert, AlertTitle, Box } from '@mui/material';
import type React from 'react';

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

export interface NoticeProps {
  tone: NoticeTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
  /** Buttons under the text; on a phone they wrap rather than squeeze the text. */
  actions?: React.ReactNode;
  /** One action beside the text, as in a page-wide banner. Moves under the text on a phone. */
  sideAction?: React.ReactNode;
  onClose?: () => void;
  /** Hides the tone icon, for notices nested in a card that already says what they are about. */
  plain?: boolean;
  role?: 'alert' | 'status';
  'data-testid'?: string;
  [key: `data-${string}`]: string | number | boolean | undefined;
}

/** A message in a tinted box: a tip, a success, a warning or an error, with optional actions. */
export function Notice({ tone, title, children, actions, sideAction, onClose, plain, role, ...rest }: NoticeProps) {
  return (
    <Alert
      severity={tone}
      icon={plain ? false : undefined}
      onClose={onClose}
      role={role}
      action={sideAction}
      sx={{
        borderRadius: '14px',
        alignItems: 'flex-start',
        flexWrap: sideAction ? 'wrap' : undefined,
        textAlign: 'left',
        '& .MuiAlert-message': { flex: '1 1 220px', minWidth: 0, overflowWrap: 'anywhere' },
        '& .MuiAlert-action': sideAction ? { ml: 'auto', mr: 0, pl: { xs: 0, sm: 2 }, alignSelf: 'center' } : undefined,
      }}
      {...rest}
    >
      {title && <AlertTitle sx={{ fontWeight: 800 }}>{title}</AlertTitle>}
      {children}
      {actions && <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mt: 1.5 }}>{actions}</Box>}
    </Alert>
  );
}
