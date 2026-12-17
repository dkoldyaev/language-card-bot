-- Word-definition preset bodies come in one format from now on, the one the generator writes:
--   [{ "word": "<lowercase>", "definitions": [
--     { "text": "...", "translations": { "<lang>": "..." }, "tags": ["<lowercase>"], "levels": ["<UPPERCASE>"] }
--   ] }]
-- Older bodies are converted:
--   * a definition given as a plain string becomes { "text": <string>, "translations": {}, "tags": [], "levels": [] };
--   * "tags" and "levels" are kept (the presets page filters by them): trimmed, tags lowercased,
--     levels uppercased, empty and duplicate ones dropped, [] when absent; other keys are dropped;
--   * a single "translation" (no language recorded) becomes a translation to English for a
--     Russian preset and to Russian otherwise, as the code that read it used to assume;
--   * translation language keys are lowercased, empty translations are dropped;
--   * words and texts are trimmed, words lowercased; empty words and definitions are dropped,
--     words that end up with no definitions too, and a word listed twice keeps one entry with
--     the definitions of both, in their original order; a body that is not a list becomes [].
WITH definitions AS (
  SELECT
    p."id" AS preset_id,
    lower(btrim(item ->> 'word')) AS word,
    item_ord,
    def_ord,
    CASE jsonb_typeof(def) WHEN 'string' THEN btrim(def #>> '{}') ELSE btrim(def ->> 'text') END AS text,
    CASE
      WHEN jsonb_typeof(def -> 'translations') = 'object' THEN (
        SELECT COALESCE(jsonb_object_agg(lower(t.lang), btrim(t.value #>> '{}')), '{}'::jsonb)
        FROM jsonb_each(def -> 'translations') AS t(lang, value)
        WHERE jsonb_typeof(t.value) = 'string' AND btrim(t.value #>> '{}') <> ''
      )
      WHEN jsonb_typeof(def -> 'translation') = 'string' AND btrim(def ->> 'translation') <> '' THEN
        jsonb_build_object(
          CASE WHEN lower(p."for_language") = 'ru' THEN 'en' ELSE 'ru' END,
          btrim(def ->> 'translation')
        )
      ELSE '{}'::jsonb
    END AS translations,
    (
      SELECT COALESCE(jsonb_agg(DISTINCT lower(btrim(t #>> '{}'))), '[]'::jsonb)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(def -> 'tags') = 'array' THEN def -> 'tags' ELSE '[]'::jsonb END) AS tags(t)
      WHERE jsonb_typeof(t) = 'string' AND btrim(t #>> '{}') <> ''
    ) AS tags,
    (
      SELECT COALESCE(jsonb_agg(DISTINCT upper(btrim(l #>> '{}'))), '[]'::jsonb)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(def -> 'levels') = 'array' THEN def -> 'levels' ELSE '[]'::jsonb END) AS levels(l)
      WHERE jsonb_typeof(l) = 'string' AND btrim(l #>> '{}') <> ''
    ) AS levels
  FROM "Preset" p
  CROSS JOIN LATERAL jsonb_array_elements(p."body") WITH ORDINALITY AS items(item, item_ord)
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(item -> 'definitions') = 'array' THEN item -> 'definitions' ELSE '[]'::jsonb END
  ) WITH ORDINALITY AS defs(def, def_ord)
  WHERE p."type" = 'word-definition'
    AND jsonb_typeof(p."body") = 'array'
    AND jsonb_typeof(item) = 'object'
    AND jsonb_typeof(item -> 'word') = 'string'
    AND btrim(item ->> 'word') <> ''
),
words AS (
  SELECT
    preset_id,
    word,
    min(item_ord) AS first_ord,
    jsonb_agg(
      jsonb_build_object('text', text, 'translations', translations, 'tags', tags, 'levels', levels)
      ORDER BY item_ord, def_ord
    ) AS definitions
  FROM definitions
  WHERE text IS NOT NULL AND text <> ''
  GROUP BY preset_id, word
),
bodies AS (
  SELECT preset_id, jsonb_agg(jsonb_build_object('word', word, 'definitions', definitions) ORDER BY first_ord) AS body
  FROM words
  GROUP BY preset_id
)
UPDATE "Preset" p
SET "body" = COALESCE(b.body, '[]'::jsonb)
FROM "Preset" src
LEFT JOIN bodies b ON b.preset_id = src."id"
WHERE p."id" = src."id"
  AND src."type" = 'word-definition';
