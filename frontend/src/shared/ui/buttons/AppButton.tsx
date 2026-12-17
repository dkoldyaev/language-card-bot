import { alpha, Box, Button, type ButtonProps, CircularProgress } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import type React from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { controlHeights } from '../tokens/layout';
import { radiusTokens } from '../tokens/radii';

/**
 * - primary: the main action of a screen or a form
 * - secondary: the one call to action of the page (coral), e.g. "Start a quiz"
 * - outline: a second action next to a primary one
 * - ghost: a quiet action, e.g. "Cancel"
 * - danger: deletes something
 * - link: an action that reads like a link inside a card header or a line of text
 */
export type AppButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'link';

export interface AppButtonProps extends Omit<ButtonProps, 'variant' | 'sx' | 'style' | 'className' | 'color' | 'size'> {
  variant?: AppButtonVariant;
  size?: 'small' | 'medium' | 'large';
  loading?: boolean;
  children: React.ReactNode;
  component?: React.ElementType;
  /** An address in the app: the button becomes a link to it. */
  to?: string;
  /** Full width on a phone, its own width from `sm` up. */
  fullWidthOnMobile?: boolean;
  /** On a phone shows only the icon; the label stays as the accessible name (give `aria-label`). */
  iconOnlyOnPhone?: boolean;
}

const PADDING = { small: 1.75, medium: 2.5, large: 3.5 } as const;

function variantStyles(variant: AppButtonVariant) {
  switch (variant) {
    case 'secondary':
      return { backgroundColor: 'secondary.main', color: '#FFFFFF', '&:hover': { backgroundColor: 'secondary.dark' } };
    case 'danger':
      return { backgroundColor: 'error.main', color: '#FFFFFF', '&:hover': { backgroundColor: 'error.dark' } };
    case 'outline':
      return {
        backgroundColor: 'background.paper',
        color: 'text.primary',
        border: '1px solid',
        borderColor: 'divider',
        '&:hover': {
          borderColor: 'primary.main',
          backgroundColor: (th: Theme) => alpha(th.palette.primary.main, th.palette.mode === 'dark' ? 0.12 : 0.05),
        },
      };
    case 'ghost':
      return {
        backgroundColor: 'transparent',
        color: 'text.secondary',
        '&:hover': { backgroundColor: 'action.hover', color: 'text.primary' },
      };
    case 'link':
      return {
        backgroundColor: 'transparent',
        color: 'primary.main',
        minHeight: 0,
        px: 1,
        py: 0.5,
        '&:hover': { backgroundColor: (th: Theme) => alpha(th.palette.primary.main, 0.06) },
      };
    default:
      return {
        backgroundColor: 'primary.main',
        color: '#FFFFFF',
        '&:hover': { backgroundColor: 'primary.dark' },
      };
  }
}

export const AppButton: React.FC<AppButtonProps> = ({
  variant = 'primary',
  size = 'medium',
  loading = false,
  disabled,
  children,
  startIcon,
  endIcon,
  fullWidthOnMobile,
  iconOnlyOnPhone,
  component,
  ...props
}) => (
  <Button
    component={component ?? (props.to ? RouterLink : 'button')}
    disabled={disabled || loading}
    aria-busy={loading || undefined}
    startIcon={!loading ? startIcon : undefined}
    endIcon={loading ? <CircularProgress size={size === 'small' ? 14 : 18} color="inherit" /> : endIcon}
    sx={{
      borderRadius: `${radiusTokens.md}px`,
      minHeight: controlHeights[size],
      fontWeight: 700,
      textTransform: 'none',
      letterSpacing: 0,
      px: PADDING[size],
      transition: 'background-color 160ms ease, border-color 160ms ease, color 160ms ease',
      width: fullWidthOnMobile ? { xs: '100%', sm: 'auto' } : undefined,
      ...(iconOnlyOnPhone
        ? { minWidth: { xs: controlHeights[size], sm: 64 }, px: { xs: 0, sm: PADDING[size] }, '& .MuiButton-icon': { mx: { xs: 0, sm: undefined } } }
        : {}),
      ...variantStyles(variant),
      // Disabled buttons keep their shape and read as unavailable rather than as a second colour.
      '&.Mui-disabled': {
        opacity: 0.5,
        ...(variant === 'primary' || variant === 'secondary' || variant === 'danger'
          ? { backgroundColor: variant === 'primary' ? 'primary.main' : variant === 'secondary' ? 'secondary.main' : 'error.main', color: '#FFFFFF' }
          : {}),
      },
    }}
    {...props}
  >
    {iconOnlyOnPhone ? <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>{children}</Box> : children}
  </Button>
);
