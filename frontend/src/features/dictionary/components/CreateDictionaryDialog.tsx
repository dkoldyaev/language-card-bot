import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { isAxiosError } from 'axios';
import { useState } from 'react';
import apiClient from '../../../shared/api/client';
import { useTranslation } from '../../../shared/i18n';
import { getInitialBaseLanguage, saveBaseLanguage } from '../../../shared/i18n/helpers';
import { type LanguageCode, SUPPORTED_LANGUAGES } from '../../../shared/i18n/types';
import { AppButton, AppDialog, AppSelect, AppTextField, Notice, Stack } from '../../../shared/ui';
import useStore, { type DictionaryItem } from '../../../store/useStore';

interface CreateDictionaryDialogProps {
  open: boolean;
  onClose: () => void;
  onCancel?: () => void;
  onCreated?: (dict: DictionaryItem) => void;
}

export default function CreateDictionaryDialog({
  open,
  onClose,
  onCancel,
  onCreated,
}: CreateDictionaryDialogProps) {
  const { t, locale } = useTranslation();
  const [name, setName] = useState('');
  const [targetLanguage, setTargetLanguage] = useState<LanguageCode | ''>('');
  const [baseLanguage, setBaseLanguage] = useState<LanguageCode | ''>(() => getInitialBaseLanguage(locale) as LanguageCode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dictionaries = useStore((state) => state.dictionaries);
  const addDictionary = useStore((state) => state.addDictionary);
  const setDictionary = useStore((state) => state.setDictionary);

  const handleBaseLanguageChange = (newBase: LanguageCode) => {
    setBaseLanguage(newBase);
    saveBaseLanguage(newBase);
  };

  const handleSubmit = async () => {
    if (!targetLanguage || !baseLanguage) {
      setError(t('dialogs.selectBothLangsError'));
      return;
    }

    if (targetLanguage === baseLanguage) {
      setError(t('dialogs.diffLangsError'));
      return;
    }

    try {
      setSubmitting(true);
      setError(null);

      const isFirst = dictionaries.length === 0;
      const res = await apiClient.post('/dictionaries', {
        name: name.trim().length > 0 ? name.trim() : undefined,
        targetLanguage,
        baseLanguage,
      });
      const newDict: DictionaryItem = res.data.dictionary;

      addDictionary(newDict);
      setDictionary([], newDict.id, { updateActiveId: isFirst });

      if (onCreated) {
        onCreated(newDict);
      }

      handleClose();
    } catch (err: unknown) {
      console.error('Failed to create dictionary:', err);
      const message = isAxiosError<{ message?: string; error?: string }>(err)
        ? err.response?.data?.message || err.response?.data?.error
        : undefined;
      setError(message || t('dialogs.createDeckError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setName('');
    setError(null);
    onClose();
  };

  const handleCancel = () => {
    handleClose();
    onCancel?.();
  };

  const languageOptions = SUPPORTED_LANGUAGES.map((code) => ({ value: code, label: t(`languages.${code}`) }));

  return (
    <AppDialog
      open={open}
      onClose={handleCancel}
      size="xs"
      title={t('dialogs.createDeckTitle')}
      description={t('dialogs.createDeckDesc')}
      onSubmit={handleSubmit}
      data-testid="create-dictionary-dialog"
      actions={
        <>
          <AppButton variant="ghost" onClick={handleCancel} disabled={submitting} data-testid="create-dictionary-cancel-btn">
            {t('dialogs.cancel')}
          </AppButton>
          <AppButton
            type="submit"
            disabled={submitting}
            loading={submitting}
            data-testid="create-dictionary-dialog-submit"
            startIcon={<AddRoundedIcon />}
          >
            {submitting ? t('dialogs.creatingDeckBtn') : t('dialogs.createDeckBtn')}
          </AppButton>
        </>
      }
    >
      <Stack gap="md">
        {error && <Notice tone="error">{error}</Notice>}
        <AppSelect
          label={t('dialogs.targetLangLabel')}
          value={targetLanguage}
          options={languageOptions}
          onChange={setTargetLanguage}
          width="full"
          inputTestId="dialog-target-language-select"
        />
        <AppSelect
          label={t('dialogs.nativeLangLabel')}
          value={baseLanguage}
          options={languageOptions}
          onChange={handleBaseLanguageChange}
          width="full"
          inputTestId="dialog-native-language-select"
        />
        <AppTextField
          label={t('dialogs.dictNameLabel')}
          placeholder={t('dialogs.dictNamePlaceholder', { target: targetLanguage, base: baseLanguage })}
          value={name}
          onChange={(e) => setName(e.target.value)}
          helperText={t('dialogs.dictNameHelper')}
        />
      </Stack>
    </AppDialog>
  );
}
