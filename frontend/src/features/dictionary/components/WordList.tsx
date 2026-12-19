import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import MenuBookRoundedIcon from '@mui/icons-material/MenuBookRounded';
import SearchOffRoundedIcon from '@mui/icons-material/SearchOffRounded';
import { useEffect, useState } from 'react';
import apiClient, { imageSrc } from '../../../shared/api/client';
import StatusChip from '../../../shared/components/StatusChip';
import WordDefinitionsProblem from '../../../shared/components/WordDefinitionsProblem';
import { useTranslation } from '../../../shared/i18n';
import { trackEvent } from '../../../shared/lib/analytics';
import {
  AppButton,
  AppCheckbox,
  AppChip,
  AppIconButton,
  AppSearchInput,
  Divider,
  EmptyState,
  ExpandableCard,
  Hint,
  ImageCreditList,
  ImageViewer,
  InlineEditField,
  LoadingState,
  Section,
  Stack,
  Text,
  Thumbnail,
  useConfirm,
} from '../../../shared/ui';
import useStore, { type QuizCardImageItem } from '../../../store/useStore';

/** The one inline edit open at a time: a definition, a translation, or a new definition. */
type Editing = { kind: 'definition' | 'translation'; defId: number; wordId: number } | { kind: 'newDefinition'; wordId: number };

