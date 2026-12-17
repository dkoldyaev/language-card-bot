import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import TranslateRoundedIcon from '@mui/icons-material/TranslateRounded';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useActiveDictionaryId } from '../../../shared/hooks/useActiveDictionaryId';
import { useTranslation } from '../../../shared/i18n/I18nContext';
import {
  AppButton,
  AppCard,
  AppChip,
  CardHeader,
  Grid,
  Heading,
  InlineStat,
  LegendDot,
  PageContainer,
  PageHeader,
  SegmentedBar,
  Stack,
  Text,
} from '../../../shared/ui';
import useStore, { type DictionaryWord, isRetryableStatus } from '../../../store/useStore';
import CreateDictionaryDialog from '../../dictionary/components/CreateDictionaryDialog';
import { fetchDashboardStats } from '../api/dashboard.api';
import CardsProblemNotice from '../components/CardsProblemNotice';
import DashboardKpiBar from '../components/DashboardKpiBar';
import FirstWordsCard from '../components/FirstWordsCard';
import NeedsAttentionWidget from '../components/NeedsAttentionWidget';
import QuickAddWordCard from '../components/QuickAddWordCard';
import WeeklyActivityChart from '../components/WeeklyActivityChart';

/** The newest words of the deck as chips, with a way to the full list. */
function FreshWords({ words, action, description }: { words: DictionaryWord[]; action?: React.ReactNode; description?: string }) {
  const { t } = useTranslation();
  return (
    <AppCard padding="compact">
      <CardHeader title={t('dashboard.freshOverline')} subtitle={description} action={action} />
      <Stack direction="row" wrap gap="xs">
        {words.map((word) => (
          <AppChip key={word.id} variant="word" size="medium" label={word.text} />
        ))}
      </Stack>
    </AppCard>
  );
}

