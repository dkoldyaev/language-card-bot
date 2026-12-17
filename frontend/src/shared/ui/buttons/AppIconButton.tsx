import { alpha, IconButton, type IconButtonProps, Tooltip } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import type React from 'react';
import { controlHeights } from '../tokens/layout';

export interface AppIconButtonProps extends Omit<IconButtonProps, 'sx' | 'style' | 'className' | 'color' | 'size'> {
  /** Shown on hover; also the accessible name when no aria-label is given. */
  tooltip?: string;
  tooltipPlacement?: 'top' | 'bottom' | 'left' | 'right';
  variant?: 'ghost' | 'outlined' | 'subtle';
  /** `danger` for deleting. */
  tone?: 'default' | 'primary' | 'danger';
  /** small: inside a list row; medium: next to fields and buttons. */
  size?: 'small' | 'medium';
}

const TONE = { default: 'text.secondary', primary: 'primary.main', danger: 'error.main' } as const;

/** A round button with only an icon. Always has an accessible name. */
export const AppIconButton: React.FC<AppIconButtonProps> = ({
  tooltip,
  tooltipPlacement = 'top',
  variant = 'ghost',
  tone = 'default',
  size = 'medium',
  children,
  ...props
}) => {
  const dimension = size === 'small' ? 32 : controlHeights.medium;
  const button = (
    <IconButton
      aria-label={props['aria-label'] ?? tooltip}
      sx={{
        width: dimension,
        height: dimension,
        minWidth: dimension,
        minHeight: dimension,
        borderRadius: '50%',
        color: TONE[tone],
        transition: 'background-color 150ms ease, border-color 150ms ease',
        '& .MuiSvgIcon-root': { fontSize: size === 'small' ? 18 : 22 },
        ...(variant === 'outlined'
          ? {
              border: '1px solid',
              borderColor: 'divider',
              backgroundColor: 'background.paper',
              '&:hover': {
                borderColor: 'primary.main',
                backgroundColor: (th: Theme) => alpha(th.palette.primary.main, th.palette.mode === 'dark' ? 0.12 : 0.06),
              },
            }
          : variant === 'subtle'
            ? { backgroundColor: 'action.hover', '&:hover': { backgroundColor: 'action.selected' } }
            : {
                '&:hover': {
                  backgroundColor: (th: Theme) =>
                    alpha(tone === 'danger' ? th.palette.error.main : th.palette.primary.main, th.palette.mode === 'dark' ? 0.14 : 0.07),
                },
              }),
      }}
      {...props}
    >
      {children}
    </IconButton>
  );

  if (!tooltip) return button;
  return (
    <Tooltip title={tooltip} placement={tooltipPlacement}>
      {props.disabled ? <span>{button}</span> : button}
    </Tooltip>
  );
};
