import { Box, TextField, type TextFieldProps } from '@mui/material';
import type React from 'react';
import { type ControlSize, controlHeights } from '../tokens/layout';
import { radiusTokens } from '../tokens/radii';

export interface AppTextFieldProps extends Omit<TextFieldProps, 'variant' | 'size' | 'sx' | 'style' | 'className' | 'color'> {
  /** The same heights as AppButton, so a field and its button line up. */
  size?: ControlSize;
  /** A fixed-width face, for code or JSON. */
  monospace?: boolean;
}

/** Text input. Single-line fields have the height of their size; multiline ones grow. */
export const AppTextField: React.FC<AppTextFieldProps> = ({ size = 'medium', fullWidth = true, multiline, select, monospace, ...props }) => {
  const height = controlHeights[size];
  // Where the label of an empty field sits for this height (MUI only places it for 40px and 56px).
  const labelOffset = Math.round((height - 23) / 2);
  return (
    <TextField
      variant="outlined"
      size={size === 'large' ? 'medium' : 'small'}
      fullWidth={fullWidth}
      multiline={multiline}
      select={select}
      sx={{
        // A select fitting its value would change width with every choice.
        minWidth: select && !fullWidth ? 180 : undefined,
        '& .MuiOutlinedInput-root': {
          borderRadius: `${radiusTokens.md}px`,
          backgroundColor: 'background.paper',
          ...(multiline ? {} : { height }),
          ...(monospace ? { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '0.875rem' } : {}),
        },
        ...(multiline
          ? {}
          : { '& .MuiInputLabel-root:not(.MuiInputLabel-shrink)': { transform: `translate(14px, ${labelOffset}px) scale(1)` } }),
      }}
      {...props}
    />
  );
};

/**
 * A field and the button that submits it, in one row: the field takes the room, the button keeps
 * its size, and both share their height.
 */
export function FieldWithAction({ field, action }: { field: React.ReactNode; action: React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
      <Box sx={{ flex: '1 1 0', minWidth: 0 }}>{field}</Box>
      <Box sx={{ flexShrink: 0 }}>{action}</Box>
    </Box>
  );
}
