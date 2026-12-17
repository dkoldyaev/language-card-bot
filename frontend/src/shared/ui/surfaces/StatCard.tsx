import { Box } from '@mui/material';
import type React from 'react';
import { IconBadge, type IconBadgeTone } from '../feedback/IconBadge';
import { ProgressBar, type ProgressTone } from '../feedback/ProgressBar';
import { Heading } from '../typography/Heading';
import { Text } from '../typography/Text';
import { AppCard } from './AppCard';

export interface StatCardProps {
  icon: React.ReactNode;
  tone?: IconBadgeTone;
  title: string;
  value: React.ReactNode;
  subtitle?: React.ReactNode;
  /** 0–100: shows a bar under the value instead of the subtitle. */
  progress?: number;
  progressTone?: ProgressTone;
  'data-testid'?: string;
}

/** One figure with its label: words learnt, today's cards, the streak. */
export const StatCard: React.FC<StatCardProps> = ({ icon, tone = 'primary', title, value, subtitle, progress, progressTone, ...props }) => (
  <AppCard padding="compact" fillHeight {...props}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
      <IconBadge icon={icon} tone={tone} />
      <Text variant="eyebrow" tone="muted">
        {title}
      </Text>
    </Box>
    <Heading size="card" as="p">
      {value}
    </Heading>
    {progress !== undefined ? (
      <Box sx={{ mt: 1.25 }}>
        <ProgressBar value={progress} tone={progressTone} />
      </Box>
    ) : (
      subtitle && (
        <Text variant="caption" tone="muted">
          {subtitle}
        </Text>
      )
    )}
  </AppCard>
);

/** A big number with its label under it, for a few figures side by side inside a card. */
export function InlineStat({ value, label, 'data-testid': testId }: { value: React.ReactNode; label: React.ReactNode; 'data-testid'?: string }) {
  return (
    <Box data-testid={testId}>
      <Heading size="figure" as="p" tone="primary">
        {value}
      </Heading>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </Box>
  );
}
