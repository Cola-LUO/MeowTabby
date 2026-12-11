/**
 * Migration script from v102 to v103
 * - Adds `fontStyle: "default"` to `pageTranslation.translationNodeStyle` and
 *   `pdfTranslation.translationNodeStyle` so existing users keep the default
 *   preset web font style.
 *
 * Idempotent: if `fontStyle` is already set on a section's
 * `translationNodeStyle`, that section is left untouched.
 *
 * IMPORTANT: Migration scripts are frozen snapshots - never import constants,
 * helpers, or shared types.
 */
function addFontStyle(section: any): any {
  if (
    !section ||
    typeof section !== "object" ||
    Array.isArray(section) ||
    !section.translationNodeStyle ||
    typeof section.translationNodeStyle !== "object" ||
    Array.isArray(section.translationNodeStyle)
  ) {
    return section
  }

  if (typeof section.translationNodeStyle.fontStyle === "string") {
    return section
  }

  return {
    ...section,
    translationNodeStyle: {
      ...section.translationNodeStyle,
      fontStyle: "default",
    },
  }
}

export function migrate(oldConfig: any): any {
  if (!oldConfig || typeof oldConfig !== "object" || Array.isArray(oldConfig)) {
    return oldConfig
  }

  const nextPageTranslation = addFontStyle(oldConfig.pageTranslation)
  const nextPdfTranslation = addFontStyle(oldConfig.pdfTranslation)

  if (
    nextPageTranslation === oldConfig.pageTranslation &&
    nextPdfTranslation === oldConfig.pdfTranslation
  ) {
    return oldConfig
  }

  return {
    ...oldConfig,
    ...(oldConfig.pageTranslation !== undefined && { pageTranslation: nextPageTranslation }),
    ...(oldConfig.pdfTranslation !== undefined && { pdfTranslation: nextPdfTranslation }),
  }
}
