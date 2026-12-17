import { MockImageAdapter } from '../adapters/MockImageAdapter';
import { PexelsImageAdapter } from '../adapters/PexelsImageAdapter';
import { PixabayImageAdapter } from '../adapters/PixabayImageAdapter';
import { UnsplashImageAdapter } from '../adapters/UnsplashImageAdapter';
import { WikimediaImageAdapter } from '../adapters/WikimediaImageAdapter';
import type { ImageProviderType } from '../types/image';
import { configured } from './env';
import type { IImageGenerator } from './IImageGenerator';

export const ImageGeneratorFactory = {
  /** Throws NotConfiguredError when the provider's variable was not given to this service. */
  getGenerator(provider: ImageProviderType): IImageGenerator {
    switch (provider) {
      case 'mock':
        return new MockImageAdapter(configured('MOCK_TIMEOUT', provider));
      case 'unsplash':
        return new UnsplashImageAdapter(configured('UNSPLASH_ACCESS_KEY', provider));
      case 'pexels':
        return new PexelsImageAdapter(configured('PEXELS_API_KEY', provider));
      case 'pixabay':
        return new PixabayImageAdapter(configured('PIXABAY_API_KEY', provider));
      case 'wikimedia':
        return new WikimediaImageAdapter(configured('WIKIMEDIA_USER_AGENT', provider));
    }
  },
};
