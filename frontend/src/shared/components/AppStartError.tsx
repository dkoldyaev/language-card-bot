import { Box, Button, Paper, Typography } from '@mui/material';
import { useTranslation } from '../i18n';

/** Shown instead of a blank page when the session cannot be started (e.g. the API is unreachable). */
export default function AppStartError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();

  return (
    <Box sx={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Paper role="alert" sx={{ width: '100%', maxWidth: 480, p: { xs: 3, sm: 4 }, borderRadius: 3, textAlign: 'center' }}>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 800, mb: 1 }}>
          {t('app.startErrorTitle')}
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          {t('app.startErrorDesc')}
        </Typography>
        <Button variant="contained" onClick={onRetry} data-testid="app-start-retry">
          {t('app.retry')}
        </Button>
      </Paper>
    </Box>
  );
}
