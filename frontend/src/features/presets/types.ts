/** One definition of a preset word: translations by language code, lowercase tags, uppercase CEFR levels. */
export interface PresetDefinitionItem {
  text: string;
  translations: Record<string, string>;
  tags: string[];
  levels: string[];
}

export interface WordDefinitionPresetItem {
  word: string;
  definitions: PresetDefinitionItem[];
}

export interface PresetItem {
  id: number;
  title: string;
  description?: string | null;
  for_language: string;
  forLanguage?: string;
  type: string;
  body: WordDefinitionPresetItem[];
  createdAt: string;
  updatedAt: string;
}
