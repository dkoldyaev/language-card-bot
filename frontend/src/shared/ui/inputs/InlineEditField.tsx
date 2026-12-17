import { Box } from '@mui/material';
import { AppButton } from '../buttons/AppButton';
import { AppTextField } from './AppTextField';

export interface InlineEditFieldProps {
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  saveLabel: string;
  cancelLabel: string;
  /** The field's accessible name. */
  label: string;
  placeholder?: string;
  saving?: boolean;
  multiline?: boolean;
}

/** Edits one line of text where it is shown: Enter saves, Escape cancels. */
export function InlineEditField({ value, onChange, onSave, onCancel, saveLabel, cancelLabel, label, placeholder, saving, multiline }: InlineEditFieldProps) {
  return (
    <Box
      component="form"
      noValidate
      onSubmit={(event: React.FormEvent) => {
        event.preventDefault();
        if (value.trim()) onSave();
      }}
      sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 1, width: '100%' }}
    >
      <Box sx={{ flex: '1 1 240px', minWidth: 0 }}>
        <AppTextField
          size="small"
          autoFocus
          multiline={multiline}
          value={value}
          placeholder={placeholder}
          disabled={saving}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              onCancel();
            }
          }}
          slotProps={{ htmlInput: { 'aria-label': label } }}
        />
      </Box>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <AppButton type="submit" size="small" loading={saving} disabled={!value.trim()}>
          {saveLabel}
        </AppButton>
        <AppButton variant="ghost" size="small" onClick={onCancel} disabled={saving}>
          {cancelLabel}
        </AppButton>
      </Box>
    </Box>
  );
}
