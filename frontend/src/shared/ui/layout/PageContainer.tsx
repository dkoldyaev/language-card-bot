import { Box } from '@mui/material';
import type React from 'react';

export interface PageContainerProps {
  children: React.ReactNode;
  'data-testid'?: string;
}

/**
 * The body of a page: its blocks (header, cards, sections) one steady gap apart.
 * Every page has the AppShell's width, so pages and the banner above them line up; the side
 * padding and the room for the phone tab bar come from the AppShell too.
 */
export const PageContainer: React.FC<PageContainerProps> = ({ children, ...props }) => (
  <Box
    className="animate-fade-in"
    sx={{ width: '100%', display: 'flex', flexDirection: 'column', gap: { xs: 2.5, md: 3 }, minWidth: 0 }}
    {...props}
  >
    {children}
  </Box>
);
