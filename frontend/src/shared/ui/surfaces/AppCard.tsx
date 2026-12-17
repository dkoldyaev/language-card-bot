import { Card, CardContent, type Theme } from '@mui/material';
import type React from 'react';
import { radiusTokens } from '../tokens/radii';
import { spacingTokens } from '../tokens/spacing';

/**
 * - surface: the default card
 * - hero: the main card of a page, a little more lifted
 * - interactive: lifts on hover (a card that is one big target)
 * - flat: no shadow, for cards inside cards
 * - dashed: a placeholder ("nothing here yet")
 * - tinted: a quiet background panel inside a card (a hint box, a group of filters)
 */
export type AppCardVariant = 'surface' | 'hero' | 'interactive' | 'flat' | 'dashed' | 'tinted';
export type AppCardPadding = 'none' | 'compact' | 'normal' | 'spacious';
export type AppCardAccent = 'primary' | 'success' | 'warning' | 'danger';

export interface AppCardProps {
  children: React.ReactNode;
  variant?: AppCardVariant;
  padding?: AppCardPadding;
  /** A coloured stripe on the left edge that marks the state of what the card shows. */
  accent?: AppCardAccent;
  /** Fills the height of its grid cell, so cards in a row end on one line; a CardFooter sits at the bottom. */
  fillHeight?: boolean;
  /** Greys the card out: what it offers is not available right now. */
  dimmed?: boolean;
  /** Clips content (an image) to the rounded corners. */
  clip?: boolean;
  /** A centred card no wider than this, e.g. a form or an empty state. */
  maxWidth?: 'form' | 'content';
  as?: React.ElementType;
  onClick?: () => void;
  id?: string;
  role?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'data-testid'?: string;
  [key: `data-${string}`]: string | number | boolean | undefined;
}

const PADDING = {
  none: 0,
  compact: spacingTokens.block_inner_padding_compact,
  normal: spacingTokens.block_inner_padding_normal,
  spacious: spacingTokens.block_inner_padding_spacious,
} as const;

const ACCENT = { primary: 'primary.main', success: 'success.main', warning: 'warning.main', danger: 'error.main' } as const;

const MAX_WIDTH = { form: 480, content: 880 } as const;

const shadow = (level: 'low' | 'high') => (th: Theme) =>
  th.palette.mode === 'dark'
    ? level === 'high'
      ? '0 12px 32px rgba(0, 0, 0, 0.3)'
      : '0 6px 20px rgba(0, 0, 0, 0.3)'
    : level === 'high'
      ? '0 12px 30px rgba(23, 32, 51, 0.08)'
      : '0 4px 18px rgba(23, 32, 51, 0.04)';

function variantStyles(variant: AppCardVariant) {
  switch (variant) {
    case 'hero':
      return { boxShadow: shadow('high') };
    case 'interactive':
      return {
        boxShadow: shadow('low'),
        transition: 'transform 0.18s ease-in-out, box-shadow 0.18s ease-in-out',
        '&:hover': { transform: 'translateY(-2px)', boxShadow: shadow('high') },
      };
    case 'dashed':
      return { borderStyle: 'dashed', boxShadow: 'none' };
    case 'flat':
      return { boxShadow: 'none' };
    case 'tinted':
      return {
        boxShadow: 'none',
        borderColor: 'transparent',
        backgroundColor: (th: Theme) => (th.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.04)' : '#F8F7F3'),
        borderRadius: `${radiusTokens.lg}px`,
      };
    default:
      return { boxShadow: shadow('low') };
  }
}

export const AppCard: React.FC<AppCardProps> = ({
  variant = 'surface',
  padding = 'normal',
  accent,
  fillHeight,
  dimmed,
  clip,
  maxWidth,
  as,
  children,
  ...props
}) => {
  const p = PADDING[padding];
  return (
    <Card
      component={as ?? 'div'}
      sx={{
        borderRadius: `${radiusTokens.xl}px`,
        border: '1px solid',
        borderColor: 'divider',
        backgroundColor: 'background.paper',
        position: 'relative',
        height: fillHeight ? '100%' : undefined,
        opacity: dimmed ? 0.55 : undefined,
        overflow: clip || accent ? 'hidden' : undefined,
        width: maxWidth ? '100%' : undefined,
        maxWidth: maxWidth ? MAX_WIDTH[maxWidth] : undefined,
        mx: maxWidth ? 'auto' : undefined,
        cursor: props.onClick ? 'pointer' : undefined,
        ...(accent
          ? { '&::before': { content: '""', position: 'absolute', inset: '0 auto 0 0', width: 6, backgroundColor: ACCENT[accent] } }
          : {}),
        ...variantStyles(variant),
      }}
      {...props}
    >
      {padding === 'none' ? (
        children
      ) : (
        <CardContent
          sx={{
            p,
            '&:last-child': { pb: p },
            pl: accent ? { xs: 3, sm: 4 } : p,
            ...(fillHeight ? { height: '100%', display: 'flex', flexDirection: 'column' } : {}),
          }}
        >
          {children}
        </CardContent>
      )}
    </Card>
  );
};
