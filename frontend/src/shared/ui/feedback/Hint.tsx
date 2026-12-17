import { Box, Tooltip } from '@mui/material';
import type React from 'react';

/** A tooltip on anything, including disabled controls and chips. */
export function Hint({ title, children, 'data-testid': testId }: { title: string; children: React.ReactNode; 'data-testid'?: string }) {
  return (
    <Tooltip title={title}>
      <Box component="span" data-testid={testId} sx={{ display: 'inline-flex', minWidth: 0, maxWidth: '100%' }}>
        {children}
      </Box>
    </Tooltip>
  );
}
