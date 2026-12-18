// OCR結果（texts 配列）からスペック・ピック番号・階級などの初期候補を推定する純粋関数
// server/index.js から分離

import { calcTextSimilarity } from '../db/pokemonMatcher.js';

// 長いラベルを先に評価しないと `SP.ATK` 行が `atk` 側で消費されてしまう
const STAT_LABELS = [
  { key: 'spAtk', re: /\bsp\.?\s*atk\b/i },
  { key: 'spDef', re: /\bsp\.?\s*def\b/i },
  { key: 'maxHp', re: /\bhp\b/i },
  { key: 'atk', re: /(?<!sp\.?\s*)(?<!sp)\batk\b/i },
  { key: 'def', re: /(?<!sp\.?\s*)(?<!sp)\bdef\b/i },
];

const NOISE_RE =
  /©|pokemon|pokémon|nintendo|creatures|game ?freak|t-arts|marv|made ?in ?china|developed by/i;
const FIXED_LABEL_RE = /^(すばやさ|speed)$/i;
const EN_LABEL_RE = /^(hp|atk|def|sp\.?\s*atk|sp\.?\s*def)$/i;

const RANK_CANDIDATES = ['スーパートレジャー', 'トレジャー'];
const RANK_SIM_THRESHOLD = 0.40;
const NAME_SCORE_MIN = 0.70;
const DEDUPE_BOX_TOLERANCE = 20;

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

