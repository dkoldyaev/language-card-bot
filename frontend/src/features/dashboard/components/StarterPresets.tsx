import { Alert, Box } from '@mui/material';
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
    <Box data-testid="starter-presets">
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: presets.length > 1 ? 'repeat(2, 1fr)' : '1fr' }, gap: 2 }}>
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
      </Box>
    </Box>
  );
}
