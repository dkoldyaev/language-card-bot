import { Box } from '@mui/material';
import type React from 'react';
import { type Breakpoint, type Gap, gapScale, type Responsive } from '../tokens/layout';

/**
 * Named page layouts, so the same split looks the same everywhere:
 * - `mainAside`: a wide main column and a narrower one beside it from `lg` up.
 */
const LAYOUTS = {
  mainAside: { xs: '1fr', lg: 'minmax(0, 1.45fr) minmax(0, 1fr)' },
} as const;

export interface GridProps {
  children?: React.ReactNode;
  /** Equal columns, per breakpoint: `{ xs: 1, md: 2 }`. */
  columns?: Responsive<number>;
  /** Columns as wide as fit, each at least this many pixels: a gallery of cards. */
  minColumnWidth?: number;
  layout?: keyof typeof LAYOUTS;
  gap?: Gap;
  /** `start` keeps each item its own height; by default items in a row share it. */
  align?: 'stretch' | 'start';
  'data-testid'?: string;
}

/** Two-dimensional layout: columns of cards, stats side by side, a main column and an aside. */
export function Grid({ children, columns, minColumnWidth, layout, gap = 'md', align = 'stretch', ...rest }: GridProps) {
  let template: string | Partial<Record<Breakpoint, string>> | undefined;
  if (layout) {
    template = LAYOUTS[layout];
  } else if (minColumnWidth) {
    template = `repeat(auto-fill, minmax(min(${minColumnWidth}px, 100%), 1fr))`;
  } else if (typeof columns === 'object') {
    template = Object.fromEntries(Object.entries(columns).map(([bp, n]) => [bp, `repeat(${n}, minmax(0, 1fr))`]));
  } else {
    template = `repeat(${columns ?? 1}, minmax(0, 1fr))`;
  }

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: template, gap: gapScale[gap], alignItems: align }} {...rest}>
      {children}
    </Box>
  );
}
