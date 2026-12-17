import DarkModeRoundedIcon from '@mui/icons-material/DarkModeRounded';
import LightModeRoundedIcon from '@mui/icons-material/LightModeRounded';
import useStore from '../../store/useStore';
import { useTranslation } from '../i18n';
import { AppIconButton, useIsDarkMode } from '../ui';

export default function ThemeSwitcher() {
  const { t } = useTranslation();
  const toggleThemeMode = useStore((state) => state.toggleThemeMode);
  const isDark = useIsDarkMode();
  const label = isDark ? t('theme.toggleLight') : t('theme.toggleDark');

  return (
    <AppIconButton variant="outlined" onClick={toggleThemeMode} data-testid="theme-toggle" tooltip={label} aria-label={label}>
      {isDark ? <LightModeRoundedIcon /> : <DarkModeRoundedIcon />}
    </AppIconButton>
  );
}
