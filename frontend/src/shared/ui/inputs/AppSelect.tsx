import { MenuItem } from '@mui/material';
import type { ControlSize } from '../tokens/layout';
import { AppTextField } from './AppTextField';

export interface SelectOption<V extends string | number> {
  value: V;
  label: string;
  disabled?: boolean;
}

export interface AppSelectProps<V extends string | number> {
  label: string;
  value: V | '';
  options: SelectOption<V>[];
  onChange: (value: V) => void;
  size?: ControlSize;
  disabled?: boolean;
  /** `auto` keeps a steady width that fits most labels; `full` fills the row. */
  width?: 'auto' | 'full';
  helperText?: string;
  /** Test id on the native input, which holds the selected value. */
  inputTestId?: string;
  'data-testid'?: string;
}

/** A labelled drop-down with the same height as the other controls of its size. */
export function AppSelect<V extends string | number>({
  label,
  value,
  options,
  onChange,
  size = 'medium',
  disabled,
  width = 'auto',
  helperText,
  inputTestId,
  ...rest
}: AppSelectProps<V>) {
  return (
    <AppTextField
      select
      size={size}
      label={label}
      value={value}
      disabled={disabled}
      helperText={helperText}
      fullWidth={width === 'full'}
      onChange={(event) => {
        const match = options.find((option) => String(option.value) === String(event.target.value));
        if (match) onChange(match.value);
      }}
      slotProps={{ htmlInput: inputTestId ? { 'data-testid': inputTestId } : undefined }}
      {...rest}
    >
      {options.map((option) => (
        <MenuItem key={String(option.value)} value={option.value} disabled={option.disabled}>
          {option.label}
        </MenuItem>
      ))}
    </AppTextField>
  );
}
