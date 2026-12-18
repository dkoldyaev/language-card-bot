import AppsRoundedIcon from '@mui/icons-material/AppsRounded';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';
import ShuffleRoundedIcon from '@mui/icons-material/ShuffleRounded';
import TranslateRoundedIcon from '@mui/icons-material/TranslateRounded';
import { useEffect, useMemo, useRef, useState } from 'react';
import apiClient, { imageSrc } from '../../../shared/api/client';
import { useTranslation } from '../../../shared/i18n';
import { trackEvent } from '../../../shared/lib/analytics';
import {
  AppButton,
  AppCard,
  AppTextField,
  Callout,
  CardHeader,
  CardImage,
  FieldWithAction,
  Form,
  Heading,
  ImageViewer,
  ResultBanner,
  Stack,
  Text,
} from '../../../shared/ui';
import useStore from '../../../store/useStore';
import QuizDailyProgress from './QuizDailyProgress';
import QuizIntro from './QuizIntro';
import SignInNudge from './SignInNudge';

/** Answers after which a learner is no longer a beginner and translations wait for a click. */
export const BEGINNER_ANSWERS = 20;

const handleTranslateDefinition = async () => {
  try {
    const dictionaryId = useStore.getState().activeDictionaryId;
    await apiClient.post('/quiz/translate_definition', { dictionaryId });
  } catch (error) {
    console.error('Failed to translate definition:', error);
    console.log('translate_definition response:', JSON.stringify((error as { response?: { data?: unknown } })?.response?.data, null, 2));
  }
};

const handleNextDefinition = async () => {
  try {
    const dictionaryId = useStore.getState().activeDictionaryId;
    await apiClient.post('/quiz/next_definition', { dictionaryId });
  } catch (error) {
    console.error('Failed to get next definition:', error);
  }
};

const handleVariants = async () => {
  try {
    const dictionaryId = useStore.getState().activeDictionaryId;
    await apiClient.post('/quiz/variants', { dictionaryId });
  } catch (error) {
    console.error('Failed to get variants:', error);
  }
};

const handleNextCard = async () => {
  try {
    const dictionaryId = useStore.getState().activeDictionaryId;
    await apiClient.post('/quiz/next_card', { dictionaryId });
  } catch (error) {
    console.error('Failed to get next card:', error);
  }
};

