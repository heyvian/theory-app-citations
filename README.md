# Margin

Margin is an ARCH 602 research guide that helps students define their own thesis, organize ideas, and connect them to course readings. Students write the essay. The research outline follows the assignment’s three levels of argument and tracks at least eight assigned readings across three course sessions.

- **Reading library** opens the preprocessed course catalog, including scanned pages that were OCR’d before publication. Additional scans show an OCR warning for pages awaiting text recognition. Confirm the publication details and session for the edition you uploaded. If the PDF has cover pages or its displayed numbers differ from the printed pages, enter a pair of page numbers to set the offset.
- **Essay workspace** matches the student's ideas with course readings and uploads. The **Thesis builder** gives students separate fields for a claim, reason, scope, and design implication. It brings their notes together for drafting and gives feedback as they write. Reading notes, design criteria, and a revision test help develop the outline. The optional on-device model explains source connections. **Stop refining** keeps the outline and citations already shown.
- **Passage search** searches across indexed readings for a phrase or keywords and highlights the matching text. It works independently of outline generation.
- **Citation desk** shows the source passage, Chicago 17 full and shortened notes and bibliography, APA 7 and MLA 9. Download individual references or the outline bibliography as RIS or BibTeX. Check the displayed metadata and printed page numbers before submitting. Chicago is the assignment's required style.

Name a source and a printed page, PDF page, or section in your reading notes to bring that location into the outline. Margin flags references it cannot resolve and describes the connection for passages it can match.

The outline can be exported as an editable Word worksheet with writing prompts and space to fill in, a Markdown file, or an illustrated HTML report. Each includes the current thesis-builder notes and any thesis draft. Open the report and choose **Print / Save PDF** for a printable copy with highlighted passages.

Basic combines keyword and named-source matching with a guide to 32 course topics linked to exact passages. Advanced also compares the prompt, follow-up answers, and uploaded passages with a compact semantic index built from the course readings. It loads less than 1 MB from the site. Both modes run on GitHub Pages with drafts and uploaded PDFs kept in the browser.

Advanced has an optional full on-device model of about 40–60 MB for a broader vocabulary. On compatible desktop browsers, optional source-connection notes can use a model of about 1.75 GB or a ready browser model.

## Development

Run `npm ci --ignore-scripts` and `npm run dev`. Run `npm run build` for the static site in `dist/`. The ignored install scripts are for Node-side components that the browser build does not use.

GitHub Pages serves the compiled app from `main/docs`. Run `npm run build:pages` and commit the refreshed `docs/` directory when publishing an update there.

The public GitHub Pages app serves the prebuilt course catalog and indexes from `public/course/`. Keep the catalog and semantic passage coordinates aligned with the source editions. After updating them, rebuild the topic guide and compact index with Python (NumPy and scikit-learn) and Node.

```sh
node scripts/embed-course-topics.mjs > /tmp/margin-topic-vectors.json
python scripts/prepare-research-index.py /tmp/margin-topic-vectors.json
npm run build:pages
```
