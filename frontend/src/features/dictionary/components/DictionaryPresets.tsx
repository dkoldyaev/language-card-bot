import LayersRoundedIcon from '@mui/icons-material/LayersRounded';
import { useMemo, useState } from 'react';
import { useTranslation } from '../../../shared/i18n';
import { AppCard, AppChip, AppSelect, CardHeader, EmptyState, Grid, IconBadge, Notice, Stack } from '../../../shared/ui';
import useStore, { type DictionaryItem, } from '../../../store/useStore';
import PresetCard from '../../presets/components/PresetCard';
import { useApplyPreset } from '../../presets/hooks/useApplyPreset';
import type { PresetDefinitionItem, PresetItem, WordDefinitionPresetItem } from '../../presets/types';

interface DictionaryPresetsProps {
  dictionary?: DictionaryItem;
  onPresetApplied?: (preset: PresetItem) => void;
}

export default function DictionaryPresets({ dictionary, onPresetApplied }: DictionaryPresetsProps) {
  const { t } = useTranslation();

  const { apply: handleApply, applyingId, error, setError, successMessage, setSuccessMessage } = useApplyPreset(dictionary, onPresetApplied);

  const [selectedLevel, setSelectedLevel] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');

  const currentWords = useStore((state) => state.dictionary);
  const storePresets = useStore((state) => state.presets);

  const targetLang = dictionary?.targetLanguage;

  const presets = useMemo(() => {
    if (!targetLang) return [];
    return storePresets.filter((p: PresetItem) => (p.for_language || p.forLanguage)?.toLowerCase() === targetLang.toLowerCase());
  }, [storePresets, targetLang]);

  const { allTags, allLevels } = useMemo(() => {
    const tags = new Set<string>();
    const levels = new Set<string>();
    presets.forEach(p => {
      if (Array.isArray(p.body)) {
        p.body.forEach((item: WordDefinitionPresetItem) => {
          if (Array.isArray(item.definitions)) {
            item.definitions.forEach((def: PresetDefinitionItem) => {
              if (def && typeof def === 'object') {
                if (Array.isArray(def.tags)) def.tags.forEach((t: string) => {tags.add(t.toLowerCase())});
                if (Array.isArray(def.levels)) def.levels.forEach((l: string) => {levels.add(l.toUpperCase())});
              }
            });
          }
        });
      }
    });
    return {
      allTags: Array.from(tags).sort(),
      allLevels: Array.from(levels).sort(),
    };
  }, [presets]);

  const filteredPresets = useMemo(() => {
    return presets.filter(p => {
      const pTags = new Set<string>();
      const pLevels = new Set<string>();
      if (Array.isArray(p.body)) {
        p.body.forEach((item: WordDefinitionPresetItem) => {
          if (Array.isArray(item.definitions)) {
            item.definitions.forEach((def: PresetDefinitionItem) => {
              if (def && typeof def === 'object') {
                if (Array.isArray(def.tags)) def.tags.forEach((t: string) => {pTags.add(t.toLowerCase())});
                if (Array.isArray(def.levels)) def.levels.forEach((l: string) => {pLevels.add(l.toUpperCase())});
              }
            });
          }
        });
      }

      if (selectedLevel !== 'all' && !pLevels.has(selectedLevel.toUpperCase())) return false;
      if (selectedTag !== 'all' && !pTags.has(selectedTag.toLowerCase())) return false;

      return true;
    });
  }, [presets, selectedLevel, selectedTag]);

  if (!dictionary) return null;

  const words = (body: PresetItem['body']): WordDefinitionPresetItem[] => {
    return Array.isArray(body) ? body : [];
  };

  return (
    <AppCard variant="tinted" padding="normal" data-testid="dictionary-presets-section">
      <CardHeader
        icon={<IconBadge icon={<LayersRoundedIcon />} />}
        title={t('presets.availablePresetsTitle')}
        badges={
          <>
            <AppChip variant="lang" label={dictionary.targetLanguage.toUpperCase()} />
            {presets.length > 0 && <AppChip variant="count" label={t('presets.readyBadge', { count: presets.length })} />}
          </>
        }
        subtitle={t('presets.curatedPacksDesc')}
      />
      <Stack gap="md">
        {presets.length > 0 && (allLevels.length > 0 || allTags.length > 0) && (
          <Stack direction={{ xs: 'column', sm: 'row' }} gap="sm">
            {allLevels.length > 0 && (
              <AppSelect
                size="small"
                label={t('presets.filterByLevel')}
                value={selectedLevel}
                onChange={setSelectedLevel}
                options={[{ value: 'all', label: t('presets.allLevels') }, ...allLevels.map((level) => ({ value: level, label: level }))]}
              />
            )}
            {allTags.length > 0 && (
              <AppSelect
                size="small"
                label={t('presets.filterByTag')}
                value={selectedTag}
                onChange={setSelectedTag}
                options={[{ value: 'all', label: t('presets.allTags') }, ...allTags.map((tag) => ({ value: tag, label: tag }))]}
              />
            )}
          </Stack>
        )}

        {error && (
          <Notice tone="error" onClose={() => setError(null)}>
            {error}
          </Notice>
        )}
        {successMessage && (
          <Notice tone="success" onClose={() => setSuccessMessage(null)}>
            {successMessage}
          </Notice>
        )}

        {presets.length === 0 ? (
          <EmptyState variant="dashed" description={t('presets.noPresetsForDeck', { lang: dictionary.targetLanguage.toUpperCase() })} />
        ) : (
          <Grid columns={{ xs: 1, md: presets.length > 1 ? 2 : 1 }}>
            {filteredPresets.map((preset) => {
              const presetWords = words(preset.body);
              const isAlreadyInDictionary =
                presetWords.length > 0 &&
                presetWords.every((pw) => currentWords.some((cw) => cw.text.toLowerCase() === pw.word.toLowerCase()));

              return (
                <PresetCard
                  key={preset.id}
                  preset={preset}
                  onAddToCurrentDictionary={handleApply}
                  isAdding={applyingId === preset.id}
                  isAlreadyInDictionary={isAlreadyInDictionary}
                />
              );
            })}
          </Grid>
        )}
      </Stack>
    </AppCard>
  );
}
