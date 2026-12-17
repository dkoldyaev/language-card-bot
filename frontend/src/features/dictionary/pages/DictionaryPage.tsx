import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import apiClient from '../../../shared/api/client';
import { useActiveDictionaryId } from '../../../shared/hooks/useActiveDictionaryId';
import { useCanonicalDictionaryUrl } from '../../../shared/hooks/useCanonicalDictionaryUrl';
import { useDictionaryCapabilities } from '../../../shared/hooks/useDictionaryCapabilities';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import {
  handleDictionaryCancelNavigation,
  useNavigationTracker,
} from '../../../shared/lib/navigationHistory';
import { AppChip, EditableHeading, PageContainer, Stack, Text, useConfirm } from '../../../shared/ui';
import useStore from '../../../store/useStore';
import AddWordForm from '../components/AddWordForm';
import CreateDictionaryDialog from '../components/CreateDictionaryDialog';
import DictionaryPresets from '../components/DictionaryPresets';
import DictionarySwitcher from '../components/DictionarySwitcher';
import WordList from '../components/WordList';

export default function DictionaryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  useNavigationTracker();
  const loading = useStore((state) => state.isDictionaryLoading);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const { confirm, dialog: confirmDialog } = useConfirm();

  const { locale } = useParams<{ locale: string }>();
  const activeDictionaryId = useActiveDictionaryId();
  useCanonicalDictionaryUrl('dictionary');
  const { canCreateAnother, canSwitch } = useDictionaryCapabilities();
  const dictionaries = useStore((state) => state.dictionaries);
  const removeDictionary = useStore((state) => state.removeDictionary);
  const updateDictionaryItem = useStore((state) => state.updateDictionaryItem);
  const [pendingDeletedDictionaryId, setPendingDeletedDictionaryId] = useState<number | null>(null);

  const currentDict = dictionaries.find((d) => d.id === activeDictionaryId);

  useEffect(() => {
    if (pendingDeletedDictionaryId === null || dictionaries.some((dictionary) => dictionary.id === pendingDeletedDictionaryId)) {
      return;
    }

    setPendingDeletedDictionaryId(null);
    if (dictionaries.length === 0) {
      navigate(`/${locale}`, { replace: true });
      return;
    }

    const isValidActiveId = dictionaries.some((d) => d.id === activeDictionaryId);
    const nextDictionaryId = isValidActiveId ? activeDictionaryId : dictionaries[0].id;
    navigate(`/${locale}/dictionary/${nextDictionaryId}`, { replace: true });
  }, [activeDictionaryId, dictionaries, locale, navigate, pendingDeletedDictionaryId]);

  const handleCancelCreateDialog = () => {
    setCreateDialogOpen(false);
    if (dictionaries.length === 0) {
      handleDictionaryCancelNavigation(navigate, `/${locale}`);
    }
  };

  const handleSelectDictionary = async (dictId: number) => {
    navigate(`/${locale}/dictionary/${dictId}`);
  };

  const renameDictionary = async (name: string) => {
    if (!currentDict) return;
    try {
      await apiClient.patch(`/dictionaries/${currentDict.id}`, { name });
      updateDictionaryItem(currentDict.id, { name });
    } catch (error) {
      console.error('Failed to rename dictionary:', error);
      throw error;
    }
  };

  const handleDeleteDictionary = async (dictId: number, name: string) => {
    const confirmed = await confirm({
      title: t('dictionary.deleteDictTooltip', { name }),
      message: t('dictionary.deleteConfirm', { name }),
      confirmLabel: t('common.delete'),
      cancelLabel: t('dialogs.cancel'),
    });
    if (!confirmed) return;

    try {
      setPendingDeletedDictionaryId(dictId);
      await apiClient.delete(`/dictionaries/${dictId}`);
      // Do not wait for the Mercure sync: the navigation effect reacts to the local removal.
      removeDictionary(dictId);
    } catch (err) {
      console.error('Failed to delete dictionary:', err);
    }
  };

  return (
    <PageContainer size="default">
      <Stack as="header" gap="xs">
        <Stack direction="row" gap="sm" align="center" wrap>
          <Text variant="eyebrow" tone="secondary">
            {t('dictionary.overline')}
          </Text>
          {currentDict && (
            <AppChip variant="lang" label={`${currentDict.targetLanguage.toUpperCase()} → ${currentDict.baseLanguage.toUpperCase()}`} />
          )}
        </Stack>
        <EditableHeading
          value={currentDict ? currentDict.name : t('dictionary.defaultTitle')}
          editable={Boolean(currentDict)}
          onSave={renameDictionary}
          labels={{
            edit: t('dictionary.renameTooltip'),
            save: t('dictionary.saveTooltip'),
            cancel: t('dictionary.cancelTooltip'),
            field: t('dictionary.renameTooltip'),
          }}
          testIds={{
            edit: 'edit-dictionary-title-btn',
            save: 'save-dictionary-title-btn',
            cancel: 'cancel-dictionary-title-btn',
            field: 'dictionary-title-input',
          }}
        />
        <Text tone="muted" measure>
          {currentDict
            ? t('dictionary.targetLanguageDesc', { target: currentDict.targetLanguage.toUpperCase(), base: currentDict.baseLanguage.toUpperCase() })
            : t('dictionary.defaultDesc')}
        </Text>
      </Stack>

      {canSwitch && dictionaries.length > 0 && (
        <DictionarySwitcher
          dictionaries={dictionaries}
          activeDictionaryId={activeDictionaryId}
          onSelectDictionary={handleSelectDictionary}
          onOpenCreateDialog={canCreateAnother ? () => setCreateDialogOpen(true) : undefined}
          onDeleteDictionary={handleDeleteDictionary}
        />
      )}

      {currentDict && (
        <DictionaryPresets dictionary={currentDict} />
      )}

      <AddWordForm dictionaryId={activeDictionaryId ?? undefined} />

      <WordList loading={loading} />

      <CreateDictionaryDialog
        open={createDialogOpen}
        onClose={() => setCreateDialogOpen(false)}
        onCancel={handleCancelCreateDialog}
        onCreated={(newDict) => {
          handleSelectDictionary(newDict.id);
        }}
      />
      {confirmDialog}
    </PageContainer>
  );
}
