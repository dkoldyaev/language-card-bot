import { Grid, Notice, Stack } from '../../../shared/ui';
import type { DictionaryItem } from '../../../store/useStore';
import PresetCard from '../../presets/components/PresetCard';
import { useApplyPreset } from '../../presets/hooks/useApplyPreset';
import type { PresetItem } from '../../presets/types';

/** The quickest start: a ready set of words for the language being learnt, added in one click. */
export default function StarterPresets({
  dictionary,
  presets,
  onApplied,
}: {
  dictionary: DictionaryItem;
  presets: PresetItem[];
  onApplied: () => void;
}) {
  const { apply, applyingId, error, setError } = useApplyPreset(dictionary, onApplied);

  return (
    <Stack gap="md" data-testid="starter-presets">
      {error && (
        <Notice tone="error" onClose={() => setError(null)}>
          {error}
        </Notice>
      )}
      <Grid columns={{ xs: 1, md: presets.length > 1 ? 2 : 1 }}>
        {presets.map((preset) => (
          <PresetCard
            key={preset.id}
            preset={preset}
            onAddToCurrentDictionary={apply}
            isAdding={applyingId === preset.id}
            isAlreadyInDictionary={false}
            hideMeta
          />
        ))}
      </Grid>
    </Stack>
  );
}
