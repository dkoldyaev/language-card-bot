import { Box } from '@mui/material';
import type React from 'react';
import { TONE_COLOR } from './Text';

/** A line set off by a coloured bar on its left, e.g. the translation under a definition. */
export function Callout({ tone = 'success', children, 'data-testid': testId }: { tone?: 'success' | 'primary' | 'warning'; children: React.ReactNode; 'data-testid'?: string }) {
  return (
    <Box
      component="p"
      data-testid={testId}
      sx={{ m: 0, pl: 1.5, borderLeft: '3px solid', borderColor: TONE_COLOR[tone], color: TONE_COLOR[tone], fontWeight: 600, overflowWrap: 'anywhere' }}
    >
      {children}
    </Box>
  );
}
