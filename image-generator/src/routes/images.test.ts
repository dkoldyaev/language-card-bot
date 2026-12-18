import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { redisClient } from '../core/cache';
import { ImageGeneratorFactory } from '../core/ImageGeneratorFactory';
import type { ImageResult } from '../types/image';
import { buildCacheKey, imagesRouter } from './images';

vi.mock('../core/cache', () => ({
  redisClient: {
    mget: vi.fn(),
    pipeline: vi.fn(),
    on: vi.fn(),
  },
}));

function image(url: string): ImageResult {
  return {
    url,
    hotlink: true,
    authorName: 'Author',
    authorUrl: 'https://example.com/author',
    pageUrl: `${url}/page`,
    providerName: 'Example',
    providerUrl: 'https://example.com/',
    license: null,
    description: 'a picture',
    useUrl: null,
  };
}

describe('POST /api/v1/images', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/images', imagesRouter);

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('does not cache empty or failed image URLs in redis', async () => {
    vi.spyOn(redisClient, 'mget').mockResolvedValue([null] as unknown as string[]);
    const mockPipeline = {
      set: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    };
    vi.spyOn(redisClient, 'pipeline').mockReturnValue(mockPipeline as unknown as ReturnType<typeof redisClient.pipeline>);

    const mockGenerator = {
      generate: vi.fn().mockResolvedValue([[]]),
    };
    vi.spyOn(ImageGeneratorFactory, 'getGenerator').mockReturnValue(mockGenerator as never);

    const res = await request(app)
      .post('/api/v1/images')
      .send({
        queries: ['nonexistentword'],
        provider: 'mock',
        perQuery: 3,
      });

    expect(res.status).toBe(200);
    expect(res.body).toEqual([[]]);
    expect(mockPipeline.set).not.toHaveBeenCalled();
  });

  describe('buildCacheKey', () => {
    it('keys a query by its lowercase text, so the same search is cached once', () => {
      expect(buildCacheKey('mock', ' River Bank ', 10)).toBe('image-generator:v5:mock:10:river bank');
      expect(buildCacheKey('mock', 'river bank', 10)).toBe(buildCacheKey('mock', 'River bank', 10));
      expect(buildCacheKey('mock', 'river bank', 3)).not.toBe(buildCacheKey('mock', 'river bank', 10));
    });
  });

  it('validates request and returns 400 for an empty queries array', async () => {
    const res = await request(app)
      .post('/api/v1/images')
      .send({ queries: [], provider: 'mock' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid request data');
  });

  it('validates request and returns 400 for an empty query', async () => {
    const res = await request(app)
      .post('/api/v1/images')
      .send({ queries: ['  '], provider: 'mock' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid request data');
  });


  it('validates request and returns 400 for non-English queries', async () => {
    const res = await request(app)
      .post('/api/v1/images')
      .send({
        queries: ['яблоко фрукт'],
        provider: 'mock',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid request data');
    expect(JSON.stringify(res.body.details)).toContain('must be in English');
  });

  it('validates request and returns 400 for missing provider', async () => {
    const res = await request(app)
      .post('/api/v1/images')
      .send({ queries: ['cat'] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid request data');
  });

  it('generates images and caches them in redis on cache miss', async () => {
    vi.spyOn(redisClient, 'mget').mockResolvedValue([null, null] as unknown as string[]);
    const mockPipeline = {
      set: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    };
    vi.spyOn(redisClient, 'pipeline').mockReturnValue(mockPipeline as unknown as ReturnType<typeof redisClient.pipeline>);

    const res = await request(app)
      .post('/api/v1/images')
      .send({
        queries: ['car part air filter', 'cat pet'],
        provider: 'mock',
        perQuery: 3,
      });

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(2);
    expect(res.body[0][0].url).toContain('https://mockimage.tw/photo/');
    expect(res.body[1][0].url).toContain('https://mockimage.tw/photo/');
    expect(res.body[0][0]).toMatchObject({ hotlink: true, authorName: 'Mock Author', providerName: 'Mock' });
    expect(mockPipeline.set).toHaveBeenCalledTimes(2);
    expect(mockPipeline.set).toHaveBeenCalledWith(
      'image-generator:v5:mock:3:car part air filter',
      expect.stringContaining('https://mockimage.tw/photo/'),
      'EX',
      365 * 24 * 60 * 60
    );
    expect(mockPipeline.exec).toHaveBeenCalledTimes(1);
  });

  it('uses cached images from redis when available (full cache hit)', async () => {
    const cachedUrls = [image('https://cached.site/image-1.jpg')];
    vi.spyOn(redisClient, 'mget').mockResolvedValue([JSON.stringify(cachedUrls)] as unknown as string[]);
    const getGeneratorSpy = vi.spyOn(ImageGeneratorFactory, 'getGenerator');

    const res = await request(app)
      .post('/api/v1/images')
      .send({
        queries: ['cat pet'],
        provider: 'mock',
        perQuery: 3,
      });

    expect(res.status).toBe(200);
    expect(res.body).toEqual([cachedUrls]);
    expect(getGeneratorSpy).not.toHaveBeenCalled();
  });

  it('handles partial cache hits: only generates uncached images and preserves order', async () => {
    const cachedUrls = [image('https://cached.site/cat.jpg')];
    vi.spyOn(redisClient, 'mget').mockResolvedValue([JSON.stringify(cachedUrls), null] as unknown as string[]);
    const mockPipeline = {
      set: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    };
    vi.spyOn(redisClient, 'pipeline').mockReturnValue(mockPipeline as unknown as ReturnType<typeof redisClient.pipeline>);

    const mockGenerator = {
      generate: vi.fn().mockResolvedValue([[image('https://generated.site/dog.jpg')]]),
    };
    vi.spyOn(ImageGeneratorFactory, 'getGenerator').mockReturnValue(mockGenerator as never);

    const res = await request(app)
      .post('/api/v1/images')
      .send({
        queries: ['cat', 'dog'],
        provider: 'mock',
        perQuery: 3,
      });

    expect(res.status).toBe(200);
    expect(res.body).toEqual([cachedUrls, [image('https://generated.site/dog.jpg')]]);
    expect(mockGenerator.generate).toHaveBeenCalledTimes(1);
    expect(mockGenerator.generate).toHaveBeenCalledWith(['dog'], { perQuery: 3 });
    expect(mockPipeline.set).toHaveBeenCalledTimes(1);
    expect(mockPipeline.set).toHaveBeenCalledWith(
      'image-generator:v5:mock:3:dog',
      JSON.stringify([image('https://generated.site/dog.jpg')]),
      'EX',
      365 * 24 * 60 * 60
    );
    expect(mockPipeline.exec).toHaveBeenCalledTimes(1);
  });

  it('caches pixabay responses for 24 hours only, as long as its picture URLs live', async () => {
    vi.spyOn(redisClient, 'mget').mockResolvedValue([null] as unknown as string[]);
    const mockPipeline = {
      set: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue([]),
    };
    vi.spyOn(redisClient, 'pipeline').mockReturnValue(mockPipeline as unknown as ReturnType<typeof redisClient.pipeline>);
    vi.spyOn(ImageGeneratorFactory, 'getGenerator').mockReturnValue({
      generate: vi.fn().mockResolvedValue([[{ ...image('https://pixabay.com/get/x_640.jpg'), hotlink: false }]]),
    } as never);

    const res = await request(app).post('/api/v1/images').send({ queries: ['apple'], provider: 'pixabay', perQuery: 3 });

    expect(res.status).toBe(200);
    expect(mockPipeline.set).toHaveBeenCalledWith('image-generator:v5:pixabay:3:apple', expect.any(String), 'EX', 24 * 60 * 60);
  });

  describe('POST /uses', () => {
    it('reports the uses to the provider', async () => {
      const reportUses = vi.fn().mockResolvedValue(undefined);
      vi.spyOn(ImageGeneratorFactory, 'getGenerator').mockReturnValue({ reportUses } as never);
      const useUrl = 'https://api.unsplash.com/photos/xyz/download?ixid=abc';

      const res = await request(app).post('/api/v1/images/uses').send({ provider: 'unsplash', useUrls: [useUrl] });

      expect(res.status).toBe(204);
      expect(reportUses).toHaveBeenCalledWith([useUrl]);
    });

    it('refuses URLs outside the Unsplash API, so the service cannot be made to call anything else', async () => {
      const getGenerator = vi.spyOn(ImageGeneratorFactory, 'getGenerator');

      const res = await request(app)
        .post('/api/v1/images/uses')
        .send({ provider: 'unsplash', useUrls: ['http://redis:6379/'] });

      expect(res.status).toBe(400);
      expect(getGenerator).not.toHaveBeenCalled();
    });
  });
});
