import { alpha, Box, ButtonBase } from '@mui/material';
import type React from 'react';
import { radiusTokens } from '../tokens/radii';
import { Text } from '../typography/Text';

export interface ListRowProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** In front of the text: an IconBadge, a checkbox. */
  leading?: React.ReactNode;
  /** After the text: a chip, a count, buttons. Kept on the row; the text gives way. */
  trailing?: React.ReactNode;
  /** Makes the whole row one button, e.g. to pick it. */
  onClick?: () => void;
  disabled?: boolean;
  'data-testid'?: string;
  [key: `data-${string}`]: string | number | boolean | undefined;
}

/** One item of a short list inside a card: a tinted, bordered row. */
export function ListRow({ title, subtitle, leading, trailing, onClick, disabled, ...rest }: ListRowProps) {
  return (
    <Box
      component={onClick ? ButtonBase : 'div'}
      onClick={onClick}
      disabled={onClick ? disabled : undefined}
      sx={{
        width: '100%',
        textAlign: 'left',
        transition: 'border-color 150ms ease, background-color 150ms ease',
        ...(onClick ? { '&:hover': { borderColor: 'primary.main' }, '&.Mui-disabled': { opacity: 0.6 } } : {}),
        px: 1.5,
        py: 1.25,
        minHeight: 52,
        borderRadius: `${radiusTokens.md}px`,
        border: '1px solid',
        borderColor: 'divider',
        backgroundColor: (th) => (th.palette.mode === 'dark' ? alpha(th.palette.common.white, 0.04) : '#F9FAFB'),
        display: 'flex',
        alignItems: 'center',
        gap: 1.5,
      }}
      {...rest}
    >
      {leading}
      <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
        <Text variant="label" breakWords>
          {title}
        </Text>
        {subtitle && (
          <Text variant="small" tone="muted" maxLines={2}>
            {subtitle}
          </Text>
        )}
      </Box>
      {trailing && <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1 }}>{trailing}</Box>}
    </Box>
  );
}
