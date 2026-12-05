// ポケモン OCR 複合ファジー検索・文字列類似度モジュール
// server/db/pokemonDb.js から検索ロジックを分離（純粋関数群）

/**
 * 文字列正規化：null/undefinedは空文字、空白・記号・改行を除去し、
 * ひらがな（\u3041-\u3096）を全角カタカナへ変換する。
 */
export function normalizeKatakana(str) {
  if (str === null || str === undefined) return '';
  let s = String(str).replace(/[\s\p{P}\p{S}]/gu, '');
  s = s.replace(/[\u3041-\u3096]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) + 0x60),
  );
  return s;
}

/**
 * レーベンシュタイン距離（編集距離）。外部ライブラリに依存しないDP実装。
 */
export function levenshteinDistance(a, b) {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const m = a.length;
  const n = b.length;
  const prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    let prevDiag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = prev[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, prevDiag + cost);
      prevDiag = tmp;
    }
  }
  return prev[n];
}

const SMALL_KANA_MAP = {
  '\u30A1': '\u30A2',
  '\u30A3': '\u30A4',
  '\u30A5': '\u30A6',
  '\u30A7': '\u30A8',
  '\u30A9': '\u30AA',
  '\u30C3': '\u30C4',
  '\u30C5': '\u30C6',
  '\u30E3': '\u30E4',
  '\u30E5': '\u30E6',
  '\u30E7': '\u30E8',
  '\u30EE': '\u30EF',
  '\u30FA': '\u30B9',
  '\u30FD': '\u30C4',
  '\u30FE': '\u30C4',
  '\u30FF': '\u30EF',
};

/**
 * OCR 複合ファジー検索用正規化ヘルパー。
 * NFKC 正規化、空白・記号（・ー以外）除去、ひらがな→カタカナ、小書き文字→大文字。
 */
export function normalizeForMatch(str) {
  if (str === null || str === undefined) return '';
  let s = String(str).normalize('NFKC');
  s = s.replace(/[\s\p{P}\p{S}]/gu, (ch) =>
    ch === '・' || ch === 'ー' ? ch : '',
  );
  s = s.replace(/[\u3041-\u3096]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) + 0x60),
  );
  s = s.replace(/[\u30A1-\u30F6]/g, (ch) => SMALL_KANA_MAP[ch] ?? ch);
  return s;
}

/**
 * OCR テキスト群から数値候補（2〜3桁、20 <= num <= 500）を重複除去して抽出する。
 * lang === 'en' の要素があれば優先抽出する。
 */
export function extractNumberCandidates(texts) {
  if (!Array.isArray(texts)) return [];

  const collect = (items) => {
    const found = new Set();
    for (const item of items) {
      const raw =
        typeof item === 'string'
          ? item
          : item && typeof item.text === 'string'
            ? item.text
            : '';
      const matches = raw.match(/\d{2,3}/g) || [];
      for (const m of matches) {
        const num = Number(m);
        if (num >= 20 && num <= 500) found.add(num);
      }
    }
    return found;
  };

  const enItems = texts.filter(
    (item) => item !== null && typeof item === 'object' && item.lang === 'en',
  );
  if (enItems.length > 0) {
    const enNumbers = collect(enItems);
    if (enNumbers.size > 0) return [...enNumbers];
  }

  return [...collect(texts)];
}

/**
 * 2文字列の類似度（0.0〜1.0）。
 */
export function calcTextSimilarity(ocrText, targetText) {
  const a = normalizeForMatch(ocrText);
  const b = normalizeForMatch(targetText);
  if (a === '' || b === '' || a.length === 1) return 0;
  if (a === b) return 1.0;
  if (a.includes(b) || b.includes(a)) {
    const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
    return 0.75 + 0.25 * ratio;
  }
  const dist = levenshteinDistance(a, b);
  return Math.max(0, 1 - dist / Math.max(a.length, b.length));
}

/**
 * 名前 + HP による簡易推定（旧インターフェース互換）。
 */
export function matchPokemonByNameAndHp(pokemons, { rawName, hp }) {
  const normInput = normalizeKatakana(rawName);

  let best = null;
  for (const pokemon of pokemons) {
    const dbName = normalizeKatakana(pokemon.name);

    let nameScore = 0;
    if (normInput !== '') {
      if (dbName === normInput) {
        nameScore = 0.7;
      } else if (dbName.includes(normInput) || normInput.includes(dbName)) {
        nameScore = 0.5;
      } else {
        const similarity =
          1 -
          levenshteinDistance(normInput, dbName) /
            Math.max(normInput.length, dbName.length);
        nameScore = Math.max(0, similarity) * 0.6;
      }
    }

    let hpScore = 0;
    if (typeof hp === 'number' && !Number.isNaN(hp)) {
      if (pokemon.maxHp === hp) {
        hpScore = 0.3;
      } else if (Math.abs(pokemon.maxHp - hp) <= 10) {
        hpScore = 0.1;
      }
    }

    const confidence = Number(Math.min(1, nameScore + hpScore).toFixed(3));
    if (best === null || confidence > best.confidence) {
      best = { pokemon, confidence };
    }
  }

  if (best && best.confidence >= 0.45) return best;
  return null;
}

