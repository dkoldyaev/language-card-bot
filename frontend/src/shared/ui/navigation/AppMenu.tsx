import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import KeyboardArrowDownRoundedIcon from '@mui/icons-material/KeyboardArrowDownRounded';
import { Box, Button, Divider, ListItemIcon, Menu, MenuItem, type PaperProps } from '@mui/material';
import type React from 'react';
import { useState } from 'react';
import { controlHeights } from '../tokens/layout';
import { radiusTokens } from '../tokens/radii';
import { Text } from '../typography/Text';

export interface AppMenuItem {
  key: string | number;
  label: React.ReactNode;
  /** A second line, e.g. languages and a word count. */
  description?: React.ReactNode;
  /** An icon or a flag in front. */
  leading?: React.ReactNode;
  selected?: boolean;
  onSelect: () => void;
  /** `action` for commands under a divider ("Create a dictionary"). */
  kind?: 'option' | 'action';
  'data-testid'?: string;
}

export interface AppMenuProps {
  /** What the closed button shows. */
  label: React.ReactNode;
  startIcon?: React.ReactNode;
  'aria-label'?: string;
  buttonTestId?: string;
  menuTestId?: string;
  /** A caption above the options. */
  heading?: string;
  items: AppMenuItem[];
  /** Hides the label on a phone and keeps only the icon. */
  compactOnPhone?: boolean;
}

type PaperWithTestId = PaperProps & { 'data-testid'?: string };

/** A button that opens a list of choices, the current one ticked; actions follow a divider. */
export function AppMenu({ label, startIcon, buttonTestId, menuTestId, heading, items, compactOnPhone, ...rest }: AppMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const options = items.filter((item) => item.kind !== 'action');
  const actions = items.filter((item) => item.kind === 'action');
  const close = () => setAnchor(null);

  return (
    <>
      <Button
        onClick={(event) => setAnchor(event.currentTarget)}
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        aria-label={rest['aria-label']}
        data-testid={buttonTestId}
        startIcon={startIcon}
        endIcon={<KeyboardArrowDownRoundedIcon fontSize="small" />}
        sx={{
          minHeight: controlHeights.medium - 4,
          px: 1.5,
          textTransform: 'none',
          fontWeight: 650,
          color: 'text.primary',
          backgroundColor: 'background.paper',
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: `${radiusTokens.md}px`,
          maxWidth: '100%',
          '&:hover': { backgroundColor: 'action.hover', borderColor: 'primary.main' },
          '& .MuiButton-startIcon': { color: 'primary.main' },
        }}
      >
        <Box
          component="span"
          sx={{
            display: compactOnPhone ? { xs: 'none', sm: 'inline-flex' } : 'inline-flex',
            alignItems: 'center',
            gap: 0.75,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {label}
        </Box>
      </Button>

      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={close}
        transitionDuration={0}
        slotProps={{
          paper: {
            'data-testid': menuTestId,
            sx: { minWidth: 220, maxHeight: 420, mt: 0.75, borderRadius: `${radiusTokens.lg}px`, boxShadow: '0 10px 30px rgba(0,0,0,0.12)' },
          } as PaperWithTestId,
        }}
      >
        {heading && (
          <Box sx={{ px: 2, py: 1 }}>
            <Text variant="caption" tone="muted" weight="bold">
              {heading}
            </Text>
          </Box>
        )}
        {options.map((item) => (
          <MenuItem
            key={item.key}
            selected={item.selected}
            data-testid={item['data-testid']}
            onClick={() => {
              close();
              item.onSelect();
            }}
            sx={{ py: 1, px: 2, gap: 1.5, justifyContent: 'space-between' }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
              {item.leading}
              <Box sx={{ minWidth: 0 }}>
                <Text variant="small" weight={item.selected ? 'bold' : undefined}>
                  {item.label}
                </Text>
                {item.description && (
                  <Text variant="caption" tone="muted">
                    {item.description}
                  </Text>
                )}
              </Box>
            </Box>
            {item.selected && (
              <ListItemIcon sx={{ minWidth: 'auto', color: 'primary.main' }}>
                <CheckRoundedIcon fontSize="small" />
              </ListItemIcon>
            )}
          </MenuItem>
        ))}
        {actions.length > 0 && options.length > 0 && <Divider sx={{ my: 1 }} />}
        {actions.map((item) => (
          <MenuItem
            key={item.key}
            data-testid={item['data-testid']}
            onClick={() => {
              close();
              item.onSelect();
            }}
            sx={{ py: 1, px: 2, gap: 1.25, color: 'primary.main', fontWeight: 700 }}
          >
            {item.leading}
            <Text variant="small" tone="primary" weight="bold">
              {item.label}
            </Text>
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
