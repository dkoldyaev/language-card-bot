import { alpha, Chip, type ChipProps, type Theme } from '@mui/material';
import type React from 'react';
import { colorTokens } from '../tokens/colors';
import { radiusTokens } from '../tokens/radii';

/**
 * - default: a neutral tag
 * - word: a word of the learner's, outlined
 * - lang: a language code
 * - count: a small number next to a title
 * - success / warning / danger / info: a state ("2 definitions", "Not loaded", …)
 * - preset: marks something that came from a ready set
 * - primary / secondary: a filled highlight
 */
export type AppChipVariant =
  | 'default'
  | 'word'
  | 'lang'
  | 'count'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'preset'
  | 'primary'
  | 'secondary';

export interface AppChipProps extends Omit<ChipProps, 'variant' | 'sx' | 'style' | 'className' | 'color' | 'size'> {
  variant?: AppChipVariant;
  size?: 'small' | 'medium';
}

const tinted = (palette: 'success' | 'warning' | 'error' | 'info' | 'primary') => ({
  backgroundColor: (th: Theme) => alpha(th.palette[palette].main, th.palette.mode === 'dark' ? 0.2 : 0.12),
  color: (th: Theme) => (th.palette.mode === 'dark' ? th.palette[palette].light : th.palette[palette].dark),
  fontWeight: 750,
});

function variantStyles(variant: AppChipVariant) {
  switch (variant) {
    case 'word':
      return {
        backgroundColor: 'background.paper',
        border: '1px solid',
        borderColor: 'divider',
        fontWeight: 650,
        '&.MuiChip-clickable:hover': { borderColor: 'primary.main' },
      };
    case 'lang':
      return tinted('primary');
    case 'count':
      return { ...tinted('primary'), minWidth: 24 };
    case 'success':
      return tinted('success');
    case 'warning':
      return tinted('warning');
    case 'danger':
      return tinted('error');
    case 'info':
      return tinted('info');
    case 'preset':
      return {
        backgroundColor: (th: Theme) =>
          th.palette.mode === 'dark' ? colorTokens.learningStatus.preset.darkBg : colorTokens.learningStatus.preset.lightBg,
        color: (th: Theme) => (th.palette.mode === 'dark' ? '#C4B5FD' : colorTokens.learningStatus.preset.color),
        fontWeight: 700,
        // Preset titles are long ("Preset EN - food (A1) - 25 words"); the tooltip has the rest.
        maxWidth: { xs: 120, sm: 160 },
      };
    case 'primary':
      return { backgroundColor: 'primary.main', color: '#FFFFFF', fontWeight: 700 };
    case 'secondary':
      return { backgroundColor: 'secondary.main', color: '#FFFFFF', fontWeight: 700 };
    default:
      return {
        backgroundColor: (th: Theme) => (th.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.08)' : '#F1F3F7'),
        color: 'text.primary',
        fontWeight: 650,
      };
  }
}

/** A short label: a tag, a state, a language, a count. Every variant has its size's height and font, so chips in a row line up. */
export const AppChip: React.FC<AppChipProps> = ({ variant = 'default', size = 'small', ...props }) => (
  <Chip
    size={size}
    sx={{
      borderRadius: `${radiusTokens.sm}px`,
      maxWidth: '100%',
      // MUI leaves an icon 4px from the edge and the label 8px: give the icon the label's inset,
      // so the chip's edges match, with a 4px gap before the text.
      '& .MuiChip-icon': { color: 'inherit', ml: size === 'small' ? '8px' : '12px', mr: '-4px' },
      ...variantStyles(variant),
    }}
    {...props}
  />
);
