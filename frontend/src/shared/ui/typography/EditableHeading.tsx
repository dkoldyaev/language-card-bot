import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import { Box } from '@mui/material';
import { useState } from 'react';
import { AppIconButton } from '../buttons/AppIconButton';
import { AppTextField } from '../inputs/AppTextField';
import { Heading } from './Heading';

export interface EditableHeadingProps {
  value: string;
  /** Resolves when the new value is saved; a rejection keeps the field open with the typed text. */
  onSave: (value: string) => Promise<void>;
  /** False shows a plain heading, e.g. while there is nothing to rename. */
  editable: boolean;
  labels: { edit: string; save: string; cancel: string; field: string };
  testIds?: { edit?: string; save?: string; cancel?: string; field?: string };
}

/**
 * A page title that can be renamed in place: a pencil opens a field with the current text,
 * Enter or the check mark saves, Escape or the cross cancels.
 */
export function EditableHeading({ value, onSave, editable, labels, testIds = {} }: EditableHeadingProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (draft === null || saving) return;
    const next = draft.trim();
    if (!next || next === value) {
      setDraft(null);
      return;
    }
    setSaving(true);
    try {
      await onSave(next);
      setDraft(null);
    } catch {
      // The caller reports the failure; the field stays open so the text is not lost.
    } finally {
      setSaving(false);
    }
  };

  if (draft === null) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
        <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          <Heading size="page" as="h1">
            {value}
          </Heading>
        </Box>
        {editable && (
          <AppIconButton size="small" tooltip={labels.edit} onClick={() => setDraft(value)} data-testid={testIds.edit}>
            <EditRoundedIcon fontSize="small" />
          </AppIconButton>
        )}
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, maxWidth: 560 }}>
      <AppTextField
        size="large"
        autoFocus
        value={draft}
        disabled={saving}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.target.select()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void save();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            setDraft(null);
          }
        }}
        slotProps={{ htmlInput: { 'aria-label': labels.field, 'data-testid': testIds.field } }}
      />
      <AppIconButton tone="primary" tooltip={labels.save} onClick={() => void save()} disabled={saving} data-testid={testIds.save}>
        <CheckRoundedIcon />
      </AppIconButton>
      <AppIconButton tooltip={labels.cancel} onClick={() => setDraft(null)} disabled={saving} data-testid={testIds.cancel}>
        <CloseRoundedIcon />
      </AppIconButton>
    </Box>
  );
}
