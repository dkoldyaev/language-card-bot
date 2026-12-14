import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../app';

describe('Swagger & OpenAPI Documentation', () => {
  it('GET /api/docs/openapi.json should return OpenAPI 3.0 specification with Mercure events', async () => {
    const res = await request(app).get('/api/docs/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.info.title).toBe('Language Card Bot API');
    expect(res.body.paths).toHaveProperty('/api/v1/auth/anonymous');
    expect(res.body.paths).toHaveProperty('/api/v1/quiz/start');
    expect(res.body.paths).toHaveProperty('/api/v1/add_word');

    // Verify Mercure events documentation
    const schemas = res.body.components.schemas;
    expect(schemas).toHaveProperty('MercureEvent_Base');
    expect(schemas).toHaveProperty('MercureEvent_StateSync');
    expect(schemas).toHaveProperty('MercureEvent_Echo');
    expect(schemas).toHaveProperty('MercureEvent_SettingsSync');
    expect(schemas).toHaveProperty('MercureEvent_DictionariesSync');
    expect(schemas).toHaveProperty('MercureEvent_DictionaryAddProcessing');
    expect(schemas).toHaveProperty('MercureEvent_DictionaryAddDefinitionsReceived');
    expect(schemas).toHaveProperty('MercureEvent_DefinitionTranslateLoaded');
    expect(schemas).toHaveProperty('MercureEvent_QuizCard');
    expect(schemas).toHaveProperty('MercureEvent_QuizVariants');
    expect(schemas).toHaveProperty('MercureEvent_QuizDefinitionTranslation');
    expect(schemas).toHaveProperty('MercureEvent_QuizAnswerEvaluation');
    expect(schemas).toHaveProperty('MercureEvent_QuizCleanup');
    expect(schemas).toHaveProperty('MercureEvent_DefinitionImagesLoaded');
  });

  it('GET /api/docs/ should serve Swagger UI HTML', async () => {
    const res = await request(app).get('/api/docs/');

    expect(res.status).toBe(200);
    expect(res.text).toContain('swagger-ui');
  });
});
