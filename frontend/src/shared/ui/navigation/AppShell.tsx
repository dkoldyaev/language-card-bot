import { alpha, Box, ButtonBase, Chip, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import type React from 'react';
import { NavLink } from 'react-router-dom';
import { colorTokens, radiusTokens } from '../tokens';

const SIDEBAR_WIDTH = 264;
const CONTENT_MAX_WIDTH = 1120;
const BOTTOM_BAR_HEIGHT = 76;
const onHero = (opacity: number) => alpha(colorTokens.hero.text, opacity);

export interface ShellNavItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  /** An address in the app; an item with an address and no `onSelect` is a link. */
  to?: string;
  onSelect?: () => void;
  active?: boolean;
  /** Shown greyed out; `disabledHint` explains why in a tooltip. */
  disabled?: boolean;
  disabledHint?: string;
  /** Draws the item as the main call to action in its group (e.g. "Sign in" for a guest). */
  emphasized?: boolean;
  'data-testid'?: string;
}

export interface AppShellProps {
  brandName: string;
  brandSubtitle: string;
  logoSrc: string;
  navLabel: string;
  /** A small heading above the sidebar's links. */
  navHeading: string;
  items: ShellNavItem[];
  /** Items at the end: on desktop in the sidebar's footer, on a phone at the end of the bottom bar. */
  footerItems: ShellNavItem[];
  /** Who is signed in, shown above the footer items on desktop. */
  account?: { caption: string; name: string } | { badge: string };
  /** Controls in the top bar (theme, dictionary, language). */
  toolbar: React.ReactNode;
  /** A page-wide notice above every page. */
  banner?: React.ReactNode;
  children: React.ReactNode;
}

/** The logo with the product name; on the sign-in page, on a light background. */
export function BrandMark({ name, subtitle, logoSrc }: { name: string; subtitle: string; logoSrc: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
      <Box component="img" src={logoSrc} alt="" sx={{ width: 42, height: 42, display: 'block' }} />
      <Box>
        <Typography sx={{ fontWeight: 800, fontSize: '1.05rem', letterSpacing: '-0.04em', lineHeight: 1.1 }}>{name}</Typography>
        <Typography variant="caption" color="text.secondary">
          {subtitle}
        </Typography>
      </Box>
    </Box>
  );
}

