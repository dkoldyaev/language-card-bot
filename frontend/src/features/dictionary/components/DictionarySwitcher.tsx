import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import { AppButton, AppChip, SelectablePill, Stack } from '../../../shared/ui';
import type { DictionaryItem } from '../../../store/useStore';

interface DictionarySwitcherProps {
  dictionaries: DictionaryItem[];
  activeDictionaryId: number | null;
  onSelectDictionary: (dictId: number) => void;
  /** Omitted when the user may not create another dictionary. */
  onOpenCreateDialog?: () => void;
  onDeleteDictionary?: (dictId: number, name: string) => void;
}

export default function DictionarySwitcher({
  dictionaries,
  activeDictionaryId,
  onSelectDictionary,
  onOpenCreateDialog,
  onDeleteDictionary,
}: DictionarySwitcherProps) {
  const { t } = useTranslation();
  return (
    <Stack direction="row" align="center" justify="between" gap="sm" wrap data-testid="dictionary-page-switcher">
      <Stack direction="row" align="center" gap="xs" wrap>
        {dictionaries.map((dict) => {
          const isSelected = dict.id === activeDictionaryId;
          return (
            <SelectablePill
              key={dict.id}
              data-testid={`dict-tab-${dict.id}`}
              label={dict.name}
              selected={isSelected}
              onSelect={() => onSelectDictionary(dict.id)}
              badges={
                <>
                  <AppChip variant="lang" label={`${dict.targetLanguage.toUpperCase()} → ${dict.baseLanguage.toUpperCase()}`} />
                  {isSelected && <AppChip variant="success" label={t('dictionary.activeBadge')} title={t('dictionary.activeTooltip')} />}
                </>
              }
              onRemove={onDeleteDictionary ? () => onDeleteDictionary(dict.id, dict.name) : undefined}
              removeLabel={t('dictionary.deleteDictTooltip', { name: dict.name })}
            />
          );
        })}
      </Stack>

      {onOpenCreateDialog && (
        <AppButton variant="outline" size="small" startIcon={<AddRoundedIcon />} onClick={onOpenCreateDialog}>
          {t('dictionary.newDictionaryBtn')}
        </AppButton>
      )}
    </Stack>
  );
}
