import { Box } from '@mui/material';
import type React from 'react';

const MAX_WIDTHS = { narrow: 760, default: 1120, wide: 1280 } as const;

export interface PageContainerProps {
  size?: keyof typeof MAX_WIDTHS;
  children: React.ReactNode;
  'data-testid'?: string;
}

/**
 * The body of a page: centred, and its blocks (header, cards, sections) one steady gap apart.
 * The side padding and the room for the phone tab bar come from the AppShell.
 */
export const PageContainer: React.FC<PageContainerProps> = ({ size = 'default', children, ...props }) => (
  <Box
    className="animate-fade-in"
    sx={{ maxWidth: MAX_WIDTHS[size], width: '100%', mx: 'auto', display: 'flex', flexDirection: 'column', gap: { xs: 2.5, md: 3 }, minWidth: 0 }}
    {...props}
  >
    {children}
  </Box>
);
