import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded';
import type React from 'react';
import { useState } from 'react';
import { useTranslation } from '../../../shared/i18n';
import {
  AppButton,
  AppCard,
  AppChip,
  AppDialog,
  AppIconButton,
  CardFooter,
  Heading,
  Hint,
  ListRow,
  Stack,
  Text,
} from '../../../shared/ui';
import type { PresetDefinitionItem, PresetItem, WordDefinitionPresetItem } from '../types';

interface PresetCardProps {
  preset: PresetItem;
  /** Показывать кнопку добавления в словарь */
  onAddToDictionary?: (preset: PresetItem) => void;
  /** Идёт ли добавление этого пресета сейчас */
  isAdding?: boolean;
  /** Уже добавлен (неактивная кнопка) */
  isAdded?: boolean;
  /** Нет совместимых словарей — полностью неактивный пресет */
  isIncompatible?: boolean;
  /** Для страницы словаря — кнопка "добавить в текущий словарь" */
  onAddToCurrentDictionary?: (preset: PresetItem) => void;
  /** Для страницы словаря — уже добавлен в текущий словарь */
  isAlreadyInDictionary?: boolean;
  /** Показывать admin-кнопки */
  adminActions?: React.ReactNode;
  /** Скрыть язык и тип набора — когда язык уже выбран, а тип ничего не говорит новичку */
  hideMeta?: boolean;
}

function getWords(body: PresetItem['body']): WordDefinitionPresetItem[] {
  return Array.isArray(body) ? body : [];
}

export default function PresetCard({
  preset,
  onAddToDictionary,
  isAdding,
  isAdded,
  isIncompatible,
  onAddToCurrentDictionary,
  isAlreadyInDictionary,
  adminActions,
  hideMeta,
}: PresetCardProps) {
  const { t } = useTranslation();
  const [previewOpen, setPreviewOpen] = useState(false);

  const presetWords = getWords(preset.body);
  const previewWords = presetWords.slice(0, 5);
  const remainingCount = presetWords.length - previewWords.length;
  const langCode = (preset.for_language || preset.forLanguage || '').toLowerCase();

  const getLangLabel = (code: string) => {
    const key = `languages.${code.toLowerCase()}`;
    const translated = t(key);
    return translated !== key ? translated : code.toUpperCase();
  };

  const addBtnTooltipText = isIncompatible ? t('presets.noCompatibleDictionaries') : isAdded ? t('presets.alreadyAdded') : '';
  const doneIcon = <CheckCircleRoundedIcon fontSize="small" />;

  const addBtn = onAddToDictionary ? (
    <Hint title={addBtnTooltipText}>
      <AppButton
        size="small"
        startIcon={isAdded ? doneIcon : <AddRoundedIcon />}
        loading={isAdding}
        disabled={isAdded || isIncompatible}
        onClick={() => onAddToDictionary(preset)}
      >
        {isAdded ? t('presets.alreadyAdded') : isAdding ? t('presets.addingToDeckBtn') : t('presets.addToDictionaryBtn')}
      </AppButton>
    </Hint>
  ) : onAddToCurrentDictionary ? (
    <AppButton
      size="small"
      startIcon={isAlreadyInDictionary ? doneIcon : <AddRoundedIcon />}
      loading={isAdding}
      disabled={isAlreadyInDictionary}
      onClick={() => onAddToCurrentDictionary(preset)}
      data-testid={`apply-preset-btn-${preset.id}`}
    >
      {isAlreadyInDictionary ? t('presets.alreadyAdded') : isAdding ? t('presets.addingToDeckBtn') : t('presets.addToDeckBtn')}
    </AppButton>
  ) : null;

  const definitionsOf = (item: WordDefinitionPresetItem) =>
    item.definitions
      ?.map((d: PresetDefinitionItem) => (typeof d === 'string' ? d : d && typeof d === 'object' && typeof d.text === 'string' ? d.text : ''))
      .filter(Boolean)
      .join('; ') || t('presets.noDefinitions');

  return (
    <>
      <AppCard data-testid={`preset-card-${preset.id}`} variant="interactive" padding="compact" fillHeight dimmed={isIncompatible}>
        <Stack gap="sm" marginBottom="md">
          {!hideMeta && (
            <Stack direction="row" justify="between" align="start" gap="xs">
              <AppChip variant="lang" label={getLangLabel(langCode)} />
              <AppChip variant="default" label={preset.type} />
            </Stack>
          )}
          <Stack gap="xxs">
            <Heading size="item" as="h4">
              {preset.title}
            </Heading>
            {preset.description && (
              <Text variant="small" tone="muted" maxLines={2}>
                {preset.description}
              </Text>
            )}
            <Text variant="caption" tone="muted">
              {t('presets.containsWords', { count: presetWords.length })}
            </Text>
          </Stack>
          <Stack direction="row" gap="xs" wrap align="center">
            {previewWords.map((item) => (
              <AppChip key={item.word} variant="word" label={item.word} />
            ))}
            {remainingCount > 0 && (
              <Text variant="caption" tone="muted">
                {t('presets.moreWords', { count: remainingCount })}
              </Text>
            )}
          </Stack>
        </Stack>
        <CardFooter
          start={
            <AppIconButton size="small" tooltip={t('presets.previewWordsBtn')} onClick={() => setPreviewOpen(true)}>
              <VisibilityRoundedIcon fontSize="small" />
            </AppIconButton>
          }
          end={
            <>
              {adminActions}
              {addBtn}
            </>
          }
        />
      </AppCard>

      <AppDialog
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        size="sm"
        title={preset.title}
        description={
          <>
            {preset.description && <>{preset.description}<br /></>}
            {t('presets.previewLangInfo', { lang: langCode.toUpperCase(), count: presetWords.length })}
          </>
        }
        dividers
        actions={
          <>
            <AppButton variant="ghost" onClick={() => setPreviewOpen(false)}>
              {t('presets.closeBtn')}
            </AppButton>
            {addBtn}
          </>
        }
      >
        <Stack gap="xs">
          {presetWords.map((item) => (
            <ListRow key={item.word} title={item.word} subtitle={definitionsOf(item)} />
          ))}
        </Stack>
      </AppDialog>
    </>
  );
}
