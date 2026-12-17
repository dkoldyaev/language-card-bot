import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { alpha, Box, ButtonBase, IconButton, Tooltip } from '@mui/material';
import type React from 'react';
import { controlHeights } from '../tokens/layout';
import { radiusTokens } from '../tokens/radii';

export interface SelectablePillProps {
  label: React.ReactNode;
  /** Small chips after the label; they turn light on the selected pill. */
  badges?: React.ReactNode;
  selected: boolean;
  onSelect: () => void;
  /** Shows a remove button on the pill; the label names what is removed. */
  onRemove?: () => void;
  removeLabel?: string;
  'data-testid'?: string;
}

/** One of a row of choices, like a tab: dictionaries on the dictionary page, filters. */
export function SelectablePill({ label, badges, selected, onSelect, onRemove, removeLabel, ...rest }: SelectablePillProps) {
  return (
    <Box
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        minHeight: controlHeights.small,
        borderRadius: `${radiusTokens.md}px`,
        border: '1px solid',
        borderColor: selected ? 'primary.main' : 'divider',
        backgroundColor: selected ? 'primary.main' : 'background.paper',
        color: selected ? 'primary.contrastText' : 'text.primary',
        overflow: 'hidden',
        transition: 'border-color 150ms ease, background-color 150ms ease',
        '&:hover': { borderColor: selected ? 'primary.dark' : 'text.secondary' },
        // Chips inside read on both backgrounds.
        '& .MuiChip-root': selected ? { backgroundColor: 'rgba(255, 255, 255, 0.22)', color: 'inherit' } : undefined,
      }}
    >
      <ButtonBase
        onClick={onSelect}
        aria-pressed={selected}
        sx={{ px: 1.75, py: 0.75, gap: 1, fontWeight: selected ? 800 : 600, fontSize: '0.875rem', alignSelf: 'stretch' }}
        {...rest}
      >
        <span>{label}</span>
        {badges}
      </ButtonBase>
      {onRemove && (
        <Tooltip title={removeLabel}>
          <IconButton
            size="small"
            aria-label={removeLabel}
            onClick={(event) => {
              event.stopPropagation();
              onRemove();
            }}
            sx={{
              mr: 0.5,
              p: 0.5,
              color: 'inherit',
              opacity: 0.75,
              '&:hover': {
                opacity: 1,
                backgroundColor: (th) => (selected ? 'rgba(255, 255, 255, 0.15)' : alpha(th.palette.error.main, 0.08)),
                color: selected ? 'inherit' : 'error.main',
              },
            }}
          >
            <DeleteOutlineRoundedIcon sx={{ fontSize: 17 }} />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );
}
