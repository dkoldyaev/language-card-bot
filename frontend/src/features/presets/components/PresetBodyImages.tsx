import { useEffect, useMemo, useState } from 'react';
import apiClient, { imageSrc } from '../../../shared/api/client';
import { useTranslation } from '../../../shared/i18n';
import { ImageViewer, LoadingState, Stack, Text, Thumbnail } from '../../../shared/ui';
import type { QuizCardImageItem } from '../../../store/useStore';
import type { WordDefinitionPresetItem } from '../types';

/** The body when it is a JSON array, otherwise null (the editor shows its own JSON error on save). */
function parseBody(body: string): WordDefinitionPresetItem[] | null {
  try {
    const parsed: unknown = JSON.parse(body);
    return Array.isArray(parsed) ? (parsed as WordDefinitionPresetItem[]) : null;
  } catch {
    return null;
  }
}

/**
 * The pictures each definition of a preset body names, read from the JSON being edited. Removing
 * one takes its id out of the JSON, so the change is saved with the preset.
 */
export default function PresetBodyImages({ body, onChange }: { body: string; onChange: (body: string) => void }) {
  const { t } = useTranslation();
  const [images, setImages] = useState<Map<number, QuizCardImageItem>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<QuizCardImageItem | null>(null);

  const items = useMemo(() => parseBody(body), [body]);
  const ids = useMemo(
    () => [...new Set((items ?? []).flatMap((item) => (item.definitions ?? []).flatMap((def) => def.images ?? [])))],
    [items],
  );
  const missing = ids.filter((id) => !images.has(id));
  const missingKey = missing.join(',');

  useEffect(() => {
    if (missingKey === '') return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    apiClient
      .get<{ images: QuizCardImageItem[] }>('/preset/images', { params: { ids: missingKey }, signal: controller.signal })
      .then((res) => {
        setImages((prev) => {
          const next = new Map(prev);
          for (const image of res.data.images) next.set(image.id, image);
          return next;
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [missingKey]);

  if (items === null) {
    return <Text variant="small" tone="muted">{t('presets.imagesBodyInvalid')}</Text>;
  }

  const remove = (wordIndex: number, defIndex: number, imageId: number) => {
    const next = items.map((item, wi) =>
      wi !== wordIndex
        ? item
        : {
            ...item,
            definitions: item.definitions.map((def, di) =>
              di !== defIndex ? def : { ...def, images: (def.images ?? []).filter((id) => id !== imageId) },
            ),
          },
    );
    onChange(JSON.stringify(next, null, 2));
  };

  const rows = items.flatMap((item, wordIndex) =>
    (item.definitions ?? []).flatMap((def, defIndex) =>
      def.images && def.images.length > 0 ? [{ item, def, wordIndex, defIndex, imageIds: def.images }] : [],
    ),
  );

  return (
    <Stack gap="md" data-testid="preset-body-images">
      {error && <Text variant="small" tone="danger">{error}</Text>}
      {rows.length === 0 ? (
        <Text variant="small" tone="muted">{t('presets.noImagesInBody')}</Text>
      ) : (
        rows.map(({ item, def, wordIndex, defIndex, imageIds }) => (
          <Stack key={`${wordIndex}-${defIndex}`} gap="xs">
            <Text variant="small" breakWords>
              <strong>{item.word}</strong> — {def.text}
            </Text>
            <Stack direction="row" gap="sm" wrap>
              {imageIds.map((id) => {
                const image = images.get(id);
                if (!image) {
                  return loading ? <LoadingState key={id} size="inline" /> : (
                    <Text key={id} variant="caption" tone="muted">#{id}</Text>
                  );
                }
                return (
                  <Thumbnail
                    key={id}
                    src={imageSrc(image)}
                    alt={def.text}
                    onOpen={() => setOpened(image)}
                    onRemove={() => remove(wordIndex, defIndex, id)}
                    removeLabel={t('presets.removeImage')}
                  />
                );
              })}
            </Stack>
          </Stack>
        ))
      )}
      <ImageViewer
        src={opened ? imageSrc(opened) : null}
        alt={t('common.showImages')}
        credit={opened}
        onClose={() => setOpened(null)}
        closeLabel={t('quiz.closeImagePreview')}
      />
    </Stack>
  );
}
