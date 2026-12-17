/**
 * Layout scales the design system components take as props, so features pick a step on a
 * scale instead of writing numbers.
 */

/** Gaps between items, in MUI spacing units (8px). */
export const gapScale = {
  none: 0,
  xxs: 0.5, // 4px: icon and its label
  xs: 1, // 8px: chips, buttons in a row
  sm: 1.5, // 12px: lines of a compact block
  md: 2, // 16px: form fields, cards in a column
  lg: 3, // 24px: blocks inside a card or page
  xl: 4, // 32px: page sections
} as const;

export type Gap = keyof typeof gapScale;

/**
 * Heights every control of one size shares, so a field and the button next to it always line
 * up (a 56px MUI field beside a 44px button was the classic mismatch).
 */
export const controlHeights = {
  small: 36,
  medium: 44,
  large: 52,
} as const;

export type ControlSize = keyof typeof controlHeights;

/** Breakpoint names the responsive props accept. */
export type Breakpoint = 'xs' | 'sm' | 'md' | 'lg';
export type Responsive<T> = T | Partial<Record<Breakpoint, T>>;
