import AddRoundedIcon from '@mui/icons-material/AddRounded';
import MenuBookRoundedIcon from '@mui/icons-material/MenuBookRounded';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import CreateDictionaryDialog from '../../features/dictionary/components/CreateDictionaryDialog';
import useStore from '../../store/useStore';
import apiClient from '../api/client';
import { useDictionaryCapabilities } from '../hooks/useDictionaryCapabilities';
import { useTranslation } from '../i18n/I18nContext';
import { AppChip, AppMenu } from '../ui';

const languagePair = (dictionary: { targetLanguage: string; baseLanguage: string }) =>
  `${dictionary.targetLanguage.toUpperCase()} → ${dictionary.baseLanguage.toUpperCase()}`;

export default function DictionarySelector() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { locale } = useParams<{ locale: string }>();
  const dictionaries = useStore((state) => state.dictionaries);
  const activeDictionaryId = useStore((state) => state.activeDictionaryId) || dictionaries[0]?.id || null;
  const setDictionary = useStore((state) => state.setDictionary);
  const { canCreateAnother } = useDictionaryCapabilities();
  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  const activeDict = dictionaries.find((d) => d.id === activeDictionaryId) || dictionaries[0];

  const select = async (dictId: number) => {
    if (dictId === activeDictionaryId) return;
    navigate(`/${locale}/dictionary/${dictId}`);
    try {
      await apiClient.post(`/dictionaries/${dictId}/select`);
      const res = await apiClient.get('/dictionary', { params: { dictionaryId: dictId } });
      if (res.data.dictionary) {
        setDictionary(res.data.dictionary, dictId);
      }
    } catch (error) {
      console.error('Failed to select dictionary:', error);
    }
  };

  return (
    <>
      <AppMenu
        startIcon={<MenuBookRoundedIcon fontSize="small" />}
        label={
          <>
            {activeDict ? activeDict.name : t('dictionary.selectDictionary')}
            {activeDict && <AppChip variant="lang" label={languagePair(activeDict)} />}
          </>
        }
        buttonTestId="dictionary-selector-button"
        menuTestId="dictionary-menu-paper"
        heading={t('dictionary.yourDictionaries')}
        items={[
          ...dictionaries.map((dict) => ({
            key: dict.id,
            label: dict.name,
            description: `${languagePair(dict)}${dict.wordCount !== undefined ? ` • ${t('dictionary.wordsCount', { count: dict.wordCount })}` : ''}`,
            selected: dict.id === activeDictionaryId,
            onSelect: () => select(dict.id),
          })),
          ...(canCreateAnother
            ? [
                {
                  key: 'create',
                  kind: 'action' as const,
                  label: t('dialogs.createDeckTitle'),
                  leading: <AddRoundedIcon fontSize="small" />,
                  onSelect: () => setCreateDialogOpen(true),
                  'data-testid': 'create-dictionary-menu-item',
                },
              ]
            : []),
        ]}
      />

      <CreateDictionaryDialog
        open={createDialogOpen}
        onClose={() => setCreateDialogOpen(false)}
        onCreated={(newDict) => {
          navigate(`/${locale}/dictionary/${newDict.id}`);
        }}
      />
    </>
  );
}
