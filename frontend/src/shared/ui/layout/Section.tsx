import { Box } from '@mui/material';
import type React from 'react';
import { Heading } from '../typography/Heading';
import { Text } from '../typography/Text';

export interface SectionProps {
  title?: React.ReactNode;
  /** Small chips after the title, e.g. a count. */
  badge?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  'data-testid'?: string;
}

/** A titled part of a page; sections are spaced evenly by the Stack they sit in. */
export const Section: React.FC<SectionProps> = ({ title, badge, description, action, children, ...props }) => (
  <Box component="section" {...props}>
    {(title || action) && (
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap', mb: 2 }}>
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {title && (
              <Heading size="section" as="h2">
                {title}
              </Heading>
            )}
            {badge}
          </Box>
          {description && (
            <Text variant="small" tone="muted">
              {description}
            </Text>
          )}
        </Box>
        {action}
      </Box>
    )}
    {children}
  </Box>
);
