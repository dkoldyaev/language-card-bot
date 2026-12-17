import { alpha, Box, Tooltip, Typography } from '@mui/material';
import { colorTokens } from '../tokens/colors';

export interface Bar {
  key: string;
  /** Under the bar, e.g. a weekday. */
  label: string;
  value: number;
  /** Drawn in the full colour, e.g. today. */
  highlighted?: boolean;
  tooltip: string;
}

export interface BarChartProps {
  bars: Bar[];
  /** The value the tallest bar is at least scaled to, so a few cards do not fill the chart. */
  minScale: number;
  'aria-label': string;
}

/** A small column chart with the value above each bar and its label below. */
export function BarChart({ bars, minScale, 'aria-label': ariaLabel }: BarChartProps) {
  const max = Math.max(minScale, ...bars.map((bar) => bar.value));
  return (
    <Box role="img" aria-label={ariaLabel} sx={{ display: 'flex', alignItems: 'flex-end', gap: 1, height: 132, px: 0.5 }}>
      {bars.map((bar) => (
        <Tooltip key={bar.key} title={bar.tooltip} arrow>
          <Box sx={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' }}>
            <Typography
              component="span"
              sx={{ fontSize: '0.7rem', fontWeight: 700, mb: 0.5, color: bar.value > 0 ? 'text.primary' : 'transparent' }}
            >
              {bar.value}
            </Typography>
            <Box
              sx={{
                width: '100%',
                maxWidth: 28,
                height: `${Math.max((bar.value / max) * 100, 6)}%`,
                borderRadius: '6px 6px 2px 2px',
                transition: 'background-color 0.2s ease',
                backgroundColor: (th) =>
                  bar.highlighted
                    ? th.palette.primary.main
                    : bar.value > 0
                      ? alpha(th.palette.primary.main, 0.55)
                      : th.palette.mode === 'dark'
                        ? 'rgba(255, 255, 255, 0.08)'
                        : '#E5E7EB',
                '&:hover': { backgroundColor: colorTokens.hero.accent },
              }}
            />
            <Typography
              component="span"
              sx={{
                mt: 1,
                fontSize: '0.72rem',
                fontWeight: bar.highlighted ? 800 : 500,
                color: bar.highlighted ? 'primary.main' : 'text.secondary',
                maxWidth: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {bar.label}
            </Typography>
          </Box>
        </Tooltip>
      ))}
    </Box>
  );
}
