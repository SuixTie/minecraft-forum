import type { Upload } from './types';
export interface TopicDraft {
  title: string;
  category: string;
  edition: string;
  version: string;
  selected: number[];
  body: string;
  uploads: (Upload & { uploadedAt?: number })[];
}
export const emptyDraft = (category = ''): TopicDraft => ({
  title: '',
  category,
  edition: 'Java',
  version: '',
  selected: [],
  body: '',
  uploads: [],
});
export function readDraft(key: string, category: string): TopicDraft {
  const fallback = emptyDraft(category);
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (!value || typeof value !== 'object') return fallback;
    const strings = ['title', 'category', 'edition', 'version', 'body'] as const;
    for (const field of strings) {
      if (typeof value[field] !== 'string') return fallback;
    }
    if (!['Java', 'Bedrock'].includes(value.edition)) return fallback;
    if (!Array.isArray(value.selected) || !value.selected.every(Number.isInteger)) return fallback;
    if (!Array.isArray(value.uploads)) return fallback;
    return {
      title: value.title.slice(0, 255),
      category: value.category,
      edition: value.edition,
      version: value.version.slice(0, 20),
      selected: value.selected.slice(0, 5),
      body: value.body.slice(0, 20000),
      // Unclaimed uploads are cleaned after 24 hours; never restore stale IDs.
      uploads: value.uploads
        .filter(
          (up: Record<string, unknown>) =>
            up &&
            typeof up.upload_id === 'string' &&
            typeof up.file_name === 'string' &&
            typeof up.file_type === 'string' &&
            typeof up.url === 'string' &&
            typeof up.uploadedAt === 'number' &&
            Date.now() - up.uploadedAt < 23 * 3600000,
        )
        .slice(0, 5),
    };
  } catch {
    return fallback;
  }
}
