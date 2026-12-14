import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { redisClient } from '../core/cache';
import { type ILLMProvider, OutputTruncatedError } from '../core/ILLMProvider';
import { LLMProviderFactory } from '../core/LLMProviderFactory';
import app from '../index';

vi.mock('../core/LLMProviderFactory', () => ({
  LLMProviderFactory: {
    getProvider: vi.fn(),
  },
}));

vi.mock('../core/cache', () => ({
  redisClient: {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
  },
}));

describe('POST /api/v1/generate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return 400 if required fields are missing', async () => {
    const res = await request(app)
      .post('/api/v1/generate')
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid request data');
  });

  it('should return 400 if invalid provider is provided', async () => {
    const res = await request(app)
      .post('/api/v1/generate')
      .send({
        prompt: 'test',
        provider: 'unsupported_provider',
        model: 'some-model',
        jsonFormat: { definitions: ['string'] },
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid request data');
  });

  it('should return cached result if present in cache', async () => {
    vi.mocked(redisClient.get).mockResolvedValueOnce(JSON.stringify({ cached: true, definitions: ['Cached 1'] }));

    const res = await request(app)
      .post('/api/v1/generate')
      .send({
        prompt: 'Define hello',
        provider: 'mock',
        model: 'test-model',
        jsonFormat: 'JSON format',
      });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ cached: true, definitions: ['Cached 1'] });
    expect(LLMProviderFactory.getProvider).not.toHaveBeenCalled();
  });

  it('should call provider and return structured data with string jsonFormat', async () => {
    const mockProvider: ILLMProvider = {
      generate: vi.fn().mockResolvedValue({ definitions: ['Definition 1', 'Definition 2'] }),
      getModelInfo: vi.fn(),
      createBatch: vi.fn(),
      getBatch: vi.fn(),
    };
    vi.mocked(LLMProviderFactory.getProvider).mockReturnValue(mockProvider);

    const res = await request(app)
      .post('/api/v1/generate')
      .send({
        prompt: 'Define hello',
        provider: 'mock',
        model: 'test-model',
        jsonFormat: 'JSON object with definitions array of strings',
      });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ definitions: ['Definition 1', 'Definition 2'] });
    expect(LLMProviderFactory.getProvider).toHaveBeenCalledWith('mock');
    expect(mockProvider.generate).toHaveBeenCalledWith({
      prompt: 'Define hello',
      model: 'test-model',
      jsonFormat: 'JSON object with definitions array of strings',
    });
    expect(redisClient.set).toHaveBeenCalled();
  });

  it('should call provider and return structured data with object jsonFormat', async () => {
    const mockProvider: ILLMProvider = {
      generate: vi.fn().mockResolvedValue({ definitions: ['Mistral def 1'] }),
      getModelInfo: vi.fn(),
      createBatch: vi.fn(),
      getBatch: vi.fn(),
    };
    vi.mocked(LLMProviderFactory.getProvider).mockReturnValue(mockProvider);

    const res = await request(app)
      .post('/api/v1/generate')
      .send({
        prompt: 'Define bonjour',
        provider: 'mistral',
        model: 'mistral-large-latest',
        jsonFormat: {
          type: 'object',
          properties: { definitions: { type: 'array', items: { type: 'string' } } },
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ definitions: ['Mistral def 1'] });
    expect(LLMProviderFactory.getProvider).toHaveBeenCalledWith('mistral');
    expect(redisClient.set).toHaveBeenCalled();
  });

  it('should pass the service tier to the provider', async () => {
    const mockProvider: ILLMProvider = {
      generate: vi.fn().mockResolvedValue({ words: ['apple'] }),
      getModelInfo: vi.fn(),
      createBatch: vi.fn(),
      getBatch: vi.fn(),
    };
    vi.mocked(LLMProviderFactory.getProvider).mockReturnValue(mockProvider);

    const res = await request(app)
      .post('/api/v1/generate')
      .send({ prompt: 'Words', provider: 'gemini', model: 'gemini-3.1-flash-lite', jsonFormat: 'words', serviceTier: 'flex' });

    expect(res.status).toBe(200);
    expect(mockProvider.generate).toHaveBeenCalledWith(expect.objectContaining({ serviceTier: 'flex' }));
  });

  it('should reject an unknown service tier', async () => {
    const res = await request(app)
      .post('/api/v1/generate')
      .send({ prompt: 'Words', provider: 'gemini', model: 'm', jsonFormat: 'words', serviceTier: 'cheap' });

    expect(res.status).toBe(400);
  });

  it('should answer 422 OUTPUT_TRUNCATED when the model hit its output limit, and not cache it', async () => {
    const mockProvider: ILLMProvider = {
      generate: vi.fn().mockRejectedValue(new OutputTruncatedError('gemini', 'gemini-3.1-flash-lite')),
      getModelInfo: vi.fn(),
      createBatch: vi.fn(),
      getBatch: vi.fn(),
    };
    vi.mocked(LLMProviderFactory.getProvider).mockReturnValue(mockProvider);

    const res = await request(app)
      .post('/api/v1/generate')
      .send({ prompt: 'Huge', provider: 'gemini', model: 'gemini-3.1-flash-lite', jsonFormat: 'words' });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe('OUTPUT_TRUNCATED');
    expect(redisClient.set).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/models', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return the output token limit of the model', async () => {
    const mockProvider: ILLMProvider = {
      generate: vi.fn(),
      getModelInfo: vi.fn().mockResolvedValue({ outputTokenLimit: 65536 }),
      createBatch: vi.fn(),
      getBatch: vi.fn(),
    };
    vi.mocked(LLMProviderFactory.getProvider).mockReturnValue(mockProvider);

    const res = await request(app).get('/api/v1/models').query({ provider: 'gemini', model: 'gemini-3.1-flash-lite' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ outputTokenLimit: 65536 });
    expect(mockProvider.getModelInfo).toHaveBeenCalledWith('gemini-3.1-flash-lite');
  });

  it('should return 400 without a model', async () => {
    const res = await request(app).get('/api/v1/models').query({ provider: 'gemini' });
    expect(res.status).toBe(400);
  });
});
