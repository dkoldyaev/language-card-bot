import { Box, Link, Divider as MuiDivider, useMediaQuery, useTheme } from '@mui/material';
import type React from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { type Gap, gapScale } from '../tokens/layout';

/** A thin line between groups. */
export function Divider({ spacing = 'md' }: { spacing?: Gap }) {
  return <MuiDivider sx={{ my: gapScale[spacing] }} />;
}

export interface TextLinkProps {
  /** An address inside the app. */
  to: string;
  children: React.ReactNode;
  'data-testid'?: string;
}

/** A link inside running text. */
export function TextLink({ to, children, ...rest }: TextLinkProps) {
  return (
    <Link component={RouterLink} to={to} underline="always" sx={{ fontWeight: 700 }} {...rest}>
      {children}
    </Link>
  );
}

export interface FormProps {
  onSubmit: () => void;
  children: React.ReactNode;
  gap?: Gap;
  'aria-label'?: string;
  'data-testid'?: string;
}

/** A form whose fields stack with a steady gap; Enter submits it. */
export function Form({ onSubmit, children, gap = 'md', ...rest }: FormProps) {
  return (
    <Box
      component="form"
      noValidate
      onSubmit={(event: React.FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
      sx={{ display: 'flex', flexDirection: 'column', gap: gapScale[gap] }}
      {...rest}
    >
      {children}
    </Box>
  );
}

/** Whether the screen is phone-sized, for the few choices that are not just layout. */
export function useIsPhone() {
  const theme = useTheme();
  return useMediaQuery(theme.breakpoints.down('sm'));
}

/** Whether the dark theme is showing (chosen, or followed from the system). */
export function useIsDarkMode() {
  return useTheme().palette.mode === 'dark';
}

/** Text only screen readers see, e.g. a label for an icon-only control. */
export function VisuallyHidden({ children }: { children: React.ReactNode }) {
  return (
    <Box
      component="span"
      sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}
    >
      {children}
    </Box>
  );
}

/**
 * A whole screen with one column in its middle, as wide as a form: a start error, a recovery
 * step, the sign-in form. Everything in it, a header row included, shares that width.
 */
export function CenteredScreen({ children }: { children: React.ReactNode }) {
  return (
    <Box sx={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Box sx={{ width: '100%', maxWidth: 480 }}>{children}</Box>
    </Box>
  );
}
