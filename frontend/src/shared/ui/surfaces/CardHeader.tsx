import { Box } from '@mui/material';
import type React from 'react';
import { Heading } from '../typography/Heading';
import { Text } from '../typography/Text';

export interface CardHeaderProps {
  title: React.ReactNode;
  /** The heading level in the page outline; it does not change the look. */
  titleAs?: 'h2' | 'h3' | 'h4';
  subtitle?: React.ReactNode;
  /** An IconBadge in front of the title. */
  icon?: React.ReactNode;
  /** Buttons or a link on the right; under the title on a phone when there is no room. */
  action?: React.ReactNode;
  /** Small chips beside the title, e.g. a language or a count. */
  badges?: React.ReactNode;
}

/** The top of a card: optional icon, title with optional badges and subtitle, optional action. */
export function CardHeader({ title, titleAs = 'h3', subtitle, icon, action, badges }: CardHeaderProps) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
      {icon}
      <Box sx={{ flex: '1 1 160px', minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Heading size="card" as={titleAs}>
            {title}
          </Heading>
          {badges}
        </Box>
        {subtitle && (
          <Text variant="small" tone="muted">
            {subtitle}
          </Text>
        )}
      </Box>
      {action && <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1, alignSelf: 'center' }}>{action}</Box>}
    </Box>
  );
}

/** The bottom row of a card, under a thin line: secondary actions on the left, the main one on the right. */
export function CardFooter({ start, end }: { start?: React.ReactNode; end?: React.ReactNode }) {
  return (
    <Box
      sx={{
        mt: 'auto',
        pt: 1.5,
        borderTop: '1px solid',
        borderColor: 'divider',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1,
        flexWrap: 'wrap',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>{start}</Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, ml: 'auto' }}>{end}</Box>
    </Box>
  );
}
