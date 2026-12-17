import { Typography } from '@mui/material';
import type React from 'react';
import { TONE_COLOR, type Tone } from './Text';

/**
 * Heading sizes, from the page title down to the name of an item in a list. The serif face is
 * for the two biggest; smaller headings use the text face so dense cards stay calm.
 */
const SIZES = {
  page: { variant: 'h1', sx: { fontSize: { xs: '2.1rem', sm: '2.75rem' }, fontWeight: 800, lineHeight: 1.12 } },
  hero: { variant: 'h2', sx: { fontSize: { xs: '1.75rem', sm: '2.2rem' }, fontWeight: 800, lineHeight: 1.15 } },
  section: { variant: 'h3', sx: { fontSize: { xs: '1.35rem', sm: '1.6rem' }, fontWeight: 750, lineHeight: 1.2 } },
  card: { variant: 'h6', sx: { fontSize: '1.05rem', fontWeight: 800, lineHeight: 1.35 } },
  item: { variant: 'subtitle1', sx: { fontSize: '1rem', fontWeight: 800, lineHeight: 1.35 } },
  /** A big figure: a count on a stat card. */
  figure: { variant: 'h3', sx: { fontSize: { xs: '1.9rem', sm: '2.2rem' }, fontWeight: 800, lineHeight: 1.1 } },
} as const;

export type HeadingSize = keyof typeof SIZES;

export interface HeadingProps {
  children?: React.ReactNode;
  size: HeadingSize;
  /** The document level, which is independent of the look: `h1`…`h4`, or `p` for figures. */
  as: 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'span';
  tone?: Tone;
  align?: 'left' | 'center';
  id?: string;
  'data-testid'?: string;
}

export function Heading({ children, size, as, tone = 'default', align, ...rest }: HeadingProps) {
  const spec = SIZES[size];
  return (
    <Typography
      variant={spec.variant}
      component={as}
      sx={{ ...spec.sx, color: TONE_COLOR[tone], textAlign: align, overflowWrap: 'anywhere' }}
      {...rest}
    >
      {children}
    </Typography>
  );
}
