import { MockImageAdapter } from '../adapters/MockImageAdapter';
import { PexelsImageAdapter } from '../adapters/PexelsImageAdapter';
import { PixabayImageAdapter } from '../adapters/PixabayImageAdapter';
import { UnsplashImageAdapter } from '../adapters/UnsplashImageAdapter';
import { WikimediaImageAdapter } from '../adapters/WikimediaImageAdapter';
import type { ImageProviderType } from '../types/image';
import { configured, env } from './env';
import type { IImageGenerator } from './IImageGenerator';

export const ImageGeneratorFactory = {
  /** Throws NotConfiguredError when one of the provider's variables was not given to this service. */
  getGenerator(provider: ImageProviderType): IImageGenerator {
    switch (provider) {
      case 'mock':
        return new MockImageAdapter(configured('MOCK_TIMEOUT', provider));
      case 'unsplash':
        return new UnsplashImageAdapter(
          configured('UNSPLASH_ACCESS_KEY', provider),
          configured('UNSPLASH_APP_NAME', provider),
          env.PROVIDER_TIMEOUT_MS
        );
      case 'pexels':
        return new PexelsImageAdapter(configured('PEXELS_API_KEY', provider), env.PROVIDER_TIMEOUT_MS);
      case 'pixabay':
        return new PixabayImageAdapter(configured('PIXABAY_API_KEY', provider), env.PROVIDER_TIMEOUT_MS);
      case 'wikimedia':
        return new WikimediaImageAdapter(configured('WIKIMEDIA_USER_AGENT', provider), env.PROVIDER_TIMEOUT_MS);
    }
  },
};
