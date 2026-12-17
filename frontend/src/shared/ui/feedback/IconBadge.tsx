import { alpha, Box, type Theme } from '@mui/material';
import type React from 'react';
import { colorTokens } from '../tokens/colors';

const SIZES = { small: 32, medium: 40, large: 56 } as const;

/** `streak` and `preset` are the learning colours of a streak and of a ready set of words. */
export type IconBadgeTone = 'primary' | 'secondary' | 'success' | 'warning' | 'danger' | 'info' | 'streak' | 'preset' | 'neutral';

const PALETTE = { primary: 'primary', secondary: 'secondary', success: 'success', warning: 'warning', danger: 'error', info: 'info' } as const;
const FIXED = { streak: colorTokens.learningStatus.streak.color, preset: colorTokens.learningStatus.preset.color } as const;

function toneColor(th: Theme, tone: Exclude<IconBadgeTone, 'neutral'>) {
  return tone === 'streak' || tone === 'preset' ? FIXED[tone] : th.palette[PALETTE[tone]].main;
}

export interface IconBadgeProps {
  icon: React.ReactNode;
  tone?: IconBadgeTone;
  size?: keyof typeof SIZES;
}

/** An icon on a tinted circle that names a card or a block. Always round, always centred. */
export function IconBadge({ icon, tone = 'primary', size = 'medium' }: IconBadgeProps) {
  const px = SIZES[size];
  return (
    <Box
      aria-hidden
      sx={{
        width: px,
        height: px,
        minWidth: px,
        flexShrink: 0,
        borderRadius: '50%',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: (th) => (tone === 'neutral' ? th.palette.text.secondary : toneColor(th, tone)),
        backgroundColor: (th) =>
          tone === 'neutral' ? th.palette.action.hover : alpha(toneColor(th, tone), th.palette.mode === 'dark' ? 0.2 : 0.1),
        '& .MuiSvgIcon-root': { fontSize: size === 'large' ? 28 : size === 'small' ? 18 : 22 },
      }}
    >
      {icon}
    </Box>
  );
}
