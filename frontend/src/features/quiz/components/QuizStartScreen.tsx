import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import SchoolRoundedIcon from '@mui/icons-material/SchoolRounded';
import { useState } from 'react';
import apiClient from '../../../shared/api/client';
import { useActiveDictionaryId } from '../../../shared/hooks/useActiveDictionaryId';
import { useTranslation } from '../../../shared/i18n';
import { trackEvent } from '../../../shared/lib/analytics';
import { AppButton, Notice, SplitHeroCard } from '../../../shared/ui';
import useStore from '../../../store/useStore';

export default function QuizStartScreen() {
  const { t } = useTranslation();
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState(false);
  const dictionary = useStore((state) => state.dictionary);
  const dictionaries = useStore((state) => state.dictionaries);
  const activeDictionaryId = useActiveDictionaryId();
  const activeDict = dictionaries.find((d) => d.id === activeDictionaryId) || dictionaries[0];

  const handleStartQuiz = async () => {
    if (dictionary.length === 0) return;
    setStarting(true);
    setFailed(false);
    try {
      trackEvent('Quiz Started');
      await apiClient.post('/quiz/start', { dictionaryId: activeDict.id });
    } catch (error) {
      console.error('Failed to start quiz:', error);
      setFailed(true);
    } finally {
      setStarting(false);
    }
  };

  return (
    <SplitHeroCard
      panel={{ icon: <SchoolRoundedIcon />, eyebrow: t('quiz.recallPracticeOverline'), title: t('quiz.memoryTitle') }}
      eyebrow={activeDict ? `${activeDict.name} (${activeDict.targetLanguage.toUpperCase()})` : t('quiz.recallPracticeOverline')}
      title={t('quiz.readyTitle')}
      description={activeDict ? t('quiz.readyActiveDesc', { name: activeDict.name }) : t('quiz.readyDefaultDesc')}
      checklist={[t('quiz.benefit1'), t('quiz.benefit2'), t('quiz.benefit3')]}
    >
      {failed && (
        <Notice tone="error" onClose={() => setFailed(false)}>
          {t('quiz.failedStart')}
        </Notice>
      )}
      <AppButton
        variant="secondary"
        size="large"
        onClick={handleStartQuiz}
        data-testid="start-quiz-btn"
        loading={starting}
        disabled={dictionary.length === 0}
        endIcon={<ArrowForwardRoundedIcon />}
        fullWidthOnMobile
      >
        {t('quiz.startQuizBtn')}
      </AppButton>
    </SplitHeroCard>
  );
}
