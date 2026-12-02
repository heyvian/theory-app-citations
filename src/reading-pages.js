export const needsOcr = page => !page.frontMatter && page.characterCount < 36 && !page.ocr;
