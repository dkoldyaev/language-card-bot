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

const DEFINITIONS_SCHEMA = {
  type: 'object',
  properties: { definitions: { type: 'array', items: { type: 'string' } } },
  required: ['definitions'],
  additionalProperties: false,
};

const validBody = {
  prompt: 'Define hello',
  provider: 'mock',
  model: 'test-model',
  jsonSchema: DEFINITIONS_SCHEMA,
  serviceTier: 'standard',
};

function providerReturning(generate: ILLMProvider['generate']): ILLMProvider {
  const provider: ILLMProvider = { generate, getModelInfo: vi.fn(), createBatch: vi.fn(), getBatch: vi.fn() };
  vi.mocked(LLMProviderFactory.getProvider).mockReturnValue(provider);
  return provider;
}

describe('POST /api/v1/generate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return 400 if required fields are missing', async () => {
    const res = await request(app).post('/api/v1/generate').send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_REQUEST');
  });

  it('should return 400 if invalid provider is provided', async () => {
    const res = await request(app)
      .post('/api/v1/generate')
      .send({ ...validBody, provider: 'unsupported_provider' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_REQUEST');
  });

  it('should return 400 for unknown keys (no aliases)', async () => {
    const { jsonSchema, ...rest } = validBody;
    const res = await request(app)
      .post('/api/v1/generate')
      .send({ ...rest, responseFormat: jsonSchema });

    expect(res.status).toBe(400);
  });

  it('should return 400 without a service tier', async () => {
    const { serviceTier: _, ...rest } = validBody;
    const res = await request(app).post('/api/v1/generate').send(rest);

    expect(res.status).toBe(400);
  });

  it('should reject a free-text format', async () => {
    const res = await request(app)
      .post('/api/v1/generate')
      .send({ ...validBody, jsonSchema: 'JSON object with definitions array of strings' });

    expect(res.status).toBe(400);
  });

  it('should reject a schema with an optional property', async () => {
    const res = await request(app)
      .post('/api/v1/generate')
      .send({
        ...validBody,
        jsonSchema: {
          type: 'object',
          properties: { definitions: { type: 'array', items: { type: 'string' } }, note: { type: 'string' } },
          required: ['definitions'],
          additionalProperties: false,
        },
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('every property must be required, not: note');
  });

  it('should reject a schema that allows extra properties', async () => {
    const res = await request(app)
      .post('/api/v1/generate')
      .send({ ...validBody, jsonSchema: { ...DEFINITIONS_SCHEMA, additionalProperties: true } });

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('additionalProperties must be false');
  });

  it('should return cached result if present in cache and it matches the schema', async () => {
    vi.mocked(redisClient.get).mockResolvedValueOnce(JSON.stringify({ definitions: ['Cached 1'] }));

    const res = await request(app).post('/api/v1/generate').send(validBody);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ definitions: ['Cached 1'] });
    expect(LLMProviderFactory.getProvider).not.toHaveBeenCalled();
  });

  it('should ask the model again when the cached result does not match the schema', async () => {
    vi.mocked(redisClient.get).mockResolvedValueOnce(JSON.stringify({ cached: true }));
    providerReturning(vi.fn().mockResolvedValue({ definitions: ['Fresh 1'] }));

    const res = await request(app).post('/api/v1/generate').send(validBody);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ definitions: ['Fresh 1'] });
    expect(redisClient.set).toHaveBeenCalled();
  });

  it('should call provider and return structured data', async () => {
    const provider = providerReturning(vi.fn().mockResolvedValue({ definitions: ['Definition 1', 'Definition 2'] }));

    const res = await request(app).post('/api/v1/generate').send(validBody);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ definitions: ['Definition 1', 'Definition 2'] });
    expect(LLMProviderFactory.getProvider).toHaveBeenCalledWith('mock');
    expect(provider.generate).toHaveBeenCalledWith({
      prompt: 'Define hello',
      model: 'test-model',
      jsonSchema: DEFINITIONS_SCHEMA,
      serviceTier: 'standard',
    });
    expect(redisClient.set).toHaveBeenCalled();
  });

  it('should pass the service tier to the provider', async () => {
    const provider = providerReturning(vi.fn().mockResolvedValue({ definitions: [] }));

    const res = await request(app)
      .post('/api/v1/generate')
      .send({ ...validBody, provider: 'gemini', model: 'gemini-3.1-flash-lite', serviceTier: 'flex' });

    expect(res.status).toBe(200);
    expect(provider.generate).toHaveBeenCalledWith(expect.objectContaining({ serviceTier: 'flex' }));
  });

  it('should reject an unknown service tier', async () => {
    const res = await request(app)
      .post('/api/v1/generate')
      .send({ ...validBody, serviceTier: 'cheap' });

    expect(res.status).toBe(400);
  });

  it('should answer 502 INVALID_OUTPUT when the answer does not match the schema, and not cache it', async () => {
    providerReturning(vi.fn().mockResolvedValue({ definitions: 'not an array' }));

    const res = await request(app).post('/api/v1/generate').send(validBody);

    expect(res.status).toBe(502);
    expect(res.body.error).toBe('INVALID_OUTPUT');
    expect(redisClient.set).not.toHaveBeenCalled();
  });

  it('should answer 422 OUTPUT_TRUNCATED when the model hit its output limit, and not cache it', async () => {
    providerReturning(vi.fn().mockRejectedValue(new OutputTruncatedError('gemini', 'gemini-3.1-flash-lite')));

    const res = await request(app)
      .post('/api/v1/generate')
      .send({ ...validBody, provider: 'gemini', model: 'gemini-3.1-flash-lite' });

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
