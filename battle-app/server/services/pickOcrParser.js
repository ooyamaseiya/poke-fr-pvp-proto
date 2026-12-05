// OCR結果（texts 配列）からスペック・ピック番号・階級などの初期候補を推定する純粋関数
// server/index.js から分離

const STAT_LABELS = [
  { key: 'maxHp', re: /\bhp\b/i },
  { key: 'atk', re: /(?<!sp\.?)(?<!sp)\batk\b/i },
  { key: 'spAtk', re: /\bsp\.?atk\b/i },
  { key: 'def', re: /(?<!sp\.?)(?<!sp)\bdef\b/i },
  { key: 'spDef', re: /\bsp\.?def\b/i },
];

const EN_NOISE_RE =
  /pokemon|nintendo|creatures|game ?freak|t-arts|marv|made ?in ?china/i;
const EN_LABEL_RE = /^(hp|atk|def|sp\.?atk|sp\.?def)$/i;

function boxCenter(entry) {
  if (!entry.box || entry.box.length === 0) return null;
  const cx =
    entry.box.reduce((s, p) => s + (p?.[0] ?? 0), 0) / entry.box.length;
  const cy =
    entry.box.reduce((s, p) => s + (p?.[1] ?? 0), 0) / entry.box.length;
  return { cx, cy };
}

function numberInText(text) {
  const m = text.match(/\b([1-9][0-9]{1,2})\b/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return n >= 10 && n <= 500 ? n : null;
}

export function suggestFromTexts(texts) {
  const entries = (Array.isArray(texts) ? texts : []).map((t) => ({
    text: typeof t.text === 'string' ? t.text : '',
    score: typeof t.score === 'number' ? t.score : 0,
    box: Array.isArray(t.box) ? t.box : [],
    lang: typeof t.lang === 'string' ? t.lang : undefined,
  }));

  let pickCode = '';
  for (const e of entries) {
    const m = e.text.match(/\b\d+-\d+-\d{2,3}\b/);
    if (m) {
      pickCode = m[0];
      break;
    }
  }

  const stats = {};
  for (const { key, re } of STAT_LABELS) {
    stats[key] = null;
    const labelEntries = entries.filter((e) => re.test(e.text));
    if (labelEntries.length === 0) continue;

    for (const e of labelEntries) {
      const n = numberInText(e.text);
      if (n !== null) {
        stats[key] = n;
        break;
      }
    }

    if (stats[key] === null) {
      let bestValue = null;
      let bestDist = Infinity;
      for (const e of entries) {
        if (labelEntries.includes(e)) continue;
        const n = numberInText(e.text);
        if (n === null) continue;
        const nc = boxCenter(e);
        if (!nc) continue;
        for (const l of labelEntries) {
          const lc = boxCenter(l);
          if (!lc) continue;
          const dx = Math.abs(nc.cx - lc.cx);
          const dy = nc.cy - lc.cy;
          const dist = dx + (dy >= 0 ? dy : dy * 4);
          if (dist < bestDist) {
            bestDist = dist;
            bestValue = n;
          }
        }
      }
      if (bestValue !== null) stats[key] = bestValue;
    }
  }

  if (stats.maxHp === null) {
    for (const e of entries) {
      if (pickCode !== '' && e.text.includes(pickCode)) continue;
      if (STAT_LABELS.some(({ re }) => re.test(e.text))) continue;
      const m = e.text.match(/\b([1-9][0-9]{1,2})\b/g);
      if (m) {
        for (const mm of m) {
          const n = parseInt(mm, 10);
          if (n >= 30 && n <= 400) {
            stats.maxHp = n;
            break;
          }
        }
        if (stats.maxHp !== null) break;
      }
    }
  }

  const jpEntries = entries.filter((e) => e.lang !== 'en');
  const rankEntry = jpEntries.find((e) => /スーパートレジャー|トレジャー/.test(e.text));
  const tagEntry = jpEntries.find((e) => /でんせつ|まぼろし/.test(e.text));
  const catEntry = jpEntries.find((e) => /[ぁ-んァ-ヶー]+ポケモン/.test(e.text));
  const rankTier = rankEntry ? rankEntry.text.trim() : '';
  const specialTag = tagEntry
    ? /でんせつ/.test(tagEntry.text)
      ? 'でんせつ'
      : 'まぼろし'
    : '';
  const category = catEntry ? catEntry.text.trim() : '';

  const excluded = new Set([rankEntry, tagEntry, catEntry].filter(Boolean));
  const isNoise = (e) =>
    excluded.has(e) ||
    (pickCode !== '' && e.text.includes(pickCode)) ||
    STAT_LABELS.some(({ re }) => re.test(e.text)) ||
    /\d/.test(e.text);

  const nameCandidates = jpEntries.filter(
    (e) => /[ァ-ヶー]{2,}/.test(e.text) && !isNoise(e),
  );
  let name = '';
  if (nameCandidates.length > 0) {
    const top = [...nameCandidates].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (boxCenter(a)?.cy ?? 0) - (boxCenter(b)?.cy ?? 0);
    });
    name = top[0].text.trim();
  }
  const nameEntry = nameCandidates.find((e) => e.text.trim() === name) || null;
  if (nameEntry) excluded.add(nameEntry);

  const moveCandidates = jpEntries
    .filter(
      (e) =>
        !excluded.has(e) &&
        e.text.trim() !== name &&
        e.text.trim().length >= 2 &&
        /[\u3040-\u30ff\u30a0-\u30ff\u4e00-\u9fff]/.test(e.text),
    )
    .sort((a, b) => (boxCenter(a)?.cy ?? 0) - (boxCenter(b)?.cy ?? 0));

  const enCandidates = entries
    .filter((e) => e.lang === 'en')
    .filter(
      (e) =>
        /[A-Za-z]/.test(e.text) &&
        !EN_NOISE_RE.test(e.text) &&
        !EN_LABEL_RE.test(e.text.trim()),
    )
    .sort((a, b) => {
      const ay = boxCenter(a)?.cy ?? Infinity;
      const by = boxCenter(b)?.cy ?? Infinity;
      if (ay !== by) return ay - by;
      return b.score - a.score;
    });

  return {
    pickCode,
    maxHp: stats.maxHp,
    atk: stats.atk,
    def: stats.def,
    spAtk: stats.spAtk,
    spDef: stats.spDef,
    name,
    moveName: moveCandidates[0]?.text.trim() ?? '',
    specialMoveName: moveCandidates[1]?.text.trim() ?? '',
    rankTier,
    specialTag,
    category,
    nameEn: enCandidates[0]?.text.trim() ?? '',
    moveNameEn: enCandidates[1]?.text.trim() ?? '',
    specialMoveNameEn: enCandidates[2]?.text.trim() ?? '',
  };
}
