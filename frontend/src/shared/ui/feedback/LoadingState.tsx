import { Box, CircularProgress } from '@mui/material';
import type React from 'react';
import { Text } from '../typography/Text';

export interface LoadingStateProps {
  message?: string;
  /** `page` fills most of the screen; `block` is the height of a card. */
  size?: 'page' | 'block' | 'inline';
  'data-testid'?: string;
}

const MIN_HEIGHT = { page: '40vh', block: 160, inline: 0 } as const;

/** A spinner with an optional line saying what is loading. */
export const LoadingState: React.FC<LoadingStateProps> = ({ message, size = 'page', ...props }) => (
  <Box
    role="status"
    sx={{
      display: 'flex',
      flexDirection: size === 'inline' ? 'row' : 'column',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: MIN_HEIGHT[size],
      py: size === 'inline' ? 0 : 6,
      gap: size === 'inline' ? 1 : 2,
    }}
    {...props}
  >
    <CircularProgress size={size === 'inline' ? 16 : 36} />
    {message && (
      <Text variant="small" tone="muted">
        {message}
      </Text>
    )}
  </Box>
);

/** A small spinner inside a line of text or a chip. */
export function InlineSpinner() {
  return <CircularProgress size={12} color="inherit" />;
}
