// =======================================================================
// フレンダピック DB 管理者コンソール（Vanilla JS・外部依存なし）
// API: GET/POST /api/admin/pokemons、DELETE /api/admin/pokemons/:id、
//      POST /api/admin/analyze-pick、POST /api/admin/lookup-meta、
//      GET /api/admin/pick-images/:pickCode、
//      POST /api/admin/pick-images/:pickCode/:side
// =======================================================================
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const TYPE_COLORS = {
    'ノーマル': '#a8a77a',
    'ほのお': '#ff8034',
    'みず': '#3d8cf9',
    'でんき': '#eed135',
    'くさ': '#63bc50',
    'こおり': '#90dcfb',
    'かくとう': '#c03038',
    'どく': '#a33e93',
    'じめん': '#e0b060',
    'ひこう': '#88c53e',
    'エスパー': '#f85888',
    'むし': '#96a832',
    'いわ': '#b8a038',
    'ゴースト': '#705898',
    'ドラゴン': '#f09658',
    'あく': '#707070',
    'はがね': '#78909c',
    'フェアリー': '#eeb0eb',
  };

  const TYPE_LIST = Object.keys(TYPE_COLORS);

  const FIELDS = [
    ['fieldId', 'id'],
    ['fieldPickCode', 'pickCode'],
    ['fieldName', 'name'],
    ['fieldNameEn', 'nameEn'],
    ['fieldGrade', 'grade'],
    ['fieldRankTier', 'rankTier'],
    ['fieldSpecialTag', 'specialTag'],
    ['fieldCategory', 'category'],
    ['fieldMaxHp', 'maxHp'],
    ['fieldAtk', 'atk'],
    ['fieldDef', 'def'],
    ['fieldSpAtk', 'spAtk'],
    ['fieldSpDef', 'spDef'],
    ['fieldSpd', 'spd'],
    ['fieldType1', 'type1'],
    ['fieldType2', 'type2'],
    ['fieldMoveName', 'moveName'],
    ['fieldMoveNameEn', 'moveNameEn'],
    ['fieldMoveType', 'moveType'],
    ['fieldMoveCategory', 'moveCategory'],
    ['fieldMovePower', 'movePower'],
    ['fieldGimmickType', 'gimmickType'],
    ['fieldSpecialMoveName', 'specialMoveName'],
    ['fieldSpecialMoveNameEn', 'specialMoveNameEn'],
    ['fieldSpriteFront', 'spriteFront'],
    ['fieldSpriteBack', 'spriteBack'],
  ];

  const INT_FIELDS = [
    ['fieldAtk', 'atk'],
    ['fieldDef', 'def'],
    ['fieldSpAtk', 'spAtk'],
    ['fieldSpDef', 'spDef'],
    ['fieldMovePower', 'movePower'],
    ['fieldGrade', 'grade'],
  ];

  const FIELD_DEFAULTS = {
    fieldSpd: '3',
    fieldGimmickType: 'なし',
  };

  // DOM 参照
  const notificationBar = $('notificationBar');
  const countBadge = $('countBadge');
  const reloadBtn = $('reloadBtn');
  const pickImageInput = $('pickImageInput');
  const imagePreview = $('imagePreview');
  const analyzeBtn = $('analyzeBtn');
  const ocrRawBox = $('ocrRawBox');
  const modeBadge = $('modeBadge');
  const formEl = $('pickForm');
  const submitBtn = $('submitBtn');
  const clearBtn = $('clearBtn');
  const lookupBtn = $('lookupBtn');
  const detectBtn = $('detectBtn');
  const frontPreview = $('frontPreview');
  const frontPlaceholder = $('frontPlaceholder');
  const frontFileInput = $('frontFileInput');
  const frontUploadBtn = $('frontUploadBtn');
  const backPreview = $('backPreview');
  const backPlaceholder = $('backPlaceholder');
  const backFileInput = $('backFileInput');
  const backUploadBtn = $('backUploadBtn');
  const searchInput = $('searchInput');
  const pokemonList = $('pokemonList');
  const moveSelect = $('fieldMoveSelect');

  // 状態
  let editingId = null;
  let selectedImage = null;
  let previewUrl = null;
  let pokemons = [];
  let notifyTimer = null;
  let renderBust = Date.now();

  function populateTypeSelects() {
    for (const id of ['fieldType1', 'fieldType2', 'fieldMoveType']) {
      const select = $(id);
      if (!select) continue;
      for (const typeName of TYPE_LIST) {
        const opt = document.createElement('option');
        opt.value = typeName;
        opt.textContent = typeName;
        select.appendChild(opt);
      }
    }
  }

  function setNotification(type, message) {
    notificationBar.textContent = message;
    notificationBar.className = 'notification show ' + type;
    if (notifyTimer) clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => {
      notificationBar.className = 'notification';
      notificationBar.textContent = '';
    }, 8000);
  }

  function setSelectValue(select, value) {
    value = value == null ? '' : String(value);
    let has = false;
    for (const o of select.options) {
      if (o.value === value) {
        has = true;
        break;
      }
    }
    if (!has && value !== '') {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = value;
      select.appendChild(opt);
    }
    select.value = value;
  }

  function bustCache(url) {
    const base = String(url).trim();
    if (base === '') return '';
    return base + (base.includes('?') ? '&' : '?') + 't=' + renderBust;
  }

  async function loadPokemons() {
    try {
      const res = await fetch('/api/admin/pokemons');
      const data = await res.json();
      pokemons = Array.isArray(data) ? data : [];
      countBadge.textContent = `登録件数: ${pokemons.length} 件`;
      renderBust = Date.now();
      renderCards();
    } catch (err) {
      setNotification('error', `一覧の取得に失敗しました（${err.message}）`);
    }
  }

  // 技登録コンソール（/api/admin/moves）の技一覧を取得し、
  // 「登録済み技から入力補助」プルダウンへ反映する。
  let moves = [];
  async function loadMoves() {
    try {
      const res = await fetch('/api/admin/moves');
      const data = await res.json();
      moves = Array.isArray(data) ? data : [];
      renderMoveSelect();
    } catch (err) {
      // 技マスタ取得失敗は静かに無視（手入力に影響させない）
      moves = [];
      renderMoveSelect();
    }
  }

  function renderMoveSelect() {
    const currentValue = moveSelect.value;
    const options = moveSelect.options;
    // 先頭オプション以外の選択肢をクリア
    while (options.length > 1) options[1].remove();
    for (const m of moves) {
      const opt = document.createElement('option');
      opt.value = m.id;
      const label = m.nameEn ? `${m.name}（${m.nameEn}）` : m.name;
      opt.textContent = label;
      moveSelect.appendChild(opt);
    }
    moveSelect.value = currentValue && moves.some((m) => m.id === currentValue) ? currentValue : '';
  }

  // 登録済み技を選択 → 技名・英語名・タイプ・分類・威力をフォームへ反映
  function applyMoveSelection() {
    const m = moves.find((x) => x.id === moveSelect.value);
    if (!m) return;
    $('fieldMoveName').value = m.name || '';
    $('fieldMoveNameEn').value = m.nameEn || '';
    setSelectValue($('fieldMoveType'), m.moveType || '');
    setSelectValue($('fieldMoveCategory'), m.moveCategory || '');
    $('fieldMovePower').value = m.movePower != null ? String(m.movePower) : '';
    setNotification('success', `「${m.name}」の技スペックをフォームへ反映しました。`);
  }

  function makeTypeBadge(type) {
    const b = document.createElement('span');
    b.className = 'type-badge';
    b.textContent = type;
    if (TYPE_COLORS[type]) b.style.background = TYPE_COLORS[type];
    return b;
  }

  function makeCard(p) {
    const card = document.createElement('div');
    card.className = 'pokemon-card';
    card.dataset.id = p.id;

    const thumbBox = document.createElement('div');
    thumbBox.className = 'thumb-box';
    const front = p.sprites && p.sprites.front;
    if (front) {
      const img = document.createElement('img');
      img.alt = `${p.name} 前姿`;
      img.src = bustCache(front);
      img.addEventListener('error', () => {
        thumbBox.textContent = '画像なし';
      });
      thumbBox.appendChild(img);
    } else {
      const ph = document.createElement('span');
      ph.className = 'thumb-placeholder';
      ph.textContent = '画像なし';
      thumbBox.appendChild(ph);
    }
    card.appendChild(thumbBox);

    const body = document.createElement('div');
    body.className = 'card-body';

    const titleRow = document.createElement('div');
    titleRow.className = 'card-title-row';
    if (p.pickCode) {
      const pb = document.createElement('span');
      pb.className = 'pick-badge';
      pb.textContent = p.pickCode;
      titleRow.appendChild(pb);
    }
    const nameEl = document.createElement('span');
    nameEl.className = 'card-name';
    nameEl.textContent = p.name;
    titleRow.appendChild(nameEl);
    if (p.nameEn) {
      const ne = document.createElement('span');
      ne.className = 'card-name-en';
      ne.textContent = p.nameEn;
      titleRow.appendChild(ne);
    }
    if (typeof p.grade === 'number' && p.grade >= 1) {
      const gs = document.createElement('span');
      gs.className = 'grade-stars';
      gs.textContent = '★'.repeat(p.grade);
      titleRow.appendChild(gs);
    }
    body.appendChild(titleRow);

    const badgeRow = document.createElement('div');
    badgeRow.className = 'card-badges';
    if (p.type1) badgeRow.appendChild(makeTypeBadge(p.type1));
    if (p.type2) badgeRow.appendChild(makeTypeBadge(p.type2));
    if (p.rankTier) {
      const r = document.createElement('span');
      r.className = 'rank-badge';
      r.textContent = p.rankTier;
      badgeRow.appendChild(r);
    }
    if (p.specialTag) {
      const t = document.createElement('span');
      t.className = 'tag-badge';
      t.textContent = p.specialTag;
      badgeRow.appendChild(t);
    }
    body.appendChild(badgeRow);

    const stats = document.createElement('div');
    stats.className = 'card-stats';
    stats.textContent =
      `HP ${p.maxHp} / ATK ${p.atk ?? '-'} / DEF ${p.def ?? '-'} / ` +
      `SA ${p.spAtk ?? '-'} / SD ${p.spDef ?? '-'} / SPD ${p.spd}`;
    body.appendChild(stats);

    const move = document.createElement('div');
    move.className = 'card-move';
    let moveText = p.moveName || '-';
    const extras = [
      p.moveType,
      p.moveCategory,
      p.movePower != null ? String(p.movePower) : '',
    ].filter((v) => v !== '' && v != null);
    if (extras.length > 0) moveText += `（${extras.join(' / ')}）`;
    move.textContent = moveText;
    body.appendChild(move);

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-mini btn-edit';
    editBtn.textContent = '編集';
    editBtn.addEventListener('click', () => startEdit(p));
    actions.appendChild(editBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-mini btn-delete';
    delBtn.textContent = '削除';
    delBtn.addEventListener('click', () => deletePokemon(p));
    actions.appendChild(delBtn);

    body.appendChild(actions);
    card.appendChild(body);
    return card;
  }

  function renderCards() {
    const q = (searchInput.value || '').trim().toLowerCase();
    const rows = pokemons.filter((p) => {
      if (!q) return true;
      const haystack = [
        p.name,
        p.nameEn,
        p.pickCode,
        p.id,
        p.type1,
        p.type2,
        p.moveName,
      ]
        .map((v) => (v == null ? '' : String(v).toLowerCase()))
        .join(' ');
      return haystack.includes(q);
    });

    pokemonList.textContent = '';

    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-list';
      empty.textContent = q
        ? '該当するポケモンが見つかりません'
        : '登録済みポケモンはまだありません';
      pokemonList.appendChild(empty);
      return;
    }

    for (const p of rows) {
      pokemonList.appendChild(makeCard(p));
    }
  }

  function handleImageChange() {
    const file = pickImageInput.files && pickImageInput.files[0];
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
    imagePreview.style.display = 'none';
    imagePreview.removeAttribute('src');
    if (file) {
      selectedImage = file;
      previewUrl = URL.createObjectURL(file);
      imagePreview.src = previewUrl;
      imagePreview.style.display = 'block';
    } else {
      selectedImage = null;
    }
  }

  function renderOcrRaw(rawTexts) {
    ocrRawBox.textContent = '';
    if (!Array.isArray(rawTexts) || rawTexts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ocr-empty';
      empty.textContent = '（テキストが読み取れませんでした）';
      ocrRawBox.appendChild(empty);
      return;
    }
    for (const t of rawTexts) {
      const line = document.createElement('div');
      line.className = 'ocr-line';
      const lang = document.createElement('span');
      lang.className = 'ocr-lang';
      lang.textContent = `[${t && t.lang === 'en' ? 'en' : 'jp'}]`;
      const text = document.createElement('span');
      text.className = 'ocr-text';
      text.textContent = (t && t.text) || '';
      const score = document.createElement('span');
      score.className = 'ocr-score';
      score.textContent = `（score: ${t && t.score != null ? t.score : ''}）`;
      line.appendChild(lang);
      line.appendChild(text);
      line.appendChild(score);
      ocrRawBox.appendChild(line);
    }
  }

  function updateSidePreview(side, url, bust) {
    const img = side === 'front' ? frontPreview : backPreview;
    const placeholder = side === 'front' ? frontPlaceholder : backPlaceholder;
    const value = url == null ? '' : String(url).trim();
    if (value !== '') {
      let src = value;
      if (bust) {
        src = src + (src.includes('?') ? '&' : '?') + 't=' + Date.now();
      }
      img.src = src;
      img.style.display = 'block';
      placeholder.style.display = 'none';
    } else {
      img.removeAttribute('src');
      img.style.display = 'none';
      placeholder.style.display = '';
    }
  }

  function applySuggested(s) {
    for (const [elId, key] of FIELDS) {
      const el = $(elId);
      const v = s[key];
      if (v == null) continue;
      if (el.tagName === 'SELECT') setSelectValue(el, v);
      else el.value = String(v);
    }
    syncFloatingDefault();
    if (s.spriteFront) updateSidePreview('front', s.spriteFront);
    if (s.spriteBack) updateSidePreview('back', s.spriteBack);
  }

  // 省力化：タイプにひこうが含まれる場合のみ浮遊チェックを ON する（明示 OFF は上書きしない）
  function syncFloatingDefault() {
    const t1 = $('fieldType1').value;
    const t2 = $('fieldType2').value;
    if (t1 === 'ひこう' || t2 === 'ひこう') $('fieldIsFloating').checked = true;
  }

  async function withButtonBusy(btn, busyText, fn) {
    btn.disabled = true;
    const oldLabel = btn.textContent;
    btn.textContent = busyText;
    try {
      await fn();
    } finally {
      btn.disabled = false;
      btn.textContent = oldLabel;
    }
  }

  async function handleAnalyze() {
    if (!selectedImage) {
      setNotification('error', '画像が選択されていません。正立画像を選んでください。');
      return;
    }
    ocrRawBox.textContent = '';
    await withButtonBusy(analyzeBtn, '解析中...', async () => {
      try {
        const form = new FormData();
        form.append('image', selectedImage);
        const res = await fetch('/api/admin/analyze-pick', {
          method: 'POST',
          body: form,
        });
        const data = await res.json();
        if (res.ok) {
          applySuggested(data.suggested || {});
          renderOcrRaw(data.rawTexts || []);
          const note = data.imageWarning ? `（${data.imageWarning}）` : '';
          setNotification(
            'success',
            `自動取得が完了しました${note}。値を目視で確認して「DBに登録」を押してください。`,
          );
        } else {
          setNotification(
            'error',
            data.error || 'OCRサーバーに接続できませんでした（手動入力は利用可能です）',
          );
        }
      } catch (err) {
        setNotification('error', `自動取得に失敗しました（${err.message}）`);
      }
    });
  }

  async function handleLookupMeta() {
    const nameEn = $('fieldNameEn').value.trim();
    const moveNameEn = $('fieldMoveNameEn').value.trim();
    if (nameEn === '' && moveNameEn === '') {
      setNotification('error', '先に英語名（または通常技英語名）を入力してください');
      return;
    }
    await withButtonBusy(lookupBtn, '補完中...', async () => {
      try {
        const res = await fetch('/api/admin/lookup-meta', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nameEn, moveNameEn }),
        });
        const data = await res.json();
        if (res.ok) {
          const pm = data.pokemonMeta;
          const mm = data.moveMeta;
          let applied = false;
          if (pm?.type1) { setSelectValue($('fieldType1'), pm.type1); applied = true; }
          if (pm?.type2) { setSelectValue($('fieldType2'), pm.type2); applied = true; }
          syncFloatingDefault();
          if (mm?.moveType) { setSelectValue($('fieldMoveType'), mm.moveType); applied = true; }
          if (mm?.moveCategory) { setSelectValue($('fieldMoveCategory'), mm.moveCategory); applied = true; }
          if (mm?.movePower != null) {
            $('fieldMovePower').value = String(mm.movePower);
            applied = true;
          }
          setNotification(
            applied ? 'success' : 'error',
            applied ? 'タイプ・技スペックを補完しました' : '該当データが見つかりませんでした',
          );
        } else {
          setNotification('error', data.error || `補完に失敗しました（HTTP ${res.status}）`);
        }
      } catch (err) {
        setNotification('error', `補完に失敗しました（${err.message}）`);
      }
    });
  }

  async function detectPickImages() {
    const code = $('fieldPickCode').value.trim();
    if (code === '') {
      setNotification('error', '先にピック番号を入力してください');
      return;
    }
    await withButtonBusy(detectBtn, '検出中...', async () => {
      try {
        const res = await fetch(`/api/admin/pick-images/${encodeURIComponent(code)}`);
        const data = await res.json();
        if (res.ok) {
          const found = Boolean(data.front || data.back);
          if (data.front) {
            $('fieldSpriteFront').value = data.front;
            updateSidePreview('front', data.front);
          }
          if (data.back) {
            $('fieldSpriteBack').value = data.back;
            updateSidePreview('back', data.back);
          }
          // 原因が UI に見えないと RustFS 未設定・通信失敗の切り分けが効かないため併記する
          const note = data.warning ? `（${data.warning}）` : '';
          setNotification(
            found ? 'success' : 'error',
            found
              ? `ピック番号 ${code} の画像を検出しました${note}`
              : `ピック番号 ${code} の画像が見つかりませんでした${note}`,
          );
        } else {
          setNotification('error', data.error || `検出に失敗しました（HTTP ${res.status}）`);
        }
      } catch (err) {
        setNotification('error', `検出に失敗しました（${err.message}）`);
      }
    });
  }

  async function uploadPickImage(side) {
    const sideLabel = side === 'front' ? '前姿' : '後ろ姿';
    const code = $('fieldPickCode').value.trim();
    if (code === '') {
      setNotification('error', '先にピック番号を入力してください');
      return;
    }
    const input = side === 'front' ? frontFileInput : backFileInput;
    const file = input.files && input.files[0];
    if (!file) {
      setNotification('error', `画像ファイルを選択してください（${sideLabel}）`);
      return;
    }
    const btn = side === 'front' ? frontUploadBtn : backUploadBtn;
    await withButtonBusy(btn, 'アップロード中...', async () => {
      try {
        const form = new FormData();
        form.append('image', file);
        const res = await fetch(
          `/api/admin/pick-images/${encodeURIComponent(code)}/${side}`,
          { method: 'POST', body: form },
        );
        const data = await res.json();
        if (res.ok) {
          const field = side === 'front' ? $('fieldSpriteFront') : $('fieldSpriteBack');
          field.value = data.url;
          updateSidePreview(side, data.url, true);
          input.value = '';
          // ストレージ・ギミック再生成の問題が通知に出ないと原因が追えない
          const warnings = [data.storageWarning, data.gimmickWarning]
            .filter(Boolean)
            .map((w) => `（${w}）`)
            .join('');
          setNotification(
            'success',
            `${sideLabel}画像をアップロードしました（${data.url}）${warnings}`,
          );
        } else {
          setNotification('error', data.error || `アップロードに失敗しました（HTTP ${res.status}）`);
        }
      } catch (err) {
        setNotification('error', `アップロードに失敗しました（${err.message}）`);
      }
    });
  }

  function handleFormSubmit(e) {
    e.preventDefault();

    const name = $('fieldName').value.trim();
    if (name === '') {
      setNotification('error', 'ポケモン名は必須です');
      return;
    }

    const maxHp = Number($('fieldMaxHp').value);
    if (!Number.isInteger(maxHp) || maxHp <= 0) {
      setNotification('error', 'HPは正の整数である必要があります');
      return;
    }

    const numeric = {};
    for (const [elId, key] of INT_FIELDS) {
      const raw = $(elId).value.trim();
      if (raw === '') {
        numeric[key] = null;
        continue;
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
        setNotification('error', `${key} は 0 以上の整数で入力してください`);
        return;
      }
      numeric[key] = n;
    }
    if (numeric.grade != null && (numeric.grade < 1 || numeric.grade > 5)) {
      setNotification('error', 'グレードは 1〜5 の整数である必要があります');
      return;
    }

    const str = (elId) => $(elId).value.trim();
    const payload = {
      name,
      maxHp,
      spd: Number($('fieldSpd').value) || 3,
      pickCode: str('fieldPickCode'),
      nameEn: str('fieldNameEn'),
      atk: numeric.atk,
      def: numeric.def,
      spAtk: numeric.spAtk,
      spDef: numeric.spDef,
      type1: str('fieldType1'),
      type2: str('fieldType2'),
      moveName: str('fieldMoveName'),
      moveNameEn: str('fieldMoveNameEn'),
      moveType: str('fieldMoveType'),
      moveCategory: str('fieldMoveCategory'),
      movePower: numeric.movePower,
      gimmickType: str('fieldGimmickType'),
      specialMoveName: str('fieldSpecialMoveName'),
      specialMoveNameEn: str('fieldSpecialMoveNameEn'),
      grade: numeric.grade,
      rankTier: str('fieldRankTier'),
      specialTag: str('fieldSpecialTag'),
      category: str('fieldCategory'),
      isFloating: $('fieldIsFloating').checked,
      spriteFront: str('fieldSpriteFront') || null,
      spriteBack: str('fieldSpriteBack') || null,
    };
    const id = $('fieldId').value.trim();
    if (id !== '') payload.id = id;

    submitBtn.disabled = true;
    fetch('/api/admin/pokemons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then((res) =>
        res.json().then((data) => ({ ok: res.ok, data, status: res.status })),
      )
      .then(({ ok, data, status }) => {
        if (ok) {
          // 登録は成功しつつ画像解決・ストレージに問題がある場合でも
          // 理由を通知に出さないと、スプライト欠落の原因が追えない
          const warnings = [data.pickImageWarning, data.gimmickWarning, data.storageWarning]
            .filter(Boolean)
            .map((w) => `（${w}）`)
            .join('');
          setNotification('success', `「${data.name}」をDBに登録しました${warnings}`);
          clearForm(true);
          loadPokemons();
        } else {
          setNotification('error', data.error || `登録に失敗しました（HTTP ${status}）`);
        }
      })
      .catch((err) => {
        setNotification('error', `登録に失敗しました（${err.message}）`);
      })
      .finally(() => {
        submitBtn.disabled = false;
      });
  }

  function clearForm(silent) {
    formEl.reset();
    for (const [elId] of FIELDS) {
      $(elId).value = FIELD_DEFAULTS[elId] ?? '';
    }
    updateSidePreview('front', '');
    updateSidePreview('back', '');

    pickImageInput.value = '';
    selectedImage = null;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }
    imagePreview.style.display = 'none';
    imagePreview.removeAttribute('src');

    ocrRawBox.textContent = '';
    setEditingMode(null);
    if (!silent) setNotification('success', 'フォームをクリアしました。');
  }

  function setEditingMode(id) {
    editingId = id;
    if (id == null) {
      modeBadge.textContent = '新規登録モード';
      modeBadge.className = 'mode-badge mode-new';
    } else {
      modeBadge.textContent = `編集中（ID: ${id}）`;
      modeBadge.className = 'mode-badge mode-edit';
    }
  }

  function startEdit(p) {
    setEditingMode(p.id);
    for (const [elId, key] of FIELDS) {
      const el = $(elId);
      const v = p[key];
      if (v == null || v === '') {
        el.value = '';
      } else if (el.tagName === 'SELECT') {
        setSelectValue(el, v);
      } else {
        el.value = String(v);
      }
    }
    $('fieldIsFloating').checked = !!p.isFloating;
    updateSidePreview('front', p.sprites && p.sprites.front);
    updateSidePreview('back', p.sprites && p.sprites.back);
    $('panelForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
    setNotification(
      'success',
      `「${p.name}」（${p.id}）を編集中にしました。値を変更して「DBに登録 / 更新」を押してください。`,
    );
  }

  async function deletePokemon(p) {
    const ok = window.confirm(`${p.name}（${p.id}）を削除しますか？`);
    if (!ok) return;
    try {
      const res = await fetch(
        `/api/admin/pokemons/${encodeURIComponent(p.id)}`,
        { method: 'DELETE' },
      );
      const data = await res.json();
      if (res.ok) {
        setNotification('success', `「${p.name}」を削除しました。`);
        if (editingId === p.id) clearForm(true);
        loadPokemons();
      } else {
        setNotification('error', data.error || `削除に失敗しました（HTTP ${res.status}）`);
      }
    } catch (err) {
      setNotification('error', `削除に失敗しました（${err.message}）`);
    }
  }

  function init() {
    populateTypeSelects();
    reloadBtn.addEventListener('click', loadPokemons);
    moveSelect.addEventListener('change', applyMoveSelection);
    pickImageInput.addEventListener('change', handleImageChange);
    analyzeBtn.addEventListener('click', handleAnalyze);
    lookupBtn.addEventListener('click', handleLookupMeta);
    detectBtn.addEventListener('click', detectPickImages);
    $('fieldPickCode').addEventListener('blur', () => {
      if ($('fieldPickCode').value.trim() !== '') detectPickImages();
    });
    frontUploadBtn.addEventListener('click', () => uploadPickImage('front'));
    backUploadBtn.addEventListener('click', () => uploadPickImage('back'));
    formEl.addEventListener('submit', handleFormSubmit);
    clearBtn.addEventListener('click', () => clearForm(false));
    searchInput.addEventListener('input', renderCards);
    $('fieldSpriteFront').addEventListener('input', () =>
      updateSidePreview('front', $('fieldSpriteFront').value),
    );
    $('fieldSpriteBack').addEventListener('input', () =>
      updateSidePreview('back', $('fieldSpriteBack').value),
    );

    frontPreview.addEventListener('error', () => {
      frontPreview.style.display = 'none';
      frontPlaceholder.style.display = '';
    });
    backPreview.addEventListener('error', () => {
      backPreview.style.display = 'none';
      backPlaceholder.style.display = '';
    });

    loadPokemons();
    loadMoves();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
