import { Box, Link } from '@mui/material';
import type React from 'react';

/**
 * What a picture's provider asks an app to show next to it: Unsplash wants "Photo by {author} on
 * Unsplash" with links to the author and to Unsplash, Pexels a link to the photo page and to Pexels,
 * Pixabay where the picture is from, Wikimedia Commons the author and the licence.
 */
export interface ImageCreditInfo {
  authorName: string;
  authorUrl: string | null;
  pageUrl: string;
  providerName: string;
  providerUrl: string;
  license: string | null;
}

type CreditTone = 'overlay' | 'muted';

function CreditLink({ href, tone, children }: { href: string; tone: CreditTone; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      underline="always"
      onClick={(event: React.MouseEvent) => event.stopPropagation()}
      sx={{ color: tone === 'overlay' ? '#FFFFFF' : 'inherit', fontWeight: 700 }}
    >
      {children}
    </Link>
  );
}

/** "Photo by {author} on {provider} · {licence}", every part linked to where it comes from. */
export function ImageCredit({ credit, tone = 'muted' }: { credit: ImageCreditInfo; tone?: CreditTone }) {
  return (
    <Box
      component="span"
      data-testid="image-credit"
      sx={{
        fontSize: '0.75rem',
        lineHeight: 1.4,
        color: tone === 'overlay' ? '#FFFFFF' : 'text.secondary',
        overflowWrap: 'anywhere',
      }}
    >
      <CreditLink href={credit.pageUrl} tone={tone}>
        Photo
      </CreditLink>{' '}
      by{' '}
      {credit.authorUrl === null ? (
        credit.authorName
      ) : (
        <CreditLink href={credit.authorUrl} tone={tone}>
          {credit.authorName}
        </CreditLink>
      )}{' '}
      on{' '}
      <CreditLink href={credit.providerUrl} tone={tone}>
        {credit.providerName}
      </CreditLink>
      {credit.license !== null && (
        <>
          {' · '}
          <CreditLink href={credit.pageUrl} tone={tone}>
            {credit.license}
          </CreditLink>
        </>
      )}
    </Box>
  );
}

/** Credits for a row of small pictures that have no room for their own. */
export function ImageCreditList({ credits }: { credits: ReadonlyArray<ImageCreditInfo & { id: number }> }) {
  if (credits.length === 0) return null;
  return (
    <Box component="ul" data-testid="image-credit-list" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
      {credits.map((credit) => (
        <Box component="li" key={credit.id}>
          <ImageCredit credit={credit} />
        </Box>
      ))}
    </Box>
  );
}
