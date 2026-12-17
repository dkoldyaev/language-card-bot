import { alpha, Box, type Theme } from '@mui/material';
import type React from 'react';
import { radiusTokens } from '../tokens/radii';

export type ResultTone = 'success' | 'warning' | 'danger';

const PALETTE = { success: 'success', warning: 'warning', danger: 'error' } as const;

export interface ResultBannerProps {
  tone: ResultTone;
  /** A small uppercase line, e.g. "Your answer". */
  overline: string;
  value: React.ReactNode;
  /** The verdict, e.g. "Correct!". */
  verdict: string;
  'data-testid'?: string;
  [key: `data-${string}`]: string | number | boolean | undefined;
}

/** The outcome of an answer: what was answered and whether it was right. */
export function ResultBanner({ tone, overline, value, verdict, ...rest }: ResultBannerProps) {
  const color = (th: Theme) => th.palette[PALETTE[tone]].main;
  return (
    <Box
      className="animate-scale-in"
      role="status"
      sx={{
        display: 'flex',
        alignItems: { xs: 'flex-start', sm: 'center' },
        flexDirection: { xs: 'column', sm: 'row' },
        gap: 1.25,
        p: 2,
        borderRadius: `${radiusTokens.md}px`,
        border: '1px solid',
        borderColor: (th) => alpha(color(th), 0.3),
        backgroundColor: (th) => alpha(color(th), th.palette.mode === 'dark' ? 0.18 : 0.08),
      }}
      {...rest}
    >
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Box component="span" sx={{ display: 'block', color, fontSize: '0.75rem', fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase' }}>
          {overline}
        </Box>
        <Box component="p" sx={{ m: 0, fontWeight: 800, overflowWrap: 'anywhere' }}>
          {value}
        </Box>
      </Box>
      <Box
        component="span"
        sx={{ px: 1.25, py: 0.5, borderRadius: `${radiusTokens.sm}px`, backgroundColor: 'background.paper', color, fontWeight: 800, fontSize: '0.875rem' }}
      >
        {verdict}
      </Box>
    </Box>
  );
}
