import { Checkbox, FormControlLabel } from '@mui/material';
import type React from 'react';

export interface AppCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** A visible label; without it give `aria-label`. */
  label?: string;
  'aria-label'?: string;
  indeterminate?: boolean;
  disabled?: boolean;
  'data-testid'?: string;
}

/** A checkbox, with its label when it has one. The input reports `data-indeterminate`. */
export function AppCheckbox({ checked, onChange, label, indeterminate = false, disabled, 'aria-label': ariaLabel, 'data-testid': testId }: AppCheckboxProps) {
  const box = (
    <Checkbox
      checked={checked}
      indeterminate={indeterminate}
      disabled={disabled}
      size="small"
      onChange={(event) => onChange(event.target.checked)}
      slotProps={{
        input: {
          'aria-label': label ? undefined : ariaLabel,
          'data-indeterminate': indeterminate ? 'true' : 'false',
          'data-testid': testId,
        } as React.InputHTMLAttributes<HTMLInputElement>,
      }}
    />
  );
  if (!label) return box;
  return (
    <FormControlLabel
      control={box}
      label={label}
      sx={{ mr: 0, '& .MuiFormControlLabel-label': { fontSize: '0.875rem', fontWeight: 600 } }}
    />
  );
}
