export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Language Card Bot API',
    version: '1.0.0',
    description: `API сервиса Language Card Bot (интервальное повторение, карточки слов, квизы, словари и генерация контента).
    
### Realtime Mercure Events (SSE)
Сервис использует **Mercure Hub** для отправки Server-Sent Events (SSE) в реальном времени.
- **Топик пользователя:** \`{BASE_DOMAIN}/v1/users/{username}\`
- **Авторизация в Mercure:** Клиент получает JWT-токен \`mercureToken\` при авторизации (в ответах \`/api/v1/auth/anonymous\`, \`/api/v1/auth/google\`, \`/api/v1/auth/login\`, \`/api/v1/auth/register\`).
- Все события содержат поля \`version: "v1"\` и \`type: string\`. См. схемы событий в разделе компонентов \`schemas\` с префиксом \`MercureEvent_\`.`,
  },
  servers: [
    {
      url: '/api/v1',
      description: 'API v1 root',
    },
    {
      url: '/',
      description: 'Server root',
    },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'JWT токен пользователя в заголовке Authorization: Bearer <token>',
      },
    },
    schemas: {
      CardImage: {
        type: 'object',
        description:
          'A card picture with the credit its provider requires (Unsplash, Pexels, Pixabay, Wikimedia Commons). When hosted is true the picture is served by GET /api/v1/image/{id}/file instead of url.',
        properties: {
          id: { type: 'number' },
          url: { type: 'string' },
          source: { type: 'string' },
          hosted: { type: 'boolean' },
          authorName: { type: 'string' },
          authorUrl: { type: 'string', nullable: true },
          pageUrl: { type: 'string' },
          providerName: { type: 'string' },
          providerUrl: { type: 'string' },
          license: { type: 'string', nullable: true },
        },
        required: ['id', 'url', 'source', 'hosted', 'authorName', 'authorUrl', 'pageUrl', 'providerName', 'providerUrl', 'license'],
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          error: { type: 'string' },
        },
        required: ['error'],
      },
      AuthUser: {
        type: 'object',
        properties: {
          id: { type: 'number' },
          username: { type: 'string' },
          email: { type: 'string', nullable: true },
          isAdmin: { type: 'boolean' },
          isGuest: { type: 'boolean' },
          createdAt: { type: 'string', format: 'date-time' },
        },
        required: ['id', 'username', 'isAdmin', 'isGuest', 'createdAt'],
      },
      AuthResponse: {
        type: 'object',
        properties: {
          token: { type: 'string', description: 'JWT токен для авторизации запросов' },
          mercureToken: { type: 'string', description: 'Mercure JWT токен для подписки на персональные события SSE' },
          user: { $ref: '#/components/schemas/AuthUser' },
        },
        required: ['token', 'user'],
      },
      GoogleAuthRequest: {
        type: 'object',
        properties: {
          credential: { type: 'string', description: 'Google ID token (JWT)' },
        },
        required: ['credential'],
      },
      UsernameAuthRequest: {
        type: 'object',
        properties: {
          username: { type: 'string', minLength: 1 },
        },
        required: ['username'],
      },
      MigrateGuestRequest: {
        type: 'object',
        properties: {
          dictionaries: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                targetLanguage: { type: 'string' },
                baseLanguage: { type: 'string' },
              },
              required: ['name', 'targetLanguage', 'baseLanguage'],
            },
          },
          words: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                targetLanguage: { type: 'string' },
                baseLanguage: { type: 'string' },
                definitions: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      text: { type: 'string' },
                      translation: { type: 'string', nullable: true },
                    },
                    required: ['text'],
                  },
                },
              },
              required: ['text', 'targetLanguage', 'baseLanguage', 'definitions'],
            },
          },
          quizAttempts: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                wordText: { type: 'string' },
                result: { type: 'string', enum: ['SUCCESS', 'CLOSE_MATCH', 'INCORRECT'] },
                createdAt: { type: 'string', format: 'date-time' },
              },
              required: ['wordText', 'result'],
            },
          },
        },
        required: ['dictionaries', 'words', 'quizAttempts'],
      },
      DictionaryInfo: {
        type: 'object',
        properties: {
          id: { type: 'number' },
          name: { type: 'string' },
          targetLanguage: { type: 'string' },
          baseLanguage: { type: 'string' },
        },
        required: ['id', 'name', 'targetLanguage', 'baseLanguage'],
      },
      DictionaryItemDto: {
        type: 'object',
        properties: {
          id: { type: 'number' },
          name: { type: 'string' },
          targetLanguage: { type: 'string' },
          baseLanguage: { type: 'string' },
          wordCount: { type: 'number' },
          isActive: { type: 'boolean' },
          createdAt: { type: 'string' },
        },
        required: ['id', 'name', 'targetLanguage', 'baseLanguage', 'wordCount', 'isActive', 'createdAt'],
      },
      CreateDictionaryRequest: {
        type: 'object',
        properties: {
          name: { type: 'string', maxLength: 100 },
          targetLanguage: { type: 'string', example: 'en' },
          baseLanguage: { type: 'string', example: 'ru' },
        },
        required: ['targetLanguage', 'baseLanguage'],
      },
      UpdateDictionaryRequest: {
        type: 'object',
        properties: {
          name: { type: 'string', maxLength: 100 },
          targetLanguage: { type: 'string', example: 'en' },
          baseLanguage: { type: 'string', example: 'ru' },
        },
      },
      AddWordRequest: {
        type: 'object',
        properties: {
          word: { type: 'string', minLength: 1 },
          dictionaryId: { type: 'number' },
        },
        required: ['word', 'dictionaryId'],
      },
      AddWordBatchRequest: {
        type: 'object',
        properties: {
          words: {
            type: 'array',
            items: { type: 'string', minLength: 1 },
          },
          dictionaryId: { type: 'number' },
        },
        required: ['words', 'dictionaryId'],
      },
      DefinitionAddRequest: {
        type: 'object',
        properties: {
          wordId: { type: 'number', minimum: 1 },
          text: { type: 'string', minLength: 1, maxLength: 500 },
        },
        required: ['wordId', 'text'],
      },
      DefinitionEditRequest: {
        type: 'object',
        properties: {
          text: { type: 'string', minLength: 1, maxLength: 500 },
        },
        required: ['text'],
      },
      DefinitionTranslateEditRequest: {
        type: 'object',
        properties: {
          text: { type: 'string', minLength: 1 },
        },
        required: ['text'],
      },
      WordDeleteBulkRequest: {
        type: 'object',
        properties: {
          wordIds: {
            type: 'array',
            items: { type: 'number' },
          },
        },
        required: ['wordIds'],
      },
      QuizStartRequest: {
        type: 'object',
        properties: {
          dictionaryId: { type: 'number' },
        },
        required: ['dictionaryId'],
      },
      QuizVariantsRequest: {
        type: 'object',
        properties: {
          dictionaryId: { type: 'number' },
        },
        required: ['dictionaryId'],
      },
      QuizTranslateDefinitionRequest: {
        type: 'object',
        properties: {
          dictionaryId: { type: 'number' },
        },
        required: ['dictionaryId'],
      },
      QuizAnswerRequest: {
        type: 'object',
        properties: {
          dictionaryId: { type: 'number' },
          suggestion: { type: 'string', minLength: 1 },
        },
        required: ['dictionaryId', 'suggestion'],
      },
      QuizNextCardRequest: {
        type: 'object',
        properties: {
          dictionaryId: { type: 'number' },
        },
        required: ['dictionaryId'],
      },
      QuizNextDefinitionRequest: {
        type: 'object',
        properties: {
          dictionaryId: { type: 'number' },
        },
        required: ['dictionaryId'],
      },
      ApplyPresetRequest: {
        type: 'object',
        properties: {
          dictionaryId: { type: 'number' },
          presetId: { type: 'number' },
        },
        required: ['dictionaryId', 'presetId'],
      },
      CreatePresetRequest: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 200 },
          description: { type: 'string', maxLength: 1000, nullable: true },
          for_language: { type: 'string' },
          forLanguage: { type: 'string' },
          type: { type: 'string', minLength: 1 },
          body: { type: 'object' },
        },
        required: ['title', 'type', 'body'],
      },
      UpdatePresetRequest: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 200 },
          description: { type: 'string', maxLength: 1000, nullable: true },
          for_language: { type: 'string' },
          forLanguage: { type: 'string' },
          type: { type: 'string', minLength: 1 },
          body: { type: 'object' },
        },
      },
      EchoRequest: {
        type: 'object',
        properties: {
          message: { type: 'string' },
        },
        additionalProperties: true,
      },

      /* Mercure Real-Time SSE Events schemas */
      MercureEvent_Base: {
        type: 'object',
        properties: {
          version: { type: 'string', example: 'v1' },
          type: { type: 'string' },
        },
        required: ['version', 'type'],
      },
      MercureEvent_StateSync: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'state_sync' },
              activeDictionaryId: { type: 'number', nullable: true },
              activeDictionary: {
                type: 'object',
                nullable: true,
                properties: {
                  id: { type: 'number' },
                  name: { type: 'string' },
                  targetLanguage: { type: 'string' },
                  baseLanguage: { type: 'string' },
                },
              },
              currentWordId: { type: 'number', nullable: true },
              currentWord: {
                type: 'object',
                nullable: true,
                properties: {
                  id: { type: 'number' },
                  text: { type: 'string' },
                },
              },
              showVariants: { type: 'boolean' },
              showDefinitionTranslation: { type: 'boolean' },
              currentDefinitionId: { type: 'number', nullable: true },
              currentDefinition: {
                type: 'object',
                nullable: true,
                properties: {
                  id: { type: 'number' },
                  text: { type: 'string' },
                  translation: { type: 'string', nullable: true },
                  images: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/CardImage' },
                  },
                },
              },
            },
          },
        ],
      },
      MercureEvent_Echo: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'echo' },
              message: { type: 'string' },
              data: { type: 'object' },
              user: {
                type: 'object',
                properties: {
                  username: { type: 'string' },
                },
                required: ['username'],
              },
            },
            required: ['type', 'message', 'user'],
          },
        ],
      },
      MercureEvent_SettingsSync: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'settings_sync' },
              settings: {
                type: 'object',
                properties: {
                  baseLanguage: { type: 'string' },
                  targetLanguage: { type: 'string' },
                },
                required: ['baseLanguage', 'targetLanguage'],
              },
            },
            required: ['type', 'settings'],
          },
        ],
      },
      MercureEvent_DictionariesSync: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'dictionaries_sync' },
              dictionaries: {
                type: 'array',
                items: { $ref: '#/components/schemas/DictionaryItemDto' },
              },
              activeDictionaryId: { type: 'number', nullable: true },
            },
            required: ['type', 'dictionaries'],
          },
        ],
      },
      MercureEvent_DictionaryAddProcessing: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'dictionary_add_processing' },
              words: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    wordId: { type: 'number' },
                    word: { type: 'string' },
                    presets: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          id: { type: 'number' },
                          title: { type: 'string' },
                        },
                      },
                    },
                  },
                  required: ['wordId', 'word'],
                },
              },
            },
            required: ['type', 'words'],
          },
        ],
      },
      MercureEvent_DictionaryAddDefinitionsReceived: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'dictionary_add_definitions_received' },
              words: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    wordId: { type: 'number' },
                    word: { type: 'string' },
                    definitions: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          id: { type: 'number' },
                          text: { type: 'string' },
                        },
                        required: ['id', 'text'],
                      },
                    },
                  },
                  required: ['wordId', 'word', 'definitions'],
                },
              },
            },
            required: ['type', 'words'],
          },
        ],
      },
      MercureEvent_DefinitionTranslateLoaded: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'definition_translate_loaded' },
              words: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    wordId: { type: 'number' },
                    definitions: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          id: { type: 'number' },
                          translation: { type: 'string' },
                        },
                        required: ['id', 'translation'],
                      },
                    },
                  },
                  required: ['wordId', 'definitions'],
                },
              },
            },
            required: ['type', 'words'],
          },
        ],
      },
      MercureEvent_DefinitionImagesLoaded: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'definition_images_loaded' },
              wordId: { type: 'number' },
              definitions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'number' },
                    images: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/CardImage' },
                    },
                  },
                  required: ['id', 'images'],
                },
              },
            },
            required: ['type', 'definitions'],
          },
        ],
      },
      MercureEvent_QuizCard: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'quiz_card' },
              wordId: { type: 'number' },
              definition: {
                type: 'object',
                properties: {
                  id: { type: 'number' },
                  text: { type: 'string' },
                  translation: { type: 'string', nullable: true },
                  images: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/CardImage' },
                  },
                },
                required: ['id', 'text'],
              },
            },
            required: ['type', 'wordId', 'definition'],
          },
        ],
      },
      MercureEvent_QuizVariants: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'quiz_variants' },
              variants: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['type', 'variants'],
          },
        ],
      },
      MercureEvent_QuizDefinitionTranslation: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'quiz_definition_translation' },
              translation: { type: 'string' },
            },
            required: ['type', 'translation'],
          },
        ],
      },
      MercureEvent_QuizAnswerEvaluation: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'quiz_answer_evaluation' },
              result: { type: 'string', enum: ['SUCCESS', 'CLOSE_MATCH', 'INCORRECT'] },
              suggestion: { type: 'string' },
            },
            required: ['type', 'result', 'suggestion'],
          },
        ],
      },
      MercureEvent_QuizCleanup: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'quiz_cleanup' },
            },
            required: ['type'],
          },
        ],
      },
      MercureEvent_DictionaryAddDuplicate: {
        allOf: [
          { $ref: '#/components/schemas/MercureEvent_Base' },
          {
            type: 'object',
            properties: {
              type: { type: 'string', example: 'dictionary_add_duplicate' },
              words: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['type', 'words'],
          },
        ],
      },
    },
  },
  paths: {
    '/health': {
      get: {
        summary: 'Root Health Check',
        tags: ['System'],
        responses: {
          '200': {
            description: 'Status OK',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { status: { type: 'string', example: 'ok' } },
                },
              },
            },
          },
        },
      },
    },
    '/api/health': {
      get: {
        summary: 'API Health Check',
        tags: ['System'],
        responses: {
          '200': {
            description: 'Status OK',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { status: { type: 'string', example: 'ok' } },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/auth/anonymous': {
      post: {
        summary: 'Создание гостевой анонимной сессии',
        tags: ['Auth'],
        responses: {
          '200': {
            description: 'Успешная авторизация анонимного пользователя',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AuthResponse' },
              },
            },
          },
          '500': {
            description: 'Ошибка сервера',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/v1/auth/register': {
      post: {
        summary: 'Регистрация тестового пользователя по username',
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UsernameAuthRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Пользователь зарегистрирован',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AuthResponse' },
              },
            },
          },
          '400': {
            description: 'Username уже занят или не передан',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/v1/auth/login': {
      post: {
        summary: 'Вход тестового пользователя по username',
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UsernameAuthRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Успешный вход',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AuthResponse' },
              },
            },
          },
          '401': {
            description: 'Пользователь не найден',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/v1/auth/google': {
      post: {
        summary: 'Авторизация через Google OAuth',
        tags: ['Auth'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/GoogleAuthRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Успешная авторизация через Google',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AuthResponse' },
              },
            },
          },
          '400': {
            description: 'Некорректный токен',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/v1/auth/me': {
      get: {
        summary: 'Получить профиль текущего пользователя',
        tags: ['Auth'],
        security: [{ BearerAuth: [] }],
        responses: {
          '200': {
            description: 'Профиль пользователя',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    user: { $ref: '#/components/schemas/AuthUser' },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Не авторизован',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ErrorResponse' },
              },
            },
          },
        },
      },
    },
    '/api/v1/auth/migrate-guest': {
      post: {
        summary: 'Миграция данных из гостевой сессии в учетную запись',
        tags: ['Auth'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/MigrateGuestRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Данные успешно мигрированы',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    message: { type: 'string' },
                    migratedWordsCount: { type: 'number' },
                    migratedQuizAttemptsCount: { type: 'number' },
                  },
                },
              },
            },
          },
          '401': {
            description: 'Не авторизован',
          },
        },
      },
    },
    '/api/v1/state/sync': {
      post: {
        summary: 'Запрос синхронизации текущего состояния (активный словарь, карточка квиза)',
        description: 'Отправляет текущее состояние в ответ и дублирует через Mercure событие `state_sync`',
        tags: ['State'],
        security: [{ BearerAuth: [] }],
        responses: {
          '200': {
            description: 'Синхронизированное состояние',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    message: { type: 'string' },
                    state: { $ref: '#/components/schemas/MercureEvent_StateSync' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/add_word': {
      post: {
        summary: 'Добавить слово в словарь',
        description: 'Добавляет слово в базу и ставит в очередь фоновое получение определений/переводов. Публикует Mercure события: `dictionary_add_processing`, `dictionary_add_definitions_received`, `definition_translate_loaded`.',
        tags: ['Words'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AddWordRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Слово поставлено в очередь на обработку',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    message: { type: 'string' },
                  },
                },
              },
            },
          },
          '400': {
            description: 'Ошибка валидации или дубликат',
          },
        },
      },
    },
    '/api/v1/add_word/batch': {
      post: {
        summary: 'Пакетное добавление слов в словарь',
        tags: ['Words'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AddWordBatchRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Результат пакетного добавления',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    message: { type: 'string' },
                    addedCount: { type: 'number' },
                    duplicateCount: { type: 'number' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/word_delete/{wordId}': {
      delete: {
        summary: 'Удалить слово из словаря',
        tags: ['Words'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'wordId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Слово удалено',
          },
          '404': {
            description: 'Слово не найдено',
          },
        },
      },
    },
    '/api/v1/word_delete/bulk': {
      post: {
        summary: 'Массовое удаление слов',
        tags: ['Words'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/WordDeleteBulkRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Слова успешно удалены',
          },
        },
      },
    },
    '/api/v1/definition_add': {
      post: {
        summary: 'Добавить определение к слову вручную',
        tags: ['Definitions'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/DefinitionAddRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Определение добавлено',
          },
        },
      },
    },
    '/api/v1/definition_edit/{id}': {
      put: {
        summary: 'Редактировать текст определения',
        tags: ['Definitions'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/DefinitionEditRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Определение обновлено',
          },
        },
      },
    },
    '/api/v1/definition_translate_edit/{id}': {
      put: {
        summary: 'Редактировать перевод определения',
        tags: ['Definitions'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/DefinitionTranslateEditRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Перевод обновлен',
          },
        },
      },
    },
    '/api/v1/definition_delete/{id}': {
      delete: {
        summary: 'Удалить определение',
        tags: ['Definitions'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Определение удалено',
          },
        },
      },
    },
    '/api/v1/image/{definitionId}/{imageId}': {
      delete: {
        summary: 'Удалить привязанное к определению изображение',
        tags: ['Definitions'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'definitionId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
          {
            name: 'imageId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Изображение удалено',
          },
        },
      },
    },
    '/api/v1/dictionary': {
      get: {
        summary: 'Получить слова и определения выбранного словаря',
        tags: ['Dictionaries'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'dictionaryId',
            in: 'query',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Слова и структура словаря',
          },
          '400': {
            description: 'dictionaryId отсутствует или некорректен',
          },
          '404': {
            description: 'Словарь не найден',
          },
        },
      },
    },
    '/api/v1/dictionaries': {
      get: {
        summary: 'Список всех словарей пользователя',
        tags: ['Dictionaries'],
        security: [{ BearerAuth: [] }],
        responses: {
          '200': {
            description: 'Список словарей',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    dictionaries: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/DictionaryItemDto' },
                    },
                    activeDictionaryId: { type: 'number', nullable: true },
                  },
                },
              },
            },
          },
        },
      },
      post: {
        summary: 'Создать новый словарь',
        tags: ['Dictionaries'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateDictionaryRequest' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Словарь создан',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/DictionaryItemDto' },
              },
            },
          },
        },
      },
    },
    '/api/v1/dictionaries/{id}': {
      get: {
        summary: 'Получить словарь по ID',
        tags: ['Dictionaries'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Данные словаря',
          },
        },
      },
      patch: {
        summary: 'Обновить словарь',
        tags: ['Dictionaries'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UpdateDictionaryRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Словарь обновлен',
          },
        },
      },
      delete: {
        summary: 'Удалить словарь',
        tags: ['Dictionaries'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Словарь удален',
          },
        },
      },
    },
    '/api/v1/dictionaries/{id}/select': {
      post: {
        summary: 'Сделать словарь активным',
        tags: ['Dictionaries'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Словарь выбран активным',
          },
        },
      },
    },
    '/api/v1/quiz/start': {
      post: {
        summary: 'Начать или возобновить квиз для словаря',
        description: 'Инициализирует состояние карточки квиза и отправляет событие `quiz_card` через Mercure.',
        tags: ['Quiz'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/QuizStartRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Квиз начат',
          },
        },
      },
    },
    '/api/v1/quiz/variants': {
      post: {
        summary: 'Запросить варианты ответов для текущей карточки',
        tags: ['Quiz'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/QuizVariantsRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Варианты сгенерированы и разосланы через событие `quiz_variants`',
          },
        },
      },
    },
    '/api/v1/quiz/translate_definition': {
      post: {
        summary: 'Запросить подсказку перевода определения',
        tags: ['Quiz'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/QuizTranslateDefinitionRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Подсказка отправлена через событие `quiz_definition_translation`',
          },
        },
      },
    },
    '/api/v1/quiz/answer': {
      post: {
        summary: 'Отправить ответ на текущую карточку квиза',
        description: 'Проверяет ответ (SUCCESS / CLOSE_MATCH / INCORRECT) и отправляет событие `quiz_answer_evaluation`',
        tags: ['Quiz'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/QuizAnswerRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Ответ оценен',
          },
        },
      },
    },
    '/api/v1/quiz/next_card': {
      post: {
        summary: 'Перейти к следующей карточке квиза',
        tags: ['Quiz'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/QuizNextCardRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Следующая карточка отправлена через событие `quiz_card`',
          },
        },
      },
    },
    '/api/v1/quiz/next_definition': {
      post: {
        summary: 'Перейти к следующему определению для текущего слова',
        tags: ['Quiz'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/QuizNextDefinitionRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Определение обновлено',
          },
        },
      },
    },
    '/api/v1/dashboard/stats': {
      get: {
        summary: 'Получить аналитику и статистику повторений словаря',
        tags: ['Dashboard'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'dictionaryId',
            in: 'query',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Статистика словаря',
          },
        },
      },
    },
    '/api/v1/presets': {
      get: {
        summary: 'Список публичных пресетов слов',
        tags: ['Presets'],
        responses: {
          '200': {
            description: 'Список пресетов',
          },
        },
      },
      post: {
        summary: 'Создать новый пресет (только для админов)',
        tags: ['Presets'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreatePresetRequest' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Пресет создан',
          },
        },
      },
    },
    '/api/v1/presets/{id}': {
      get: {
        summary: 'Получить пресет по ID',
        tags: ['Presets'],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Пресет найден',
          },
        },
      },
      patch: {
        summary: 'Обновить пресет (только для админов)',
        tags: ['Presets'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UpdatePresetRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Пресет обновлен',
          },
        },
      },
      delete: {
        summary: 'Удалить пресет (только для админов)',
        tags: ['Presets'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Пресет удален',
          },
        },
      },
    },
    '/api/v1/presets/{id}/apply': {
      post: {
        summary: 'Применить пресет к словарю по ID пресета',
        tags: ['Presets'],
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  dictionaryId: { type: 'number' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Пресет применен',
          },
        },
      },
    },
    '/api/v1/preset/apply_preset': {
      post: {
        summary: 'Применить пресет к словарю (альтернативный эндпоинт)',
        tags: ['Presets'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ApplyPresetRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Пресет применен',
          },
        },
      },
    },
    '/api/v1/settings/guest-policy': {
      get: {
        summary: 'Получить настройки гостевого доступа к AI генерации',
        tags: ['Settings'],
        responses: {
          '200': {
            description: 'Политика гостевого доступа',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    allowed: { type: 'boolean' },
                    dailyLimit: { type: 'number' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/v1/echo': {
      post: {
        summary: 'Отправить эхо-запрос (тестирование WebSocket / Mercure)',
        tags: ['System'],
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/EchoRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Эхо ответ',
          },
        },
      },
    },
  },
};
