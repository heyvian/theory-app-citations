"""Build the curated topic map and course-trained semantic search index from the same PDF passages."""
import base64
import functools
import json
from pathlib import Path
import re
import sys
import unicodedata

import numpy as np
from sklearn.decomposition import PCA
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import Ridge
from sklearn.preprocessing import normalize

ROOT = Path(__file__).resolve().parents[1]
COURSE = ROOT / 'public' / 'course'
DIMENSIONS = 40
TOKEN = re.compile(r'[^\W_]{2,}', re.UNICODE)
SPLIT_WORD = re.compile(r'([^\W\d_])[-\u00ad]\s+(?=[a-z])')


def read(path):
    return json.loads(path.read_text())


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')


def normalize_words(text):
    folded = unicodedata.normalize('NFKD', text.lower())
    return ' '.join(TOKEN.findall(''.join(char for char in folded if not unicodedata.combining(char))))


@functools.lru_cache(maxsize=20000)
def terms(text):
    return frozenset(normalize_words(text).split())


def quote(page, start, end):
    return SPLIT_WORD.sub(r'\1', ' '.join(line['text'] for line in page['lines'][start:end+1]))


def quantize(matrix, scale):
    values = np.clip(np.rint(matrix / scale), -127, 127).astype('int8')
    return base64.b64encode(values.tobytes()).decode('ascii')


readings = read(COURSE / 'catalog.json')['readings']
source_number = {reading['id']: index for index, reading in enumerate(readings)}
topics = read(ROOT / 'scripts' / 'research-topics.json')
vectors = np.asarray(read(Path(sys.argv[1])), dtype='float32')
index = read(COURSE / 'semantic-index.json')['index']

passages, texts, embeddings = [], [], []
for source, page_no, start, end, packed, scale in index:
    reading = readings[source_number[source]]
    page = reading['pages'][page_no - 1]
    text = quote(page, start, end).strip()
    if len(text) < 70 or page.get('frontMatter'):
        continue
    passages.append([source_number[source], page_no, start, end])
    texts.append(text)
    embeddings.append(np.frombuffer(base64.b64decode(packed), dtype='int8') * scale)

embeddings = normalize(np.asarray(embeddings, dtype='float32'))
projector = PCA(n_components=DIMENSIONS, random_state=602, svd_solver='randomized')
passage_model = normalize(projector.fit_transform(embeddings))
topic_model = normalize(projector.transform(vectors))

lexicon = TfidfVectorizer(
    preprocessor=normalize_words, stop_words='english', ngram_range=(1, 2),
    min_df=2, max_features=7500, sublinear_tf=True, dtype=np.float32,
)
training = lexicon.fit_transform(texts)
term_model = Ridge(alpha=1.8, fit_intercept=False, solver='lsqr').fit(training, passage_model).coef_.T
term_scale = float(np.quantile(np.abs(term_model), .998) / 127)
word_order = lexicon.get_feature_names_out()

guide = []
topic_scores = embeddings @ vectors.T
midpoint, high = np.quantile(topic_scores, [.5, .995], axis=0)
topic_affinity = np.clip((topic_scores - midpoint) / np.maximum(high - midpoint, .08), 0, 1)
for topic, scores in zip(topics, topic_scores.T):
    label, role, description, cues = topic
    cue_terms = set(normalize_words(' '.join(cues)).split())
    ranked = sorted(enumerate(scores), key=lambda pair: float(pair[1]) + min(.075, .013 * len(cue_terms & terms(texts[pair[0]]))), reverse=True)
    selected = []
    per_source = {}
    for row, score in ranked:
        source, page, start, end = passages[row]
        if score < .49 or per_source.get(source, 0) >= 2 or any(
            prior[0] == source and prior[1] == page for prior in selected
        ):
            continue
        selected.append([source, page, start, end, round(float(score), 3)])
        per_source[source] = per_source.get(source, 0) + 1
        if len(selected) == 20:
            break
    guide.append([label, role, [normalize_words(cue) for cue in cues], selected])

source_ids = [reading['id'] for reading in readings]
write(COURSE / 'research-guide.json', {'version': 1, 'sources': source_ids, 'topics': guide})
write(COURSE / 'advanced-index.json', {
    'version': 1,
    'dimensions': DIMENSIONS,
    'sources': source_ids,
    'passages': passages,
    'passageVectors': quantize(passage_model, 1 / 127),
    'topicVectors': quantize(topic_model, 1 / 127),
    'topicAffinity': quantize(topic_affinity, 1 / 127),
    'lexicon': word_order.tolist(),
    'weights': [round(float(value), 4) for value in lexicon.idf_],
    'termVectors': quantize(term_model, term_scale),
    'topics': [row[2] for row in guide],
})
print(f'Prepared {len(guide)} course topics, {len(passages)} passages, and {len(word_order)} query terms.')
