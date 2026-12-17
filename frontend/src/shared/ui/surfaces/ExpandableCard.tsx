import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Accordion, AccordionDetails, AccordionSummary, Box } from '@mui/material';
import type React from 'react';
import { radiusTokens } from '../tokens/radii';
import { Text } from '../typography/Text';

export interface ExpandableCardProps {
  title: React.ReactNode;
  /** In front of the title, e.g. a checkbox. Clicks on it do not open the card. */
  leading?: React.ReactNode;
  /** Chips right after the title; hidden first when the row runs out of room. */
  badges?: React.ReactNode;
  /** At the end of the row: states and actions. Clicks on it do not open the card. */
  trailing?: React.ReactNode;
  children: React.ReactNode;
  summaryTestId?: string;
  'data-testid'?: string;
  [key: `data-${string}`]: string | number | boolean | undefined;
}

const stop = (event: React.SyntheticEvent) => event.stopPropagation();

/** A list item that opens to show its details: a word with its definitions. */
export function ExpandableCard({ title, leading, badges, trailing, children, summaryTestId, ...rest }: ExpandableCardProps) {
  return (
    <Accordion
      disableGutters
      slotProps={{ transition: { unmountOnExit: true } }}
      sx={{
        borderRadius: `${radiusTokens.lg}px !important`,
        border: '1px solid',
        borderColor: 'divider',
        boxShadow: 'none',
        overflow: 'hidden',
        '&::before': { display: 'none' },
      }}
      {...rest}
    >
      <AccordionSummary
        expandIcon={<ExpandMoreIcon />}
        data-testid={summaryTestId}
        sx={{ minHeight: 56, px: { xs: 1, sm: 2 }, '& .MuiAccordionSummary-content': { my: 1, minWidth: 0 } }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%', minWidth: 0 }}>
          {leading && (
            <Box onClick={stop} onFocus={stop} sx={{ display: 'flex', flexShrink: 0 }}>
              {leading}
            </Box>
          )}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: '1 1 auto', minWidth: 0, flexWrap: 'wrap' }}>
            <Text variant="label" breakWords>
              {title}
            </Text>
            {badges}
          </Box>
          {trailing && (
            <Box onClick={stop} onFocus={stop} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
              {trailing}
            </Box>
          )}
        </Box>
      </AccordionSummary>
      <AccordionDetails sx={{ pt: 0, px: { xs: 2, sm: 2.5 }, pb: 2.5 }}>{children}</AccordionDetails>
    </Accordion>
  );
}
