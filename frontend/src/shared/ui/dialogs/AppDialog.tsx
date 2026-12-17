import { Box, Dialog, DialogActions, DialogContent, DialogTitle, useMediaQuery, useTheme } from '@mui/material';
import type React from 'react';
import { radiusTokens } from '../tokens/radii';
import { Text } from '../typography/Text';

export interface AppDialogProps {
  open: boolean;
  onClose?: () => void;
  title?: React.ReactNode;
  /** A line under the title. */
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  /** xs: a confirmation; sm: a form; md: a list or a preview. */
  size?: 'xs' | 'sm' | 'md';
  dividers?: boolean;
  /** Sends the form inside on Enter and on the submit button. */
  onSubmit?: () => void;
  'aria-labelledby'?: string;
  'data-testid'?: string;
}

/** A modal window. Full screen on a phone for forms and lists, so the keyboard does not hide them. */
export const AppDialog: React.FC<AppDialogProps> = ({
  open,
  onClose,
  title,
  description,
  actions,
  children,
  size = 'sm',
  dividers = false,
  onSubmit,
  ...props
}) => {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const fullScreen = phone && size !== 'xs';

  const body = (
    <>
      {title && (
        <DialogTitle sx={{ fontWeight: 800, fontSize: '1.25rem', px: 3, pt: 3, pb: description ? 0.5 : 1.5 }}>{title}</DialogTitle>
      )}
      {description && (
        <Box sx={{ px: 3, pb: 1.5 }}>
          <Text variant="small" tone="muted">
            {description}
          </Text>
        </Box>
      )}
      <DialogContent dividers={dividers} sx={{ px: 3, py: dividers ? 2.5 : 1 }}>
        {children}
      </DialogContent>
      {actions && <DialogActions sx={{ px: 3, pb: 3, pt: 1.5, gap: 1, flexWrap: 'wrap' }}>{actions}</DialogActions>}
    </>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth={size}
      fullWidth
      fullScreen={fullScreen}
      slotProps={{ paper: { sx: { borderRadius: fullScreen ? 0 : `${radiusTokens.lg}px`, backgroundImage: 'none' } } }}
      {...props}
    >
      {onSubmit ? (
        <Box
          component="form"
          noValidate
          onSubmit={(event: React.FormEvent) => {
            event.preventDefault();
            onSubmit();
          }}
          sx={{ display: 'contents' }}
        >
          {body}
        </Box>
      ) : (
        body
      )}
    </Dialog>
  );
};