export default function Dashboard() {
  const { t } = useTranslation();
  const profile = useStore((state) => state.profile);
  const dictionary = useStore((state) => state.dictionary);
  const dictionaries = useStore((state) => state.dictionaries);
  const activeDictionaryId = useActiveDictionaryId();
  const dashboardStats = useStore((state) => state.dashboardStats);
  const setDashboardStats = useStore((state) => state.setDashboardStats);
  const navigate = useNavigate();
  const { locale } = useParams<{ locale: string }>();
  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  const totalWords = dictionary.length;
  const totalDefinitions = dictionary.reduce((sum, word) => sum + word.definitions.length, 0);
  const recentWords = dictionary.slice(-6).reverse();
  const problemWords = dictionary.filter((word) => isRetryableStatus(word.definitionsStatus));
  const wordsPending = dictionary.some((word) => word.definitionsStatus === 'PENDING');

  const targetDictId = activeDictionaryId ?? dictionaries[0]?.id;
  const activeDict = dictionaries.find((d) => d.id === targetDictId);

  const loadStats = useCallback((signal?: AbortSignal) => {
    if (!targetDictId) return;

    fetchDashboardStats(targetDictId, signal)
      .then((stats) => {
        setDashboardStats(stats);
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'CanceledError') return;
        console.error('Failed to load dashboard stats:', error);
      });
  }, [targetDictId, setDashboardStats]);

  useEffect(() => {
    const controller = new AbortController();
    loadStats(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadStats]);

  const hasQuizzes = (dashboardStats?.totalAttempts ?? 0) > 0;
  const isDeckEmpty = totalWords === 0;
  const hasCards = totalDefinitions > 0;
  // Every word came back without definitions: nothing to practise until the learner acts.
  const noCardsToMake = !hasCards && !wordsPending && problemWords.length > 0;

  const openDictionary = () => {
    if (targetDictId) {
      navigate(`/${locale}/dictionary/${targetDictId}`);
      return;
    }
    setCreateDialogOpen(true);
  };

  const startQuiz = () => {
    if (targetDictId) {
      navigate(`/${locale}/quiz/${targetDictId}`);
    }
  };

  return (
    <PageContainer size="default">
      <PageHeader
        overline={t('dashboard.overline')}
        title={profile && !profile.isAnonymous ? t('dashboard.welcomeUser', { name: profile.username }) : t('dashboard.welcomeGuest')}
        subtitle={t('dashboard.desc')}
      />

      {hasQuizzes && dashboardStats && <DashboardKpiBar stats={dashboardStats} />}

      {/* An empty deck: the one onboarding step. */}
      {isDeckEmpty && activeDict && <FirstWordsCard dictionary={activeDict} onWordsAdded={() => loadStats()} />}

      {/* Words added, no quiz yet. */}
      {!isDeckEmpty && !hasQuizzes && (
        <>
          <Grid layout="mainAside" gap="lg">
            <AppCard variant="hero" padding="spacious">
              <Stack gap="md" align="start">
                <Stack gap="xs">
                  <Text variant="eyebrow">{noCardsToMake ? t('dashboard.noCardsOverline') : t('dashboard.readyHeroTitle')}</Text>
                  <Heading size="hero" as="h2">
                    {noCardsToMake ? t('dashboard.noCardsTitle') : t('dashboard.readyTitle')}
                  </Heading>
                  {!noCardsToMake && (
                    <Text tone="muted" measure>
                      {t('dashboard.readyHeroDesc', { count: totalWords })}
                    </Text>
                  )}
                </Stack>

                {/* Cards need a definition first; it arrives a few seconds after a word is added. */}
                {noCardsToMake ? (
                  <CardsProblemNotice words={problemWords} noCardsYet onOpenDictionary={openDictionary} />
                ) : (
                  <AppButton
                    variant="secondary"
                    size="large"
                    onClick={startQuiz}
                    disabled={!hasCards}
                    loading={!hasCards}
                    endIcon={<ArrowForwardRoundedIcon />}
                    fullWidthOnMobile
                    data-testid="dashboard-start-quiz"
                  >
                    {hasCards ? t('dashboard.startQuizBtn') : t('firstWords.preparingCards')}
                  </AppButton>
                )}
                {hasCards && problemWords.length > 0 && (
                  <CardsProblemNotice words={problemWords} noCardsYet={false} onOpenDictionary={openDictionary} />
                )}
              </Stack>
            </AppCard>

            <Stack gap="md">
              <QuickAddWordCard onWordAdded={() => loadStats()} />
              <AppCard padding="compact">
                <CardHeader
                  title={t('dashboard.yourDeck')}
                  action={
                    <AppButton variant="link" size="small" onClick={openDictionary} startIcon={<TranslateRoundedIcon fontSize="small" />}>
                      {t('dashboard.manageVocabulary')}
                    </AppButton>
                  }
                />
                <Grid columns={2}>
                  <InlineStat value={totalWords} label={t('dashboard.wordsSaved')} />
                  <InlineStat value={totalDefinitions} label={t('dashboard.definitions')} />
                </Grid>
              </AppCard>
            </Stack>
          </Grid>

          <FreshWords words={recentWords} description={t('dashboard.freshDesc')} />
        </>
      )}

      {/* A learner who has practised. */}
      {!isDeckEmpty && hasQuizzes && dashboardStats && (
        <>
          <AppCard variant="hero" padding="normal">
            <Stack direction={{ xs: 'column', md: 'row' }} gap="md" align={{ xs: 'stretch', md: 'center' }} justify="between">
              <Stack gap="xxs">
                <Text variant="eyebrow">{t('dashboard.reviewDeck')}</Text>
                <Heading size="section" as="h2">
                  {t('dashboard.readyTitle')}
                </Heading>
                <Text variant="small" tone="muted">
                  {t('dashboard.readyDesc')}
                </Text>
              </Stack>
              <AppButton
                variant="secondary"
                size="large"
                onClick={startQuiz}
                startIcon={<PlayArrowRoundedIcon />}
                fullWidthOnMobile
              >
                {t('dashboard.startQuizBtn')}
              </AppButton>
            </Stack>
          </AppCard>

          {problemWords.length > 0 && (
            <CardsProblemNotice words={problemWords} noCardsYet={false} onOpenDictionary={openDictionary} />
          )}

          <Grid layout="mainAside" gap="lg" align="start">
            <Stack gap="lg">
              <AppCard padding="compact">
                <CardHeader
                  title={t('dashboard.masteryTitle')}
                  action={
                    <Text variant="caption" tone="muted">
                      {dashboardStats.accuracy}% {t('dashboard.accuracyTitle')}
                    </Text>
                  }
                />
                <Stack gap="md">
                  <SegmentedBar
                    aria-label={t('dashboard.masteryTitle')}
                    segments={[
                      { state: 'mastered', value: dashboardStats.mastery.masteredWords },
                      { state: 'learning', value: dashboardStats.mastery.learningWords },
                      { state: 'new', value: dashboardStats.mastery.newWords },
                    ]}
                  />
                  <Stack direction="row" wrap gap="md" justify="between">
                    <Stack direction="row" gap="xs" align="center">
                      <LegendDot state="mastered" />
                      <Text variant="caption" weight="bold">{t('dashboard.masteredCount', { count: dashboardStats.mastery.masteredWords })}</Text>
                    </Stack>
                    <Stack direction="row" gap="xs" align="center">
                      <LegendDot state="learning" />
                      <Text variant="caption" weight="bold">{t('dashboard.learningCount', { count: dashboardStats.mastery.learningWords })}</Text>
                    </Stack>
                    <Stack direction="row" gap="xs" align="center">
                      <LegendDot state="new" />
                      <Text variant="caption" weight="bold">{t('dashboard.newCount', { count: dashboardStats.mastery.newWords })}</Text>
                    </Stack>
                  </Stack>
                </Stack>
              </AppCard>

              <NeedsAttentionWidget items={dashboardStats.needsAttention} />

              <FreshWords
                words={recentWords}
                action={
                  <AppButton variant="link" size="small" onClick={openDictionary}>
                    {t('dashboard.dictionaryBtn')}
                  </AppButton>
                }
              />
            </Stack>

            <Stack gap="lg">
              <WeeklyActivityChart activity={dashboardStats.weeklyActivity} />
              <QuickAddWordCard onWordAdded={() => loadStats()} />
            </Stack>
          </Grid>
        </>
      )}
      <CreateDictionaryDialog
        open={createDialogOpen}
        onClose={() => setCreateDialogOpen(false)}
        onCreated={(newDict) => {
          navigate(`/${locale}/dictionary/${newDict.id}`);
        }}
      />
    </PageContainer>
  );
}
