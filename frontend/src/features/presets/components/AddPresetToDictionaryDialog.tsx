import AddRoundedIcon from '@mui/icons-material/AddRounded';
import BookRoundedIcon from '@mui/icons-material/BookRounded';
import { useTranslation } from '../../../shared/i18n';
import { AppButton, AppChip, AppDialog, EmptyState, InlineSpinner, ListRow, Stack } from '../../../shared/ui';
import type { DictionaryItem } from '../../../store/useStore';
import type { PresetItem } from '../types';

interface AddPresetToDictionaryDialogProps {
  open: boolean;
  preset: PresetItem | null;
  dictionaries: DictionaryItem[];
  /** id словарей в которые идёт добавление */
  addingToDictionaryId: number | null;
  onClose: () => void;
  onSelectDictionary: (preset: PresetItem, dictionary: DictionaryItem) => void;
}

export default function AddPresetToDictionaryDialog({
  open,
  preset,
  dictionaries,
  addingToDictionaryId,
  onClose,
  onSelectDictionary,
}: AddPresetToDictionaryDialogProps) {
  const { t } = useTranslation();

  if (!preset) return null;

  const presetLang = (preset.for_language || preset.forLanguage || '').toLowerCase();
  const compatibleDicts = dictionaries.filter((d) => d.targetLanguage.toLowerCase() === presetLang);

  const getLangLabel = (code: string) => {
    const key = `languages.${code.toLowerCase()}`;
    const translated = t(key);
    return translated !== key ? translated : code.toUpperCase();
  };

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      size="xs"
      title={t('presets.chooseDictionaryTitle')}
      description={t('presets.chooseDictionarySubtitle', { preset: preset.title })}
      actions={
        <AppButton variant="ghost" onClick={onClose}>
          {t('common.cancel')}
        </AppButton>
      }
    >
      {compatibleDicts.length === 0 ? (
        <EmptyState
          variant="plain"
          icon={<BookRoundedIcon />}
          title={t('presets.noCompatibleDictionaries')}
          description={t('presets.createDictionaryHint', { lang: getLangLabel(presetLang) })}
        />
      ) : (
        <Stack gap="xs">
          {compatibleDicts.map((dict) => {
            const isAdding = addingToDictionaryId === dict.id;
            return (
              <ListRow
                key={dict.id}
                onClick={() => onSelectDictionary(preset, dict)}
                disabled={isAdding}
                title={dict.name}
                subtitle={`${getLangLabel(dict.targetLanguage)} → ${getLangLabel(dict.baseLanguage)}`}
                trailing={isAdding ? <InlineSpinner /> : <AppChip variant="primary" icon={<AddRoundedIcon />} label={t('presets.addToDictionaryBtn')} />}
              />
            );
          })}
        </Stack>
      )}
    </AppDialog>
  );
}
