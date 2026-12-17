import { Box } from '@mui/material';
import type React from 'react';
import { Heading } from '../typography/Heading';
import { Text } from '../typography/Text';

export interface PageHeaderProps {
  overline?: React.ReactNode;
  title: React.ReactNode;
  /** Something next to the title, e.g. an edit button. */
  titleAddon?: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Buttons on the right; under the title on a phone. */
  action?: React.ReactNode;
  /** Chips next to the overline. */
  badge?: React.ReactNode;
}

/** The title block at the top of every page. */
export const PageHeader: React.FC<PageHeaderProps> = ({ overline, title, titleAddon, subtitle, action, badge }) => (
  <Box
    component="header"
    sx={{
      mb: { xs: 0.5, md: 1 },
      display: 'flex',
      flexDirection: { xs: 'column', sm: action ? 'row' : 'column' },
      justifyContent: 'space-between',
      alignItems: { xs: 'stretch', sm: action ? 'flex-end' : 'flex-start' },
      gap: 2,
    }}
  >
    <Box sx={{ minWidth: 0, flex: 1 }}>
      {overline && (
        <Box sx={{ mb: 0.5, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Text variant="eyebrow" tone="inherit">
            {overline}
          </Text>
          {badge}
        </Box>
      )}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Heading size="page" as="h1">
          {title}
        </Heading>
        {titleAddon}
      </Box>
      {subtitle && (
        <Box sx={{ mt: 1 }}>
          <Text tone="muted" measure>
            {subtitle}
          </Text>
        </Box>
      )}
    </Box>
    {action && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', flexShrink: 0 }}>{action}</Box>}
  </Box>
);
