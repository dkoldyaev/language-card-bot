import { Typography } from '@mui/material';
import type React from 'react';

/** Colours text may take; each follows the light and dark theme. */
export type Tone = 'default' | 'muted' | 'primary' | 'secondary' | 'success' | 'warning' | 'danger' | 'inherit';

export const TONE_COLOR: Record<Tone, string | undefined> = {
  default: 'text.primary',
  muted: 'text.secondary',
  primary: 'primary.main',
  secondary: 'secondary.main',
  success: 'success.main',
  warning: 'warning.main',
  danger: 'error.main',
  inherit: 'inherit',
};

const VARIANTS = {
  /** Running text. */
  body: { variant: 'body1', sx: {} },
  /** Secondary text: descriptions under titles, helper lines. */
  small: { variant: 'body2', sx: {} },
  /** The smallest text: hints, counts, legends. */
  caption: { variant: 'caption', sx: { display: 'block', lineHeight: 1.5 } },
  /** Uppercase label above a title or a group ("YOUR DECK IS READY"). */
  eyebrow: { variant: 'overline', sx: { display: 'block', fontWeight: 800 } },
  /** A short bold line that names a block or an item. */
  label: { variant: 'subtitle2', sx: { fontWeight: 800, lineHeight: 1.4 } },
} as const;

export type TextVariant = keyof typeof VARIANTS;

export interface TextProps {
  children?: React.ReactNode;
  variant?: TextVariant;
  tone?: Tone;
  weight?: 'regular' | 'bold';
  align?: 'left' | 'center' | 'right';
  /** Cuts the text after this many lines with an ellipsis. */
  maxLines?: number;
  /** Keeps very long words (a pasted URL, a long compound) inside their box. */
  breakWords?: boolean;
  /** A readable line length for long paragraphs. */
  measure?: boolean;
  as?: React.ElementType;
  id?: string;
  'data-testid'?: string;
  [key: `data-${string}`]: string | number | boolean | undefined;
}

/** All text that is not a heading. */
export function Text({
  children,
  variant = 'body',
  tone = 'default',
  weight,
  align,
  maxLines,
  breakWords,
  measure,
  as,
  ...rest
}: TextProps) {
  const spec = VARIANTS[variant];
  return (
    <Typography
      variant={spec.variant}
      component={as ?? (variant === 'caption' || variant === 'eyebrow' ? 'span' : 'p')}
      sx={{
        ...spec.sx,
        color: variant === 'eyebrow' && tone === 'default' ? 'primary.main' : TONE_COLOR[tone],
        fontWeight: weight === 'bold' ? 700 : weight === 'regular' ? 400 : undefined,
        textAlign: align,
        maxWidth: measure ? 560 : undefined,
        overflowWrap: breakWords ? 'anywhere' : undefined,
        ...(maxLines
          ? { display: '-webkit-box', WebkitLineClamp: maxLines, WebkitBoxOrient: 'vertical', overflow: 'hidden' }
          : {}),
      }}
      {...rest}
    >
      {children}
    </Typography>
  );
}
