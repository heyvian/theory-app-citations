# Margin

Margin is an ARCH 602 research workspace that runs in the browser. Add PDFs, review bibliographic details and session tags, and enter a question, idea, or thesis. The outline follows the assignment’s three levels of argument and checks coverage of eight assigned readings across three course sessions.

- **Reading library** indexes PDF text and can run English OCR on all scanned readings in a batch. It also accepts a Margin Drive reading list for PDFs that Google Drive makes accessible by shared link. Confirm the publication details for the edition you uploaded. If the PDF has cover pages or its displayed numbers differ from the printed pages, enter a pair of page numbers to set the offset.
- **Essay workspace** matches distinct parts of the prompt against both course readings and uploads, then suggests how each citation could support the essay brief. The outline is available while the optional BGE model compares passages by meaning. With synthesis enabled, the app can use the browser's built-in writing model, with Qwen 2.5 3B on WebGPU as a desktop fallback. On phones the built-in writing model must already be available. **Stop refining** keeps the outline and citations already shown.
- **Passage search** searches across indexed readings for a phrase or keywords and highlights the matching text. It works independently of outline generation.
- **Citation desk** shows the original page or passage crop with optional highlights, transcript, Chicago 17 full and shortened notes and bibliography, APA 7 and MLA 9. Check the displayed metadata and printed page numbers before submitting. Chicago is the assignment's required style.

The outline export produces a standalone HTML report with highlighted source screenshots, writing moves, Chicago notes, and a bibliography. Open it and choose **Print / Save PDF** for a printable copy. The export dialog also offers Markdown.

PDFs, drafts, evidence images, and model inputs stay in the browser. OCR dependencies are served with the app. Optional model weights are downloaded from their publishers. Each browser has its own library, and clearing browser data removes it.

## Development

Run `npm ci --ignore-scripts` and `npm run dev`. Run `npm run build` for the static site in `dist/`. The ignored install scripts are for Node-side components that the browser build does not use.

GitHub Pages serves the compiled app from `main/docs`. Run `npm run build:pages` and commit the refreshed `docs/` directory when publishing an update there.

The GitHub Pages app includes an encrypted course catalog and semantic index. An unlock link uses the format `#course-key=<key>`. Margin removes the fragment from the address bar and remembers a validated key in that browser. Keep the key and unencrypted indexes outside the Git repository. To update the course data, run `node scripts/seal-course-library.mjs <private index directory> <existing key file>` and rebuild Pages. Additional PDFs use the standard upload flow.
