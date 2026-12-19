import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditRoundedIcon from '@mui/icons-material/EditRounded';
import LayersRoundedIcon from '@mui/icons-material/LayersRounded';
import { isAxiosError } from 'axios';
import { useEffect, useMemo, useState } from 'react';
import apiClient from '../../../shared/api/client';
import { useTranslation } from '../../../shared/i18n';
import { SUPPORTED_LOCALES } from '../../../shared/i18n/types';
import {
  AppButton,
  AppCard,
  AppCheckbox,
  AppDialog,
  AppIconButton,
  AppSelect,
  AppTextField,
  ConfirmDialog,
  EmptyState,
  Grid,
  LoadingState,
  Notice,
  PageContainer,
  PageHeader,
  Stack,
} from '../../../shared/ui';
import useStore, { type DictionaryItem, } from '../../../store/useStore';
import AddPresetToDictionaryDialog from '../components/AddPresetToDictionaryDialog';
import PresetBodyImages from '../components/PresetBodyImages';
import PresetCard from '../components/PresetCard';
import type { PresetItem, WordDefinitionPresetItem } from '../types';

export type { PresetItem };

export default function PresetsPage() {
  const { t } = useTranslation();
  const profile = useStore((state) => state.profile);
  const isAdmin = Boolean(profile?.isAdmin || profile?.is_admin);
  const dictionaries = useStore((state) => state.dictionaries);
  const setStorePresets = useStore((state) => state.setPresets);

  const [presets, setPresets] = useState<PresetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Add-to-dictionary flow
  const [addDialogPreset, setAddDialogPreset] = useState<PresetItem | null>(null);
  const [addingToDictionaryId, setAddingToDictionaryId] = useState<number | null>(null);

  // Filter
  const [selectedLanguage, setSelectedLanguage] = useState<string>('all');
  const [selectedLevel, setSelectedLevel] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');

  // Create / Edit modal state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPreset, setEditingPreset] = useState<PresetItem | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formLanguage, setFormLanguage] = useState('es');
  const [formType, setFormType] = useState('word-definition');
  const [formBody, setFormBody] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Pictures of the edited body, shown on request: loading them for a big preset takes a while
  const [showBodyImages, setShowBodyImages] = useState(false);

  // Delete modal state
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [presetToDelete, setPresetToDelete] = useState<PresetItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    
    const fetchPresets = async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await apiClient.get('/preset', { signal: controller.signal });
        setPresets(res.data.presets || []);
        setStorePresets(res.data.presets || []);
      } catch (err: unknown) {
        if (isAxiosError(err) && err.name === 'CanceledError') return;
        const message = isAxiosError<{ error?: string }>(err) ? err.response?.data?.error : undefined;
        setError(message || t('presets.savePresetError'));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchPresets();
    return () => controller.abort();
  }, [t, setStorePresets]);

  const { allTags, allLevels } = useMemo(() => {
    const tags = new Set<string>();
    const levels = new Set<string>();
    presets.forEach(p => {
      for (const item of p.body) {
        for (const def of item.definitions) {
          for (const tag of def.tags) tags.add(tag);
          for (const level of def.levels) levels.add(level);
        }
      }
    });
    return {
      allTags: Array.from(tags).sort(),
      allLevels: Array.from(levels).sort(),
    };
  }, [presets]);

  const filteredPresets = useMemo(() => {
    return presets.filter(p => {
      if (selectedLanguage !== 'all') {
        if ((p.for_language || p.forLanguage)?.toLowerCase() !== selectedLanguage.toLowerCase()) return false;
      }
      
      const pTags = new Set<string>();
      const pLevels = new Set<string>();
      for (const item of p.body) {
        for (const def of item.definitions) {
          for (const tag of def.tags) pTags.add(tag);
          for (const level of def.levels) pLevels.add(level);
        }
      }

      if (selectedLevel !== 'all' && !pLevels.has(selectedLevel.toUpperCase())) return false;
      if (selectedTag !== 'all' && !pTags.has(selectedTag.toLowerCase())) return false;

      return true;
    });
  }, [presets, selectedLanguage, selectedLevel, selectedTag]);

  const handleOpenCreate = () => {
    setEditingPreset(null);
    setFormTitle('');
    setFormDescription('');
    setFormLanguage('es');
    setFormType('word-definition');
    // The strict preset body format: an empty `translations` is filled in when the preset is applied
    setFormBody(
      JSON.stringify(
        [{ word: 'hola', definitions: [{ text: 'an informal greeting', translations: {}, tags: [], levels: [] }] }],
        null,
        2,
      ),
    );
    setFormError(null);
    setDialogOpen(true);
  };

  const handleOpenEdit = (preset: PresetItem) => {
    setEditingPreset(preset);
    setFormTitle(preset.title);
    setFormDescription(preset.description || '');
    setFormLanguage(preset.for_language || preset.forLanguage || 'es');
    setFormType(preset.type || 'word-definition');
    setFormBody(JSON.stringify(preset.body, null, 2));
    setFormError(null);
    setDialogOpen(true);
  };

  const handleSavePreset = async () => {
    setFormError(null);

    if (!formTitle.trim()) {
      setFormError(t('presets.titleRequiredError'));
      return;
    }

    let parsedBody: WordDefinitionPresetItem[];
    try {
      const parsed: unknown = JSON.parse(formBody);
      if (!Array.isArray(parsed)) {
        setFormError(t('presets.bodyArrayError'));
        return;
      }
      parsedBody = parsed as WordDefinitionPresetItem[];
    } catch {
      setFormError(t('presets.bodyJsonError'));
      return;
    }

    try {
      setSaving(true);
      const payload = {
        title: formTitle.trim(),
        description: formDescription.trim() || undefined,
        for_language: formLanguage,
        type: formType.trim(),
        body: parsedBody,
      };

      if (editingPreset) {
        const res = await apiClient.put(`/preset/${editingPreset.id}`, payload);
        setPresets((prev) =>
          prev.map((p) => (p.id === editingPreset.id ? res.data.preset : p))
        );
        setStorePresets(
          useStore.getState().presets.map((p) => (p.id === editingPreset.id ? res.data.preset : p))
        );
        setSuccessMessage(t('presets.presetSuccessUpdated', { title: formTitle }));
      } else {
        const res = await apiClient.post('/preset', payload);
        setPresets((prev) => [res.data.preset, ...prev]);
        setStorePresets([res.data.preset, ...useStore.getState().presets]);
        setSuccessMessage(t('presets.presetSuccessCreated', { title: formTitle }));
      }
      setDialogOpen(false);
    } catch (err: unknown) {
      const message = isAxiosError<{ error?: string }>(err) ? err.response?.data?.error : undefined;
      setFormError(message || t('presets.savePresetError'));
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDelete = (preset: PresetItem) => {
    setPresetToDelete(preset);
    setDeleteConfirmOpen(true);
  };

  const handleDelete = async () => {
    if (!presetToDelete) return;
    try {
      setDeleting(true);
      await apiClient.delete(`/preset/${presetToDelete.id}`);
      setPresets((prev) => prev.filter((p) => p.id !== presetToDelete.id));
      setStorePresets(useStore.getState().presets.filter((p) => p.id !== presetToDelete.id));
      setSuccessMessage(t('presets.presetSuccessDeleted', { title: presetToDelete.title }));
      setDeleteConfirmOpen(false);
    } catch (err: unknown) {
      const message = isAxiosError<{ error?: string }>(err) ? err.response?.data?.error : undefined;
      setError(message || t('presets.deletePresetError'));
    } finally {
      setDeleting(false);
    }
  };

  const getLangLabel = (code: string) => {
    const key = `languages.${code.toLowerCase()}`;
    const translated = t(key);
    return translated !== key ? translated : code.toUpperCase();
  };

  /** Проверяем, есть ли хоть один совместимый словарь */
  const hasCompatibleDictionary = (preset: PresetItem) => {
    const lang = (preset.for_language || preset.forLanguage || '').toLowerCase();
    return dictionaries.some((d) => d.targetLanguage.toLowerCase() === lang);
  };

  const handleAddToDictionaryClick = (preset: PresetItem) => {
    setAddDialogPreset(preset);
  };

  const handleSelectDictionary = async (preset: PresetItem, dictionary: DictionaryItem) => {
    setAddingToDictionaryId(dictionary.id);

    try {
      await apiClient.post('/preset/apply_preset', {
        presetId: preset.id,
        dictionaryId: dictionary.id,
      });

      setSuccessMessage(
        t('presets.addedSuccessDict', {
          title: preset.title,
          name: dictionary.name,
        })
      );
      setAddDialogPreset(null);
    } catch (err: unknown) {
      const message = isAxiosError<{ error?: string }>(err) ? err.response?.data?.error : undefined;
      setError(message || t('presets.failedApply'));
    } finally {
      setAddingToDictionaryId(null);
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('presets.catalogTitle')}
        subtitle={t('presets.catalogDesc')}
        action={
          isAdmin ? (
            <AppButton startIcon={<AddRoundedIcon />} onClick={handleOpenCreate} fullWidthOnMobile>
              {t('presets.createPresetBtn')}
            </AppButton>
          ) : undefined
        }
      />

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

      <AppCard padding="compact">
        <Grid columns={{ xs: 1, sm: 3 }} gap="md">
          <AppSelect
            size="small"
            width="full"
            label={t('presets.filterByLang')}
            value={selectedLanguage}
            onChange={setSelectedLanguage}
            options={[{ value: 'all', label: t('presets.allLanguages') }, ...SUPPORTED_LOCALES.map((lang) => ({ value: lang, label: t(`languages.${lang}`) }))]}
          />
          <AppSelect
            size="small"
            width="full"
            label={t('presets.filterByLevel')}
            value={selectedLevel}
            onChange={setSelectedLevel}
            options={[{ value: 'all', label: t('presets.allLevels') }, ...allLevels.map((level) => ({ value: level, label: level }))]}
          />
          <AppSelect
            size="small"
            width="full"
            label={t('presets.filterByTag')}
            value={selectedTag}
            onChange={setSelectedTag}
            options={[{ value: 'all', label: t('presets.allTags') }, ...allTags.map((tag) => ({ value: tag, label: tag }))]}
          />
        </Grid>
      </AppCard>

      {loading ? (
        <LoadingState size="block" />
      ) : filteredPresets.length === 0 ? (
        <EmptyState
          icon={<LayersRoundedIcon />}
          title={t('presets.noPresetsFound')}
          description={
            selectedLanguage === 'all'
              ? t('presets.noPresetsAllDesc')
              : t('presets.noPresetsLangDesc', { lang: getLangLabel(selectedLanguage) })
          }
          action={
            isAdmin ? (
              <AppButton variant="outline" startIcon={<AddRoundedIcon />} onClick={handleOpenCreate}>
                {t('presets.createPresetBtn')}
              </AppButton>
            ) : undefined
          }
          variant="dashed"
        />
      ) : (
        <Grid columns={{ xs: 1, sm: 2, md: 3 }} gap="lg">
          {filteredPresets.map((preset) => (
            <PresetCard
              key={preset.id}
              preset={preset}
              isIncompatible={!hasCompatibleDictionary(preset)}
              onAddToDictionary={handleAddToDictionaryClick}
              adminActions={
                isAdmin ? (
                  <>
                    <AppIconButton size="small" onClick={() => handleOpenEdit(preset)} tooltip={t('presets.editPresetTooltip')}>
                      <EditRoundedIcon fontSize="small" />
                    </AppIconButton>
                    <AppIconButton size="small" tone="danger" onClick={() => handleOpenDelete(preset)} tooltip={t('presets.deletePresetTooltip')}>
                      <DeleteOutlineRoundedIcon fontSize="small" />
                    </AppIconButton>
                  </>
                ) : undefined
              }
            />
          ))}
        </Grid>
      )}

      <AppDialog
        open={dialogOpen}
        onClose={() => !saving && setDialogOpen(false)}
        size="md"
        title={editingPreset ? t('presets.editPresetTitle') : t('presets.createPresetTitle')}
        dividers
        onSubmit={handleSavePreset}
        actions={
          <>
            <AppButton variant="ghost" onClick={() => setDialogOpen(false)} disabled={saving}>
              {t('common.cancel')}
            </AppButton>
            <AppButton type="submit" disabled={saving} loading={saving}>
              {editingPreset ? t('presets.saveChangesBtn') : t('presets.createPresetSubmitBtn')}
            </AppButton>
          </>
        }
      >
        <Stack gap="md">
          {formError && <Notice tone="error">{formError}</Notice>}
          <AppTextField
            label={t('presets.titleLabel')}
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
            placeholder={t('presets.titlePlaceholder')}
            required
          />
          <AppTextField
            label={t('presets.descLabel')}
            value={formDescription}
            onChange={(e) => setFormDescription(e.target.value)}
            placeholder={t('presets.descPlaceholder')}
            multiline
            rows={2}
          />
          <Grid columns={{ xs: 1, sm: 2 }} gap="md">
            <AppSelect
              width="full"
              label={t('languages.targetLangLabel')}
              value={formLanguage}
              onChange={setFormLanguage}
              options={SUPPORTED_LOCALES.map((lang) => ({ value: lang, label: t(`languages.${lang}`) }))}
            />
            <AppTextField label={t('presets.typeLabel')} value={formType} disabled helperText={t('presets.typeHelper')} />
          </Grid>
          <AppTextField
            label={t('presets.bodyLabel')}
            value={formBody}
            onChange={(e) => setFormBody(e.target.value)}
            multiline
            rows={12}
            monospace
            helperText={t('presets.bodyHelperText')}
          />
          <AppCheckbox
            label={t('common.showImages')}
            checked={showBodyImages}
            onChange={setShowBodyImages}
            data-testid="show-preset-images"
          />
          {showBodyImages && <PresetBodyImages body={formBody} onChange={setFormBody} />}
        </Stack>
      </AppDialog>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={deleteConfirmOpen}
        title={t('presets.confirmDeleteTitle')}
        message={t('presets.confirmDeleteMessage', { title: presetToDelete?.title || '' })}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        variant="danger"
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirmOpen(false)}
      />

      {/* Add Preset to Dictionary Dialog */}
      <AddPresetToDictionaryDialog
        open={Boolean(addDialogPreset)}
        preset={addDialogPreset}
        dictionaries={dictionaries}
        addingToDictionaryId={addingToDictionaryId}
        onClose={() => setAddDialogPreset(null)}
        onSelectDictionary={handleSelectDictionary}
      />
    </PageContainer>
  );
}
