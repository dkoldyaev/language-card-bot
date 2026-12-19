/**
 * One definition of a preset word: translations by language code, lowercase tags, uppercase CEFR levels,
 * and the ids of the pictures found for it when the preset was made (absent when never searched).
 */
export interface PresetDefinitionItem {
  text: string;
  translations: Record<string, string>;
  tags: string[];
  levels: string[];
  images?: number[];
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