export default function WordList({ loading }: { loading: boolean }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [editText, setEditText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [selectedWordIds, setSelectedWordIds] = useState<Set<number>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedImage, setSelectedImage] = useState<QuizCardImageItem | null>(null);

  const dictionary = useStore((state) => state.dictionary);
  const setDictionary = useStore((state) => state.setDictionary);
  const removeDictionaryWord = useStore((state) => state.removeDictionaryWord);
  const updateDictionaryDefinition = useStore((state) => state.updateDictionaryDefinition);
  const updateDictionaryTranslation = useStore((state) => state.updateDictionaryTranslation);
  const addDictionaryDefinition = useStore((state) => state.addDictionaryDefinition);
  const removeDictionaryDefinition = useStore((state) => state.removeDictionaryDefinition);
  const removeDefinitionImage = useStore((state) => state.removeDefinitionImage);
  const cardImages = useStore((state) => Boolean(state.profile?.features?.cardImages));
  const showImages = useStore((state) => state.showDictionaryImages);
  const setShowImages = useStore((state) => state.setShowDictionaryImages);

  const filteredDictionary = searchQuery
    ? dictionary.filter((w) => w.text.toLowerCase().includes(searchQuery.toLowerCase()))
    : dictionary;

  const filteredSelectedCount = filteredDictionary.filter((w) => selectedWordIds.has(w.id)).length;
  const isAllFilteredSelected = filteredDictionary.length > 0 && filteredSelectedCount === filteredDictionary.length;
  const isFilteredIndeterminate = filteredSelectedCount > 0 && filteredSelectedCount < filteredDictionary.length;

  useEffect(() => {
    setSelectedWordIds((prev) => {
      const valid = new Set([...prev].filter((id) => dictionary.some((w) => w.id === id)));
      return valid.size === prev.size ? prev : valid;
    });
  }, [dictionary]);

  const askToDelete = (message: string) =>
    confirm({ title: message, confirmLabel: t('common.delete'), cancelLabel: t('common.cancel') });

  const startEditing = (next: Editing, text: string) => {
    setEditing(next);
    setEditText(text);
  };

  const handleDelete = async (wordId: number, text: string) => {
    if (await askToDelete(t('dictionary.deleteWordConfirm', { text }))) {
      try {
        await apiClient.delete(`/word_delete/${wordId}`);
        trackEvent('Word Deleted');
        removeDictionaryWord(wordId);
        if (selectedWordIds.has(wordId)) {
          const newSelected = new Set(selectedWordIds);
          newSelected.delete(wordId);
          setSelectedWordIds(newSelected);
        }
      } catch (error) {
        console.error('Failed to delete word:', error);
      }
    }
  };

  const handleSelectAll = (checked: boolean) => {
    const newSelected = new Set(selectedWordIds);
    if (checked) {
      filteredDictionary.forEach((w) => {newSelected.add(w.id)});
    } else {
      filteredDictionary.forEach((w) => {newSelected.delete(w.id)});
    }
    setSelectedWordIds(newSelected);
  };

  const handleSelectWord = (checked: boolean, wordId: number) => {
    const newSelected = new Set(selectedWordIds);
    if (checked) {
      newSelected.add(wordId);
    } else {
      newSelected.delete(wordId);
    }
    setSelectedWordIds(newSelected);
  };

  const handleBulkDelete = async () => {
    if (selectedWordIds.size === 0) return;
    if (await askToDelete(t('dictionary.bulkDeleteConfirm', { count: selectedWordIds.size }))) {
      try {
        await apiClient.post('/word_delete/bulk', { wordIds: Array.from(selectedWordIds) });
        trackEvent('Word Deleted', { count: selectedWordIds.size });
        const remaining = dictionary.filter((w) => !selectedWordIds.has(w.id));
        setDictionary(remaining);
        setSelectedWordIds(new Set());
      } catch (error) {
        console.error('Failed to bulk delete words:', error);
      }
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    const text = editText.trim();
    setSavingEdit(true);
    try {
      if (editing.kind === 'definition') {
        await apiClient.put(`/definition_edit/${editing.defId}`, { text });
        updateDictionaryDefinition(editing.wordId, editing.defId, text);
      } else if (editing.kind === 'translation') {
        await apiClient.put(`/definition_translate_edit/${editing.defId}`, { text });
        updateDictionaryTranslation(editing.wordId, editing.defId, text);
      } else {
        const res = await apiClient.post('/definition_add', { wordId: editing.wordId, text });
        addDictionaryDefinition(editing.wordId, { id: res.data.definitionId, text, translation: null });
      }
      setEditing(null);
    } catch (error) {
      console.error(`Failed to save the ${editing.kind}:`, error);
    } finally {
      setSavingEdit(false);
    }
  };

  const editField = (label: string, placeholder?: string) => (
    <InlineEditField
      label={label}
      placeholder={placeholder}
      value={editText}
      onChange={setEditText}
      onSave={saveEdit}
      onCancel={() => setEditing(null)}
      saving={savingEdit}
      saveLabel={t('common.save')}
      cancelLabel={t('common.cancel')}
    />
  );

  const isEditing = (kind: Editing['kind'], id: number) =>
    editing?.kind === kind && (kind === 'newDefinition' ? editing.wordId === id : 'defId' in editing && editing.defId === id);

  const handleDeleteDefinition = async (wordId: number, defId: number) => {
    if (await askToDelete(t('dictionary.deleteDefConfirm'))) {
      try {
        await apiClient.delete(`/definition_delete/${defId}`);
        removeDictionaryDefinition(wordId, defId);
      } catch (error) {
        console.error('Failed to delete definition:', error);
      }
    }
  };

  const handleDeleteImage = async (wordId: number, defId: number, imageId: number) => {
    if (await askToDelete(t('dictionary.deleteImageConfirm'))) {
      try {
        await apiClient.delete(`/image/${defId}/${imageId}`);
        removeDefinitionImage(wordId, defId, imageId);
      } catch (error) {
        console.error('Failed to delete image:', error);
      }
    }
  };

  const textOf = (value: unknown) => (typeof value === 'string' ? value : ((value as { text?: string } | null)?.text ?? ''));

  return (
    <Section title={t('dictionary.yourWords')} badge={dictionary.length > 0 ? <AppChip variant="count" label={dictionary.length} /> : undefined}>
      <Stack gap="md">
        {dictionary.length > 0 && (
          <Stack direction={{ xs: 'column', sm: 'row' }} gap="sm" align={{ xs: 'stretch', sm: 'center' }}>
            <Stack grow>
              <AppSearchInput
                placeholder={t('dictionary.searchPlaceholder')}
                value={searchQuery}
                onChange={setSearchQuery}
                onClear={() => setSearchQuery('')}
              />
            </Stack>
            <Stack direction="row" gap="sm" align="center" justify="between">
              {cardImages && (
                <AppCheckbox
                  label={t('common.showImages')}
                  checked={showImages}
                  onChange={setShowImages}
                  data-testid="show-dictionary-images"
                />
              )}
              <AppCheckbox
                label={t('dictionary.selectAll')}
                checked={isAllFilteredSelected}
                indeterminate={isFilteredIndeterminate}
                disabled={filteredDictionary.length === 0}
                onChange={handleSelectAll}
              />
              {selectedWordIds.size > 0 && (
                <AppButton variant="danger" size="small" startIcon={<DeleteOutlineRoundedIcon fontSize="small" />} onClick={handleBulkDelete}>
                  {t('dictionary.bulkDeleteBtn', { count: selectedWordIds.size })}
                </AppButton>
              )}
            </Stack>
          </Stack>
        )}

        {loading ? (
          <LoadingState size="block" />
        ) : filteredDictionary.length === 0 ? (
          <EmptyState
            icon={dictionary.length === 0 ? <MenuBookRoundedIcon /> : <SearchOffRoundedIcon />}
            title={dictionary.length === 0 ? t('dictionary.emptyDeckMessage') : t('dictionary.emptySearchMessage')}
            description={dictionary.length === 0 ? t('dictionary.emptyDeckPrompt') : undefined}
            variant="dashed"
          />
        ) : (
          <Stack gap="xs">
            {filteredDictionary.map((word) => (
              <ExpandableCard
                key={word.id}
                data-testid="word-card"
                data-word={word.text}
                data-definitions={word.definitions.length}
                summaryTestId="word-card-summary"
                title={word.text}
                leading={
                  <AppCheckbox
                    aria-label={word.text}
                    checked={selectedWordIds.has(word.id)}
                    onChange={(checked) => handleSelectWord(checked, word.id)}
                  />
                }
                badges={
                  <>
                    {word.presets?.map((preset) => (
                      <Hint key={preset.id} title={`Preset: ${preset.title}`} data-testid={`word-preset-chip-${preset.id}`}>
                        <AppChip variant="preset" label={preset.title} />
                      </Hint>
                    ))}
                    {/* Without definitions the state chip at the end of the row already says what is wrong. */}
                    {word.definitions.length > 0 && (
                      <AppChip variant="success" label={t('dictionary.definitionCount', { count: word.definitions.length })} />
                    )}
                  </>
                }
                trailing={
                  <>
                    <StatusChip word={word.text} isProcessing={word.definitionsStatus === 'PENDING'} />
                    <WordDefinitionsProblem word={word} variant="summary" />
                    <AppIconButton
                      size="small"
                      tone="danger"
                      tooltip={t('dictionary.deleteWordTooltip', { word: word.text })}
                      onClick={() => handleDelete(word.id, word.text)}
                    >
                      <DeleteOutlineRoundedIcon fontSize="small" />
                    </AppIconButton>
                  </>
                }
              >
                <Stack gap="md">
                  <WordDefinitionsProblem word={word} variant="details" />
                  {word.definitions.map((def, idx) => (
                    <Stack key={def.id} gap="xs">
                      {isEditing('definition', def.id) ? (
                        editField(t('dictionary.editDefinitionTooltip'))
                      ) : (
                        <Stack direction="row" gap="xs" align="center" wrap>
                          <Text weight="bold" breakWords>
                            {idx + 1}. {textOf(def.text)}
                          </Text>
                          {def.presets?.map((preset) => (
                            <Hint key={preset.id} title={`Preset: ${preset.title}`} data-testid={`def-preset-chip-${preset.id}`}>
                              <AppChip variant="preset" label={preset.title} />
                            </Hint>
                          ))}
                          <AppIconButton
                            size="small"
                            tooltip={t('dictionary.editDefinitionTooltip')}
                            onClick={() => startEditing({ kind: 'definition', defId: def.id, wordId: word.id }, textOf(def.text))}
                          >
                            <EditRoundedIcon fontSize="small" />
                          </AppIconButton>
                          <AppIconButton
                            size="small"
                            tone="danger"
                            tooltip={t('dictionary.deleteDefinitionTooltip')}
                            onClick={() => handleDeleteDefinition(word.id, def.id)}
                          >
                            <DeleteOutlineRoundedIcon fontSize="small" />
                          </AppIconButton>
                        </Stack>
                      )}

                      {isEditing('translation', def.id) ? (
                        editField(t('dictionary.editTranslationTooltip'))
                      ) : def.translation ? (
                        <Stack direction="row" gap="xs" align="center">
                          <Text variant="small" tone="muted" breakWords>
                            {t('dictionary.translationPrefix', { text: textOf(def.translation) })}
                          </Text>
                          <AppIconButton
                            size="small"
                            tooltip={t('dictionary.editTranslationTooltip')}
                            onClick={() => startEditing({ kind: 'translation', defId: def.id, wordId: word.id }, textOf(def.translation))}
                          >
                            <EditRoundedIcon fontSize="small" />
                          </AppIconButton>
                        </Stack>
                      ) : (
                        <Stack direction="row">
                          <AppButton
                            variant="link"
                            size="small"
                            startIcon={<AddRoundedIcon fontSize="small" />}
                            onClick={() => startEditing({ kind: 'translation', defId: def.id, wordId: word.id }, '')}
                          >
                            {t('dictionary.addTranslationBtn')}
                          </AppButton>
                        </Stack>
                      )}

                      {showImages && def.images && def.images.length > 0 && (
                        <Stack gap="xs">
                          <Stack direction="row" gap="sm" wrap>
                            {def.images.map((img) => (
                              <Thumbnail
                                key={img.id}
                                src={imageSrc(img)}
                                alt={textOf(def.text)}
                                onOpen={() => setSelectedImage(img)}
                                onRemove={() => handleDeleteImage(word.id, def.id, img.id)}
                                removeLabel={t('dictionary.deleteImageConfirm')}
                              />
                            ))}
                          </Stack>
                          <ImageCreditList credits={def.images} />
                        </Stack>
                      )}

                      {idx < word.definitions.length - 1 && <Divider spacing="xs" />}
                    </Stack>
                  ))}
                  {isEditing('newDefinition', word.id) ? (
                    editField(t('dictionary.addDefinitionBtn'), t('dictionary.enterNewDefinitionPrompt'))
                  ) : (
                    <Stack direction="row">
                      <AppButton variant="outline" size="small" onClick={() => startEditing({ kind: 'newDefinition', wordId: word.id }, '')} startIcon={<AddRoundedIcon />}>
                        {t('dictionary.addDefinitionBtn')}
                      </AppButton>
                    </Stack>
                  )}
                </Stack>
              </ExpandableCard>
            ))}
          </Stack>
        )}
      </Stack>

      <ImageViewer
        src={selectedImage ? imageSrc(selectedImage) : null}
        alt={t('dictionary.yourWords')}
        credit={selectedImage}
        onClose={() => setSelectedImage(null)}
        closeLabel={t('quiz.closeImagePreview')}
      />
      {confirmDialog}
    </Section>
  );
}
