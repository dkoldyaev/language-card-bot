import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import { IconButton, InputAdornment } from '@mui/material';
import type React from 'react';
import { AppTextField, type AppTextFieldProps } from './AppTextField';

export interface AppSearchInputProps extends Omit<AppTextFieldProps, 'value' | 'onChange'> {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  clearLabel?: string;
}

/** A search field with a magnifier and a clear button. */
export const AppSearchInput: React.FC<AppSearchInputProps> = ({ value, onChange, onClear, clearLabel = 'Clear search', ...props }) => (
  <AppTextField
    value={value}
    onChange={(event) => onChange(event.target.value)}
    slotProps={{
      input: {
        startAdornment: (
          <InputAdornment position="start">
            <SearchRoundedIcon fontSize="small" color="action" />
          </InputAdornment>
        ),
        endAdornment:
          value && onClear ? (
            <InputAdornment position="end">
              <IconButton size="small" onClick={onClear} aria-label={clearLabel}>
                <CloseRoundedIcon fontSize="small" />
              </IconButton>
            </InputAdornment>
          ) : undefined,
      },
    }}
    {...props}
  />
);
