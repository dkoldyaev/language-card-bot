import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useSectionPath } from '../../../shared/hooks/useSectionPath';
import { useTranslation } from '../../../shared/i18n';
import { AppButton, SplitHeroCard } from '../../../shared/ui';

export default function QuizEmptyState() {
  const sectionPath = useSectionPath();
  const { t } = useTranslation();

  return (
    <SplitHeroCard
      panel={{ icon: <LockOutlinedIcon />, eyebrow: t('quiz.lockedOverline'), title: t('quiz.lockedTitle') }}
      eyebrow={t('quiz.vocabNeededOverline')}
      title={t('quiz.dictionaryEmptyTitle')}
      description={t('quiz.emptyQuizDesc')}
      checklist={[t('quiz.emptyBenefit1'), t('quiz.emptyBenefit2'), t('quiz.emptyBenefit3')]}
    >
      <AppButton size="large" to={sectionPath('dictionary')} endIcon={<ArrowForwardRoundedIcon />} fullWidthOnMobile>
        {t('quiz.goToDictionaryBtn')}
      </AppButton>
    </SplitHeroCard>
  );
}
