import { Box } from '@mui/material';
import type React from 'react';
import { AppCard } from '../surfaces/AppCard';
import { Heading } from '../typography/Heading';
import { Text } from '../typography/Text';
import { IconBadge, type IconBadgeTone } from './IconBadge';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  iconTone?: IconBadgeTone;
  title?: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  variant?: 'card' | 'dashed' | 'plain';
  'data-testid'?: string;
}

/** What a page or a list shows when there is nothing in it yet, and what to do about it. */
export const EmptyState: React.FC<EmptyStateProps> = ({ icon, iconTone = 'neutral', title, description, action, variant = 'card', ...props }) => {
  const content = (
    <Box
      sx={{
        textAlign: 'center',
        py: { xs: 4, sm: 6 },
        px: 3,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 1,
      }}
      {...props}
    >
      {icon && (
        <Box sx={{ mb: 1 }}>
          <IconBadge icon={icon} tone={iconTone} size="large" />
        </Box>
      )}
      {title && (
        <Heading size="card" as="h2" align="center">
          {title}
        </Heading>
      )}
      {description && (
        <Text variant="small" tone="muted" align="center" measure>
          {description}
        </Text>
      )}
      {action && <Box sx={{ mt: 2, display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>{action}</Box>}
    </Box>
  );

  if (variant === 'plain') return content;
  return (
    <AppCard variant={variant === 'dashed' ? 'dashed' : 'surface'} padding="none">
      {content}
    </AppCard>
  );
};
