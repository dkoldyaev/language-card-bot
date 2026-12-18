import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { Box, ButtonBase, IconButton, Modal } from '@mui/material';
import { radiusTokens } from '../tokens/radii';
import { ImageCredit, type ImageCreditInfo } from './ImageCredit';

export interface ThumbnailProps {
  src: string;
  alt: string;
  onOpen: () => void;
  /** Shows a small remove button on the corner. */
  onRemove?: () => void;
  removeLabel?: string;
}

/** A small square picture that opens bigger, optionally with a remove button. */
export function Thumbnail({ src, alt, onOpen, onRemove, removeLabel }: ThumbnailProps) {
  return (
    <Box sx={{ position: 'relative', display: 'inline-flex' }}>
      <ButtonBase onClick={onOpen} aria-label={alt} sx={{ borderRadius: `${radiusTokens.md}px`, overflow: 'hidden' }}>
        <Box
          component="img"
          src={src}
          alt=""
          sx={{ width: 64, height: 64, objectFit: 'cover', display: 'block', border: '1px solid', borderColor: 'divider', borderRadius: `${radiusTokens.md}px` }}
        />
      </ButtonBase>
      {onRemove && (
        <IconButton
          size="small"
          onClick={onRemove}
          aria-label={removeLabel}
          sx={{
            position: 'absolute',
            top: -10,
            right: -10,
            width: 24,
            height: 24,
            color: 'error.main',
            bgcolor: 'background.paper',
            border: '1px solid',
            borderColor: 'divider',
            '&:hover': { bgcolor: 'background.paper', borderColor: 'error.main' },
          }}
        >
          <CloseRoundedIcon sx={{ fontSize: 14 }} />
        </IconButton>
      )}
    </Box>
  );
}

/** A picture over the page with its credit; the close button, a click outside it or Escape closes it. */
export function ImageViewer({
  src,
  alt,
  credit,
  onClose,
  closeLabel,
}: {
  src: string | null;
  alt: string;
  credit: ImageCreditInfo | null;
  onClose: () => void;
  closeLabel: string;
}) {
  return (
    <Modal open={Boolean(src)} onClose={onClose} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
      <Box onClick={onClose} sx={{ position: 'relative', outline: 'none', maxWidth: '100%', maxHeight: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
        {src && (
          <Box
            component="img"
            src={src}
            alt={alt}
            onClick={(event: React.MouseEvent) => event.stopPropagation()}
            sx={{ maxWidth: '100%', maxHeight: '85vh', objectFit: 'contain', borderRadius: `${radiusTokens.md}px`, boxShadow: 24, bgcolor: 'background.paper' }}
          />
        )}
        {src && credit && (
          <Box sx={{ px: 1, py: 0.5, borderRadius: `${radiusTokens.sm}px`, backgroundColor: 'rgba(0, 0, 0, 0.72)' }}>
            <ImageCredit credit={credit} tone="overlay" />
          </Box>
        )}
        <IconButton
          onClick={onClose}
          aria-label={closeLabel}
          sx={{ position: 'absolute', top: 8, right: 8, color: '#FFFFFF', backgroundColor: 'rgba(0, 0, 0, 0.65)', '&:hover': { backgroundColor: 'rgba(0, 0, 0, 0.85)' } }}
        >
          <CloseRoundedIcon />
        </IconButton>
      </Box>
    </Modal>
  );
}

/** A wide picture inside a card with its credit on it; a click on the picture opens it bigger. */
export function CardImage({
  src,
  alt,
  credit,
  onOpen,
  openLabel,
}: {
  src: string;
  alt: string;
  credit: ImageCreditInfo;
  onOpen: () => void;
  openLabel: string;
}) {
  return (
    <Box
      sx={{
        position: 'relative',
        borderRadius: `${radiusTokens.md}px`,
        overflow: 'hidden',
        border: '1px solid',
        borderColor: 'divider',
        backgroundColor: 'action.hover',
        transition: 'box-shadow 0.2s ease',
        '&:hover': { boxShadow: 3 },
      }}
    >
      <ButtonBase onClick={onOpen} aria-label={openLabel} sx={{ display: 'block', width: '100%' }}>
        <Box component="img" src={src} alt={alt} loading="lazy" sx={{ width: '100%', maxHeight: { xs: 220, sm: 280 }, objectFit: 'cover', display: 'block' }} />
      </ButtonBase>
      <Box
        sx={{
          position: 'absolute',
          bottom: 10,
          right: 10,
          left: { xs: 10, sm: 'auto' },
          width: 'fit-content',
          ml: 'auto',
          px: 1,
          py: 0.25,
          borderRadius: `${radiusTokens.sm}px`,
          backgroundColor: 'rgba(0, 0, 0, 0.72)',
        }}
      >
        <ImageCredit credit={credit} tone="overlay" />
      </Box>
    </Box>
  );
}
