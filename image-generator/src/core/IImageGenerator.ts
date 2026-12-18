import type { ImageResult, SearchOptions } from '../types/image';

export interface IImageGenerator {
  /** One list of pictures per search query, in the same order. */
  generate(queries: string[], options: SearchOptions): Promise<ImageResult[][]>;
  /** Reports that these pictures were put on cards (the `useUrl` of each), where the provider asks for it. */
  reportUses(useUrls: string[]): Promise<void>;
}