export default function QuizPlayground() {
  const { t } = useTranslation();
  const [submitting, setSubmitting] = useState(false);
  const [suggestion, setSuggestion] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const answerInputRef = useRef<HTMLInputElement>(null);

  const quizCard = useStore((state) => state.quizCard);
  const quizEvaluation = useStore((state) => state.quizEvaluation);
  const quizTranslation = useStore((state) => state.quizTranslation);
  const quizVariants = useStore((state) => state.quizVariants);
  const isBeginner = useStore((state) => state.quizAnswerCount < BEGINNER_ANSWERS);

  const resultInfo = {
    SUCCESS: { label: t('quiz.successFeedback'), tone: 'success' },
    CLOSE_MATCH: { label: t('quiz.closeMatchFeedback'), tone: 'warning' },
    INCORRECT: { label: t('quiz.incorrectFeedback'), tone: 'danger' },
  } as const;

  const randomImage = useMemo(() => {
    const images = quizCard?.definition?.images;
    if (!images || images.length === 0) return null;
    const randomIndex = Math.floor(Math.random() * images.length);
    return images[randomIndex];
  }, [quizCard?.definition?.images]);

  const handleSubmitSuggestion = async () => {
    if (!suggestion.trim()) return;

    setSubmitting(true);
    try {
      trackEvent('Card Answered');
      const dictionaryId = useStore.getState().activeDictionaryId;
      const res = await apiClient.post('/quiz/answer', { suggestion, dictionaryId });
      if (res.data?.evaluation) {
        useStore.getState().recordQuizAnswer(res.data.evaluation.result);
        useStore.getState().setQuizEvaluation({
          result: res.data.evaluation.result,
          suggestion: res.data.evaluation.suggestion,
        });
      }
      setSuggestion('');
    } catch (error) {
      console.error('Failed to submit answer:', error);
    } finally {
      setSubmitting(false);
      answerInputRef.current?.focus();
    }
  };

  useEffect(() => {
    if (quizEvaluation?.result === 'SUCCESS') {
      const timer = setTimeout(() => {
        handleNextCard();
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [quizEvaluation?.result]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Clear suggestion when card changes
  useEffect(() => {
    setSuggestion('');
    answerInputRef.current?.focus();
  }, [quizCard]);

  if (!quizCard) return null;

  const result = quizEvaluation ? resultInfo[quizEvaluation.result] : null;
  // A definition in the language being learnt is hard at first: beginners see its translation.
  const shownTranslation = quizTranslation ?? (isBeginner ? quizCard.definition.translation : null);

  const answerWith = (variant: string) => {
    setSuggestion(variant);
    trackEvent('Card Answered');
    const dictionaryId = useStore.getState().activeDictionaryId;
    apiClient
      .post('/quiz/answer', { suggestion: variant, dictionaryId })
      .then((res) => {
        if (res.data?.evaluation) {
          useStore.getState().recordQuizAnswer(res.data.evaluation.result);
          useStore.getState().setQuizEvaluation({ result: res.data.evaluation.result, suggestion: res.data.evaluation.suggestion });
        }
      })
      .catch((error) => console.error(error));
  };

  return (
    <Stack gap="md">
      <SignInNudge />
      <Stack as="header" direction="row" align="end" justify="between" gap="md">
        <Stack gap="xxs">
          <Text variant="eyebrow" tone="secondary">
            {t('quiz.recallPracticeOverline')}
          </Text>
          <Heading size="page" as="h1">
            {t('quiz.title')}
          </Heading>
        </Stack>
        <AppButton
          variant="outline"
          onClick={handleNextCard}
          endIcon={<ArrowForwardRoundedIcon />}
          aria-label={t('quiz.nextCardBtn')}
          iconOnlyOnPhone
        >
          {t('quiz.nextCardBtn')}
        </AppButton>
      </Stack>

      <QuizDailyProgress />
      <QuizIntro />

      <AppCard padding="spacious" accent={result ? result.tone : 'primary'}>
        <Stack gap="md">
          <Stack gap="xs">
            <Text variant="eyebrow" tone="muted">
              {t('quiz.definitionOverline')}
            </Text>
            <Heading size="section" as="p" data-testid="quiz-definition">
              {quizCard.definition.text}
            </Heading>
          </Stack>
          {randomImage && (
            <CardImage
              src={imageSrc(randomImage)}
              alt={quizCard.definition.text}
              credit={randomImage}
              onOpen={() => setPreviewOpen(true)}
              openLabel={t('quiz.viewImageAria', { source: randomImage.providerName })}
            />
          )}
          {shownTranslation && <Callout data-testid="quiz-translation">{t('quiz.translationPrefix', { text: shownTranslation })}</Callout>}
        </Stack>
      </AppCard>

      <ImageViewer
        src={previewOpen && randomImage ? imageSrc(randomImage) : null}
        alt={quizCard.definition.text}
        credit={randomImage}
        onClose={() => setPreviewOpen(false)}
        closeLabel={t('quiz.closeImagePreview')}
      />

      <Form onSubmit={handleSubmitSuggestion}>
        <FieldWithAction
          field={
            <AppTextField
              label={t('quiz.answerLabel')}
              placeholder={t('quiz.answerPlaceholder')}
              value={suggestion}
              onChange={(event) => setSuggestion(event.target.value)}
              inputRef={answerInputRef}
              // Read-only rather than disabled while the answer is checked: a disabled field loses focus.
              slotProps={{ htmlInput: { readOnly: submitting, 'aria-busy': submitting } }}
              autoComplete="off"
            />
          }
          action={
            <AppButton
              type="submit"
              disabled={!suggestion.trim() || submitting}
              loading={submitting}
              aria-label={t('quiz.submitBtn')}
              endIcon={<SendRoundedIcon />}
              iconOnlyOnPhone
            >
              {t('quiz.submitBtn')}
            </AppButton>
          }
        />
      </Form>

      {quizEvaluation && result && (
        <ResultBanner
          tone={result.tone}
          overline={t('quiz.yourAnswerOverline')}
          value={quizEvaluation.suggestion}
          verdict={result.label}
          data-testid="quiz-result"
          data-result={quizEvaluation.result}
        />
      )}

      <AppCard padding="compact">
        <CardHeader title={t('quiz.needNudgeTitle')} subtitle={t('quiz.needNudgeDesc')} />
        <Stack gap="md">
          <Stack direction="row" wrap gap="xs">
            <AppButton variant="outline" size="small" onClick={handleTranslateDefinition} disabled={Boolean(shownTranslation)} startIcon={<TranslateRoundedIcon />}>
              {t('quiz.translateDefBtn')}
            </AppButton>
            <AppButton variant="outline" size="small" onClick={handleNextDefinition} startIcon={<ShuffleRoundedIcon />}>
              {t('quiz.anotherDefBtn')}
            </AppButton>
            <AppButton variant="outline" size="small" onClick={handleVariants} disabled={Boolean(quizVariants)} startIcon={<AppsRoundedIcon />}>
              {t('quiz.showVariantsBtn')}
            </AppButton>
          </Stack>
          {quizVariants && (
            <Stack gap="xs">
              <Text variant="eyebrow" tone="muted">
                {t('quiz.chooseAnswerOverline')}
              </Text>
              <Stack direction="row" wrap gap="xs">
                {quizVariants.map((variant) => (
                  <AppButton key={variant} data-testid="quiz-variant" variant="secondary" size="small" onClick={() => answerWith(variant)}>
                    {variant}
                  </AppButton>
                ))}
              </Stack>
            </Stack>
          )}
        </Stack>
      </AppCard>
    </Stack>
  );
}