/**
 * OCR テキスト配列から「ポケモン名＋技名＋HP」の複合ファジー検索で最有力候補を返す。
 */
export function matchPokemonFromOcrTexts(pokemons, texts, options = {}) {
  if (!Array.isArray(texts) || texts.length === 0) return null;

  const debugLog =
    options.debugLog !== false && process.env.DEBUG_OCR_LOG !== 'false';
  const numberCandidates = extractNumberCandidates(texts);

  const textItems = [];
  for (const item of texts) {
    const raw =
      typeof item === 'string'
        ? item
        : item && typeof item.text === 'string'
          ? item.text
          : '';
    const norm = normalizeForMatch(raw);
    if (norm === '') continue;
    const score =
      item && typeof item.score === 'number' && !Number.isNaN(item.score)
        ? item.score
        : 1.0;
    const lang =
      item && typeof item === 'object' && typeof item.lang === 'string'
        ? item.lang
        : undefined;
    textItems.push({ text: norm, score, lang });
  }

  const jpTextItems = textItems.filter((t) => t.lang !== 'en');
  const threshold = options.threshold ?? 0.45;

  let best = null;
  const allScores = [];
  for (const p of pokemons) {
    let bestNameSim = 0;
    for (const t of jpTextItems) {
      const sim = calcTextSimilarity(t.text, p.name);
      if (sim > bestNameSim) bestNameSim = sim;
    }
    const nameScore = bestNameSim * 0.55;

    let moveScore = 0;
    if (p.moveName) {
      let bestMoveSim = 0;
      for (const t of jpTextItems) {
        const sim = calcTextSimilarity(t.text, p.moveName);
        if (sim > bestMoveSim) bestMoveSim = sim;
      }
      moveScore = bestMoveSim * 0.25;
    }

    let hpScore = 0;
    if (numberCandidates.includes(p.maxHp)) {
      hpScore = 0.2;
    } else if (numberCandidates.some((n) => Math.abs(n - p.maxHp) <= 10)) {
      hpScore = 0.08;
    }

    const confidence = Number(Math.min(1, nameScore + moveScore + hpScore).toFixed(3));
    const entry = { pokemon: p, confidence, nameScore, moveScore, hpScore };
    allScores.push(entry);
    if (best === null || confidence > best.confidence) {
      best = entry;
    }
  }

  if (debugLog) {
    const top3 = [...allScores]
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 3);
    const inputDesc = texts.map((item) => {
      const raw =
        typeof item === 'string'
          ? item
          : item && typeof item.text === 'string'
            ? item.text
            : '';
      const lang =
        item && typeof item === 'object' && item.lang ? item.lang : '';
      return `[${lang}] "${raw}"`;
    });

    const lines = [
      '-------- [DB Fuzzy Search] --------',
      `Input texts (${texts.length}): ${inputDesc.join(', ')}`,
      `Number candidates: [${numberCandidates.join(', ')}]`,
      `Top 3 matches (threshold=${threshold}):`,
    ];
    top3.forEach((e, i) => {
      lines.push(
        `  #${i + 1} ${e.pokemon.name} (id=${e.pokemon.id}): ` +
          `total=${e.confidence.toFixed(3)} ` +
          `(name=${e.nameScore.toFixed(3)}, move=${e.moveScore.toFixed(3)}, hp=${e.hpScore.toFixed(3)})`,
      );
    });
    const bestConf = best ? best.confidence : 0;
    lines.push(
      best && best.confidence >= threshold
        ? `Result: MATCHED -> ${best.pokemon.name} (confidence=${best.confidence.toFixed(3)})`
        : `Result: NOT MATCHED (best=${bestConf.toFixed(3)} < threshold=${threshold})`,
    );
    lines.push('-----------------------------------');
    console.log(lines.join('\n'));
  }

  if (!best || best.confidence < threshold) return null;

  return {
    pokemon: best.pokemon,
    confidence: best.confidence,
    matchedDetails: {
      nameScore: Number(best.nameScore.toFixed(3)),
      moveScore: Number(best.moveScore.toFixed(3)),
      hpScore: Number(best.hpScore.toFixed(3)),
      numberCandidates,
    },
  };
}
