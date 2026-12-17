import { Box } from '@mui/material';
import type React from 'react';
import { type Breakpoint, type Gap, gapScale, type Responsive } from '../tokens/layout';

type Direction = 'column' | 'row';
type Align = 'start' | 'center' | 'end' | 'stretch' | 'baseline';
type Justify = 'start' | 'center' | 'end' | 'between';

const ALIGN = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline' } as const;
const JUSTIFY = { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between' } as const;

function responsive<T, R>(value: Responsive<T> | undefined, map: (v: T) => R) {
  if (value === undefined) return undefined;
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([bp, v]) => [bp, map(v as T)])) as Partial<Record<Breakpoint, R>>;
  }
  return map(value as T);
}

export interface StackProps {
  children?: React.ReactNode;
  /** Column (the default) or row; per breakpoint, e.g. `{ xs: 'column', sm: 'row' }`. */
  direction?: Responsive<Direction>;
  gap?: Responsive<Gap>;
  align?: Responsive<Align>;
  justify?: Responsive<Justify>;
  /** Lets a row break onto more lines when it runs out of room. */
  wrap?: boolean;
  /** Takes the free space of the row or column it sits in. */
  grow?: boolean;
  /** Stays its own size in the row it sits in. */
  noShrink?: boolean;
  /** Fills the width of its parent. */
  fullWidth?: boolean;
  /** Space below, for the few places where siblings are not in a Stack of their own. */
  marginBottom?: Gap;
  as?: React.ElementType;
  id?: string;
  role?: string;
  'aria-label'?: string;
  'aria-live'?: 'polite' | 'assertive' | 'off';
  'data-testid'?: string;
  [key: `data-${string}`]: string | number | boolean | undefined;
}

/** One-dimensional layout: the only way features place things next to or under each other. */
export function Stack({
  children,
  direction = 'column',
  gap = 'none',
  align,
  justify,
  wrap,
  grow,
  noShrink,
  fullWidth,
  marginBottom,
  as = 'div',
  ...rest
}: StackProps) {
  return (
    <Box
      component={as}
      sx={{
        display: 'flex',
        flexDirection: responsive(direction, (d) => d),
        gap: responsive(gap, (g) => gapScale[g]),
        alignItems: responsive(align, (a) => ALIGN[a]),
        justifyContent: responsive(justify, (j) => JUSTIFY[j]),
        flexWrap: wrap ? 'wrap' : undefined,
        flex: grow ? '1 1 0' : undefined,
        flexShrink: noShrink ? 0 : undefined,
        minWidth: grow ? 0 : undefined,
        width: fullWidth ? '100%' : undefined,
        mb: marginBottom ? gapScale[marginBottom] : undefined,
      }}
      {...rest}
    >
      {children}
    </Box>
  );
}