// かな・漢字・誤読記号 ł を含む文字列（`ス-Ił-トレジ` 等）を英語名候補から確実に弾く
function isPureEnglishText(text) {
  const s = String(text || '').trim();
  if (s.length < 2) return false;
  if (/[\u3040-\u30ff\u4e00-\u9fff\u0142]/.test(s)) return false;
  return /^[A-Za-z][A-Za-z0-9 .'\-]*$/.test(s);
}

// 低スコア誤読（`ス-Ił-トレジ` 等）を吸収するため類似度で判定し、同点でスーパートレジャーを優先
function matchRankTier(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  let best = null;
  for (const cand of RANK_CANDIDATES) {
    const sim = calcTextSimilarity(s, cand);
    if (sim >= RANK_SIM_THRESHOLD && (best === null || sim > best.sim)) {
      best = { cand, sim };
    }
  }
  return best ? best.cand : null;
}

// ocr_server が [jp] と [en] で同一文字列・同一スコアの行を重複返却するため、lang が異なる対のみを 1 件に統合する
function dedupeEntries(entries) {
  const result = [];
  for (const e of entries) {
    const key = e.text.trim().toLowerCase();
    const c = boxCenter(e);
    let idx = -1;
    for (let i = 0; i < result.length; i++) {
      const k = result[i];
      if (k.text.trim().toLowerCase() !== key || k.lang === e.lang) continue;
      const kc = boxCenter(k);
      if (!c && !kc) {
        idx = i;
        break;
      }
      if (
        c &&
        kc &&
        Math.abs(c.cx - kc.cx) <= DEDUPE_BOX_TOLERANCE &&
        Math.abs(c.cy - kc.cy) <= DEDUPE_BOX_TOLERANCE
      ) {
        idx = i;
        break;
      }
    }
    if (idx === -1) {
      result.push(e);
    } else {
      result[idx] = mergeDuplicate(result[idx], e);
    }
  }
  return result;
}

// スコア同点では純英語・数値は en 側、それ以外は jp 側を残す
function mergeDuplicate(a, b) {
  if (b.score > a.score) return b;
  if (a.score > b.score) return a;
  const numeric = (e) => /^\d+$/.test(e.text.trim());
  const enWorthy = (e) => e.lang === 'en' && (isPureEnglishText(e.text) || numeric(e));
  if (enWorthy(b) && !enWorthy(a)) return b;
  if (enWorthy(a) && !enWorthy(b)) return a;
  if (a.lang !== 'en' && b.lang === 'en') return a;
  if (b.lang !== 'en' && a.lang === 'en') return b;
  return a;
}

export function suggestFromTexts(texts) {
  const entries = (Array.isArray(texts) ? texts : []).map((t) => ({
    text: typeof t.text === 'string' ? t.text : '',
    score: typeof t.score === 'number' ? t.score : 0,
    box: Array.isArray(t.box) ? t.box : [],
    lang: typeof t.lang === 'string' ? t.lang : undefined,
  }));

  const deduped = dedupeEntries(entries);
  const used = new Set();

  let speedLabelY = null;
  for (const e of deduped) {
    const t = e.text.trim();
    if (!t) continue;
    if (NOISE_RE.test(t) || FIXED_LABEL_RE.test(t)) {
      used.add(e);
      if (FIXED_LABEL_RE.test(t) && speedLabelY === null) {
        speedLabelY = boxCenter(e)?.cy ?? null;
      }
    }
  }

  // ハイフンの誤読（ー, −, –, —）を `-` に正規化してからピック番号を取る
  let pickCode = '';
  for (const e of deduped) {
    const m = e.text.replace(/[ー−–—]/g, '-').match(/\b\d+-\d+-\d{2,3}\b/);
    if (m) {
      pickCode = m[0];
      used.add(e);
      break;
    }
  }

  const stats = {};
  const labelRows = {};
  for (const { key } of STAT_LABELS) {
    stats[key] = null;
    labelRows[key] = [];
  }
  for (const e of deduped) {
    if (used.has(e)) continue;
    for (const { key, re } of STAT_LABELS) {
      if (re.test(e.text)) {
        labelRows[key].push(e);
        used.add(e);
        break;
      }
    }
  }
  for (const { key } of STAT_LABELS) {
    for (const l of labelRows[key]) {
      const n = numberInText(l.text);
      if (n !== null) {
        stats[key] = n;
        break;
      }
    }
    if (stats[key] !== null) continue;
    // 数値はラベルより下に必ず印字される。負の距離を作ると上段の数値が
    // `dist < bestDist` で必ず拾われるため、ラベル下のみを探索する。
    let bestValue = null;
    let bestEntry = null;
    let bestDist = Infinity;
    for (const e of deduped) {
      if (used.has(e)) continue;
      const n = numberInText(e.text);
      if (n === null) continue;
      const nc = boxCenter(e);
      if (!nc) continue;
      for (const l of labelRows[key]) {
        const lc = boxCenter(l);
        if (!lc || nc.cy <= lc.cy) continue;
        const dist = Math.abs(nc.cx - lc.cx) + (nc.cy - lc.cy) * 0.5;
        if (dist < bestDist) {
          bestDist = dist;
          bestValue = n;
          bestEntry = e;
        }
      }
    }
    if (bestEntry) {
      stats[key] = bestValue;
      // 一度採用した数値は再利用しない（`76` が複数ステータスに拾われるのを防ぐ）
      used.add(bestEntry);
    }
  }

  // box 座標が全要素にない（モック・手動データ）場合のみ、ラベル出現順に未消費数値を割り当てる
  if (deduped.length > 0 && deduped.every((e) => !boxCenter(e))) {
    const numEntries = [];
    for (const e of deduped) {
      if (!used.has(e) && numberInText(e.text) !== null) numEntries.push(e);
    }
    let i = 0;
    for (const key of ['maxHp', 'atk', 'def', 'spAtk', 'spDef']) {
      if (stats[key] === null && i < numEntries.length) {
        stats[key] = numberInText(numEntries[i].text);
        used.add(numEntries[i]);
        i += 1;
      }
    }
  }

  let rankTier = '';
  for (const e of deduped) {
    if (used.has(e)) continue;
    const cand = matchRankTier(e.text);
    if (cand) {
      rankTier = cand;
      used.add(e);
      break;
    }
  }

  let specialTag = '';
  for (const e of deduped) {
    if (used.has(e)) continue;
    if (/でんせつ|まぼろし/.test(e.text)) {
      specialTag = /でんせつ/.test(e.text) ? 'でんせつ' : 'まぼろし';
      used.add(e);
      break;
    }
  }

  // `ポケモン` を含む行（漢字・記号混じりの分類）は全部で技名候補から除外し、
  // 末尾で終わる行を優先して category 採用する
  const categoryCandidates = deduped.filter(
    (e) => !used.has(e) && /ポケモン/.test(e.text),
  );
  const catEntry =
    categoryCandidates.find((e) => /ポケモン\s*$/.test(e.text.trim())) ||
    categoryCandidates[0] ||
    null;
  const category = catEntry ? catEntry.text.trim() : '';
  for (const e of categoryCandidates) {
    used.add(e);
  }

  // 名前・技名は画面上部の出現順（box 座標の cy 昇順、box なしなら元々の出現順）に割り当てる
  const anyBox = deduped.some((e) => boxCenter(e) !== null);
  const byPosition = (arr) =>
    anyBox
      ? [...arr].sort(
          (a, b) => (boxCenter(a)?.cy ?? Infinity) - (boxCenter(b)?.cy ?? Infinity),
        )
      : arr;

  const enCandidates = byPosition(
    deduped.filter(
      (e) =>
        !used.has(e) &&
        (e.score === 0 || e.score >= NAME_SCORE_MIN) &&
        isPureEnglishText(e.text) &&
        !EN_LABEL_RE.test(e.text.trim()),
    ),
  );
  const jpCandidates = byPosition(
    deduped.filter(
      (e) =>
        !used.has(e) &&
        (e.score === 0 || e.score >= NAME_SCORE_MIN) &&
        !isPureEnglishText(e.text) &&
        /[\u3040-\u30ff\u4e00-\u9fff]/.test(e.text) &&
        e.text.trim().length >= 2,
    ),
  );

  const name = jpCandidates[0]?.text.trim() ?? '';
  const moveName = jpCandidates[1]?.text.trim() ?? '';
  const specialMoveName = jpCandidates[2]?.text.trim() ?? '';
  const nameEn = enCandidates[0]?.text.trim() ?? '';
  const moveNameEn = enCandidates[1]?.text.trim() ?? '';
  const specialMoveNameEn = enCandidates[2]?.text.trim() ?? '';

  const gimmickType =
    specialMoveName === 'テラバースト' ||
    specialMoveNameEn.trim().toLowerCase() === 'tera blast'
      ? 'テラスタル'
      : '';

  return {
    pickCode,
    maxHp: stats.maxHp,
    atk: stats.atk,
    def: stats.def,
    spAtk: stats.spAtk,
    spDef: stats.spDef,
    name,
    nameEn,
    moveName,
    moveNameEn,
    specialMoveName,
    specialMoveNameEn,
    rankTier,
    specialTag,
    category,
    gimmickType,
  };
}
