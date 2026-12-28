// This exact value is emitted by supabase/fast_page_data.sql for inline media.
export const LAZY_MEDIA = '__PP_LAZY_MEDIA_V1__';

export function containsLazyMedia(value) {
  if (value === LAZY_MEDIA) return true;
  if (!value || typeof value !== 'object') return false;
  return Object.values(value).some(containsLazyMedia);
}

// Avoid putting an attachment into the wrong array entry if the record changed
// between loading the list and loading its details.
export function matchesExceptLazyMedia(current, detail) {
  if (current === LAZY_MEDIA) return typeof detail === 'string' && /^data:(image\/[^;,]+|application\/pdf);base64,/.test(detail);
  if (Array.isArray(current)) {
    return Array.isArray(detail) && current.length === detail.length && current.every((item, index) => matchesExceptLazyMedia(item, detail[index]));
  }
  if (current && typeof current === 'object') {
    if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return false;
    const keys = Object.keys(current);
    return keys.length === Object.keys(detail).length && keys.every((key) => Object.hasOwn(detail, key) && matchesExceptLazyMedia(current[key], detail[key]));
  }
  return current === detail;
}

// Keep the latest list data, filling only the deliberately omitted media.
export function restoreLazyMedia(current, detail) {
  if (current === LAZY_MEDIA) return typeof detail === 'string' && detail !== LAZY_MEDIA ? detail : current;
  if (Array.isArray(current)) return current.map((item, index) => restoreLazyMedia(item, detail?.[index]));
  if (current && typeof current === 'object') {
    return Object.fromEntries(Object.entries(current).map(([key, value]) => [key, restoreLazyMedia(value, detail?.[key])]));
  }
  return current;
}