function Brand({ name, subtitle, logoSrc, compact }: { name: string; subtitle: string; logoSrc: string; compact: boolean }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
      <Box component="img" src={logoSrc} alt="" sx={{ width: compact ? 28 : 38, height: compact ? 28 : 38, display: 'block' }} />
      <Box>
        <Typography sx={{ fontWeight: 800, lineHeight: 1.1, letterSpacing: '-0.04em', color: compact ? 'text.primary' : colorTokens.hero.text }}>
          {name}
        </Typography>
        {!compact && (
          <Typography variant="caption" sx={{ color: onHero(0.8), display: 'block', mt: 0.2 }}>
            {subtitle}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

function linkProps(item: ShellNavItem) {
  if (item.disabled) return { component: 'button' as const, disabled: true };
  if (item.onSelect) return { component: 'button' as const, onClick: item.onSelect };
  return { component: NavLink, to: item.to };
}

function withHint(item: ShellNavItem, node: React.ReactElement, placement: 'right' | 'top') {
  if (!item.disabled || !item.disabledHint) return node;
  return (
    <Tooltip key={item.key} title={item.disabledHint} placement={placement}>
      {/* A disabled button fires no events, so the tooltip listens on a wrapper. */}
      <Box sx={{ display: 'flex', flex: placement === 'top' ? 1 : undefined, maxWidth: placement === 'top' ? 96 : undefined }}>{node}</Box>
    </Tooltip>
  );
}

function SidebarLink({ item, small }: { item: ShellNavItem; small?: boolean }) {
  const node = (
    <ButtonBase
      key={item.key}
      {...linkProps(item)}
      aria-current={item.active ? 'page' : undefined}
      data-testid={item['data-testid']}
      sx={{
        width: '100%',
        minHeight: small ? 44 : 48,
        px: 1.5,
        gap: 1.75,
        justifyContent: 'flex-start',
        borderRadius: `${radiusTokens.md}px`,
        fontSize: small ? '0.875rem' : '0.9rem',
        fontWeight: item.active || item.emphasized ? 800 : 700,
        color: item.disabled ? onHero(0.38) : item.active || item.emphasized ? colorTokens.hero.text : onHero(0.88),
        backgroundColor: item.active || item.emphasized ? onHero(0.12) : 'transparent',
        transition: 'background-color 150ms ease, color 150ms ease',
        '&:hover': item.disabled ? undefined : { color: colorTokens.hero.text, backgroundColor: onHero(item.active || item.emphasized ? 0.2 : 0.075) },
        '&.Mui-focusVisible': { outline: `2px solid ${colorTokens.hero.accent}`, outlineOffset: 2 },
        '&.Mui-disabled': { cursor: 'not-allowed', pointerEvents: 'auto' },
        '& svg': { fontSize: small ? 20 : 24 },
      }}
    >
      {item.icon}
      {item.label}
    </ButtonBase>
  );
  return withHint(item, node, 'right');
}

function BottomBarLink({ item }: { item: ShellNavItem }) {
  const node = (
    <ButtonBase
      key={item.key}
      {...linkProps(item)}
      aria-label={item.label}
      aria-current={item.active ? 'page' : undefined}
      data-testid={item['data-testid']}
      sx={{
        position: 'relative',
        flex: 1,
        minWidth: 0,
        maxWidth: 96,
        px: 0.5,
        py: 1,
        gap: 0.25,
        flexDirection: 'column',
        color: item.active || item.emphasized ? 'primary.main' : 'text.secondary',
        '&.Mui-disabled': { opacity: 0.4, cursor: 'not-allowed', pointerEvents: 'auto' },
        '&::before': item.active
          ? { content: '""', position: 'absolute', top: 5, width: 26, height: 3, borderRadius: 3, backgroundColor: 'secondary.main' }
          : undefined,
      }}
    >
      {item.icon}
      <Typography
        component="span"
        sx={{ fontSize: '0.68rem', fontWeight: item.active || item.emphasized ? 800 : 700, lineHeight: 1.2, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
      >
        {item.label}
      </Typography>
    </ButtonBase>
  );
  return withHint(item, node, 'top');
}

/**
 * The frame around every signed-in page: a dark sidebar on desktop, a top bar and a bottom
 * tab bar on a phone, the toolbar controls, an optional banner and the page itself.
 */
export function AppShell({ brandName, brandSubtitle, logoSrc, navLabel, navHeading, items, footerItems, account, toolbar, banner, children }: AppShellProps) {
  const theme = useTheme();
  const isPhone = useMediaQuery(theme.breakpoints.down('md'));

  const content = (
    <Box sx={{ maxWidth: CONTENT_MAX_WIDTH, width: '100%', mx: 'auto', px: { xs: 2, sm: 3, md: 4 }, py: { xs: 2.5, md: 4 }, flexGrow: 1 }}>
      {banner && <Box sx={{ mb: 3 }}>{banner}</Box>}
      {children}
    </Box>
  );

  if (isPhone) {
    return (
      <Box sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', pb: `${BOTTOM_BAR_HEIGHT + 16}px` }}>
        <Box
          component="header"
          sx={{
            position: 'sticky',
            top: 0,
            zIndex: 1100,
            minHeight: 60,
            px: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
            backgroundColor: alpha(theme.palette.background.default, 0.92),
            borderBottom: '1px solid',
            borderColor: 'divider',
            backdropFilter: 'blur(14px)',
          }}
        >
          <Brand name={brandName} subtitle={brandSubtitle} logoSrc={logoSrc} compact />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>{toolbar}</Box>
        </Box>
        <Box component="main" sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
          {content}
        </Box>
        <Box
          component="nav"
          aria-label={navLabel}
          sx={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            minHeight: BOTTOM_BAR_HEIGHT,
            pb: 'env(safe-area-inset-bottom)',
            display: 'flex',
            alignItems: 'stretch',
            justifyContent: 'space-around',
            px: 0.5,
            zIndex: 1200,
            backgroundColor: alpha(theme.palette.background.paper, 0.97),
            borderTop: '1px solid',
            borderColor: 'divider',
            backdropFilter: 'blur(16px)',
          }}
        >
          {[...items, ...footerItems].map((item) => (
            <BottomBarLink key={item.key} item={item} />
          ))}
        </Box>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', minHeight: '100dvh' }}>
      <Box
        component="nav"
        aria-label={navLabel}
        sx={{
          width: SIDEBAR_WIDTH,
          height: '100dvh',
          position: 'fixed',
          left: 0,
          top: 0,
          display: 'flex',
          flexDirection: 'column',
          zIndex: 1100,
          overflowY: 'auto',
          backgroundColor: theme.palette.mode === 'dark' ? colorTokens.hero.darkBg : colorTokens.hero.lightBg,
          borderRight: '1px solid',
          borderRightColor: theme.palette.mode === 'dark' ? onHero(0.08) : 'transparent',
        }}
      >
        <Box sx={{ px: 3, pt: 3, pb: 4 }}>
          <Brand name={brandName} subtitle={brandSubtitle} logoSrc={logoSrc} compact={false} />
        </Box>
        <Typography variant="overline" sx={{ px: 3, pb: 1, color: onHero(0.78), fontSize: '0.64rem' }}>
          {navHeading}
        </Typography>
        <Box sx={{ px: 1.5, display: 'flex', flexDirection: 'column', gap: 1, flexGrow: 1 }}>
          {items.map((item) => (
            <SidebarLink key={item.key} item={item} />
          ))}
        </Box>
        <Box sx={{ p: 2.25, borderTop: `1px solid ${onHero(0.12)}`, display: 'flex', flexDirection: 'column', gap: 1 }}>
          {account && 'name' in account && (
            <Box sx={{ px: 1.25, pb: 0.5, minWidth: 0 }}>
              <Typography variant="caption" sx={{ color: onHero(0.78), display: 'block', mb: 0.25 }}>
                {account.caption}
              </Typography>
              <Typography variant="body2" sx={{ color: colorTokens.hero.text, fontWeight: 800 }} noWrap>
                {account.name}
              </Typography>
            </Box>
          )}
          {account && 'badge' in account && (
            <Box sx={{ px: 1.25, pb: 0.5 }}>
              <Chip
                size="small"
                label={account.badge}
                sx={{ backgroundColor: onHero(0.15), color: colorTokens.hero.text, fontWeight: 700, borderRadius: `${radiusTokens.sm}px` }}
              />
            </Box>
          )}
          {footerItems.map((item) => (
            <SidebarLink key={item.key} item={item} small />
          ))}
        </Box>
      </Box>
      <Box component="main" sx={{ flexGrow: 1, ml: `${SIDEBAR_WIDTH}px`, minHeight: '100dvh', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Box
          sx={{
            maxWidth: CONTENT_MAX_WIDTH,
            width: '100%',
            mx: 'auto',
            px: 4,
            pt: 4,
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            gap: 1.5,
            flexWrap: 'wrap',
          }}
        >
          {toolbar}
        </Box>
        {content}
      </Box>
    </Box>
  );
}
