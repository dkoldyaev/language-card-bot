import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import { alpha, Box } from '@mui/material';
import type React from 'react';
import { colorTokens } from '../tokens/colors';
import { Heading } from '../typography/Heading';
import { Text } from '../typography/Text';
import { AppCard } from './AppCard';

export interface SplitHeroCardProps {
  /** The dark side: a big icon, an eyebrow and a short title. */
  panel: { icon: React.ReactNode; eyebrow: string; title: string };
  eyebrow: string;
  title: string;
  description: React.ReactNode;
  /** Short lines with a check mark: what the learner gets. */
  checklist?: string[];
  /** Under the text: a notice, then the main button. */
  children?: React.ReactNode;
  'data-testid'?: string;
}

/** A screen-wide invitation: a dark panel with the idea, and the text with its one action. */
export function SplitHeroCard({ panel, eyebrow, title, description, checklist, children, ...rest }: SplitHeroCardProps) {
  return (
    <Box className="animate-fade-in" sx={{ minHeight: { xs: 'auto', md: '62vh' }, display: 'flex', flexDirection: 'column', justifyContent: 'center' }} {...rest}>
      <AppCard padding="none" clip>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '0.8fr 1.2fr' } }}>
          <Box
            sx={{
              minHeight: { xs: 0, md: 400 },
              p: { xs: 3, sm: 4.5 },
              display: 'flex',
              flexDirection: { xs: 'row', md: 'column' },
              alignItems: { xs: 'center', md: 'flex-start' },
              justifyContent: 'space-between',
              gap: 2,
              backgroundColor: (th) => (th.palette.mode === 'dark' ? colorTokens.hero.darkBg : colorTokens.hero.lightBg),
            }}
          >
            <Box
              aria-hidden
              sx={{
                order: { xs: 2, md: 0 },
                width: { xs: 48, md: 58 },
                height: { xs: 48, md: 58 },
                flexShrink: 0,
                display: 'grid',
                placeItems: 'center',
                borderRadius: '50%',
                color: colorTokens.brand.ink,
                backgroundColor: colorTokens.hero.accent,
                '& .MuiSvgIcon-root': { fontSize: { xs: 24, md: 30 } },
              }}
            >
              {panel.icon}
            </Box>
            <Box>
              <Text variant="eyebrow" tone="inherit">
                <Box component="span" sx={{ color: colorTokens.hero.accent }}>
                  {panel.eyebrow}
                </Box>
              </Text>
              <Box sx={{ color: colorTokens.hero.text, maxWidth: 280 }}>
                <Heading size="section" as="p" tone="inherit">
                  {panel.title}
                </Heading>
              </Box>
            </Box>
          </Box>

          <Box sx={{ p: { xs: 3, sm: 4.5 }, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 2.5 }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Text variant="eyebrow" tone="secondary">
                {eyebrow}
              </Text>
              <Heading size="hero" as="h1">
                {title}
              </Heading>
              <Text tone="muted" measure>
                {description}
              </Text>
            </Box>
            {checklist && checklist.length > 0 && (
              <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 1.25 }}>
                {checklist.map((item) => (
                  <Box component="li" key={item} sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                    <Box
                      aria-hidden
                      sx={{
                        width: 24,
                        height: 24,
                        flexShrink: 0,
                        display: 'grid',
                        placeItems: 'center',
                        borderRadius: '50%',
                        color: 'success.main',
                        backgroundColor: (th) => alpha(th.palette.success.main, 0.12),
                      }}
                    >
                      <CheckRoundedIcon sx={{ fontSize: 15 }} />
                    </Box>
                    <Text variant="small" weight="bold">
                      {item}
                    </Text>
                  </Box>
                ))}
              </Box>
            )}
            {children && <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>{children}</Box>}
          </Box>
        </Box>
      </AppCard>
    </Box>
  );
}

