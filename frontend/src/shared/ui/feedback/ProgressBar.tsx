import { Box, LinearProgress } from '@mui/material';
import { colorTokens } from '../tokens/colors';

export type ProgressTone = 'primary' | 'success' | 'warning';

export interface ProgressBarProps {
  /** 0–100. */
  value: number;
  tone?: ProgressTone;
  'aria-label'?: string;
}

/** Progress towards a goal. */
export function ProgressBar({ value, tone = 'primary', ...rest }: ProgressBarProps) {
  return (
    <LinearProgress
      variant="determinate"
      color={tone}
      value={Math.max(0, Math.min(100, value))}
      sx={{ height: 8, borderRadius: 4 }}
      {...rest}
    />
  );
}

/** Learning states have fixed colours across the app: the bar, the legend and the chips agree. */
export type LearningState = 'mastered' | 'learning' | 'new' | 'attention';

const STATE_COLOR: Record<LearningState, string> = {
  mastered: colorTokens.learningStatus.mastered.color,
  learning: colorTokens.learningStatus.learning.color,
  new: '#9CA3AF',
  attention: colorTokens.learningStatus.attention.color,
};

/** Parts of a whole side by side in one bar, e.g. mastered / learning / new words. */
export function SegmentedBar({ segments, 'aria-label': ariaLabel }: { segments: { state: LearningState; value: number }[]; 'aria-label'?: string }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  return (
    <Box
      role="img"
      aria-label={ariaLabel}
      sx={{
        display: 'flex',
        height: 10,
        borderRadius: 5,
        overflow: 'hidden',
        backgroundColor: (th) => (th.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.08)' : '#F3F4F6'),
      }}
    >
      {segments.map((segment) => (
        <Box
          key={segment.state}
          sx={{ width: `${total > 0 ? (segment.value / total) * 100 : 0}%`, backgroundColor: STATE_COLOR[segment.state] }}
        />
      ))}
    </Box>
  );
}

/** The coloured dot of a legend entry; put the label next to it in a row. */
export function LegendDot({ state }: { state: LearningState }) {
  return <Box aria-hidden sx={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, backgroundColor: STATE_COLOR[state] }} />;
}
