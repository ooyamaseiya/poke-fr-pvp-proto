// 音声ガイドモジュール：固定・動的ガイダンスすべてを VOICEVOX（ずんだもん）生成 wav で再生する。
// ブラウザ標準 TTS は完全に廃止。wav 未生成・404・自動再生ブロック時は
// フォールバックせず console.warn で無音のまま安全に終了する（en にも wav ソースがないため
// 同様に無音で扱う）。
// 全処理は try/catch で囲む：非対応環境・例外・ミュート中は静かに無視する（絶対にアプリをクラッシュさせない）

const TTS_MUTED_KEY = "pokemon_battle_tts_muted";

let ttsMuted = false;
try {
  const saved = window.localStorage.getItem(TTS_MUTED_KEY);
  if (saved === "1" || saved === "true") ttsMuted = true;
} catch (e) {
}

export function getTtsMuted() {
  return ttsMuted;
}

export function setTtsMuted(muted) {
  ttsMuted = !!muted;
  try {
    window.localStorage.setItem(TTS_MUTED_KEY, ttsMuted ? "1" : "0");
  } catch (e) {
  }
  if (ttsMuted) {
    stopSpeaking();
  }
}

// 単一再生スロット：新シークエンスは旧 Audio を無効化し、旧 onended/onerror の
// 遅延コールバックで旧キューを復活させない（連打・画面遷移の競合防止）
let activeSession = null;

export function stopSpeaking() {
  const session = activeSession;
  activeSession = null;
  if (session) {
    for (const audio of session.audios) {
      try {
        audio.pause();
      } catch (e) {
      }
    }
  }
}

// 複数 WAV を順番に再生する。
// 1 トラックが 404・未生成のときはブラウザ TTS へフォールバックせず警告して
// そのシークエンス全体を安全に終了する
export function playVoiceSequence(paths, { interrupt = true } = {}) {
  if (ttsMuted) return;
  const trackList = (Array.isArray(paths) ? paths : [paths]).filter(
    (p) => typeof p === "string" && p !== "",
  );
  if (trackList.length === 0) return;
  if (interrupt) stopSpeaking();
  const session = { index: 0, audios: [] };
  activeSession = session;

  const playNext = () => {
    if (activeSession !== session) return; // stopSpeaking・新シークエンスで無効化済み
    const src = trackList[session.index];
    if (src === undefined) {
      activeSession = null;
      return;
    }
    session.index += 1;
    const audio = new Audio(src);
    session.audios.push(audio);
    audio.onended = () => {
      if (activeSession === session) playNext();
    };
    audio.onerror = () => {
      if (activeSession !== session) return;
      activeSession = null;
      console.warn("[battleTts] voice wav unavailable:", src);
    };
    audio.play().catch(() => {
      // 自発の pause()（連打・画面遷移）による AbortError は正常停止なのでログしない
      if (activeSession !== session) return;
      activeSession = null;
      console.warn("[battleTts] voice play blocked:", src);
    });
  };
  playNext();
}

const VOICE_BASE = "/voices/ja";

// 動的シークエンスの接続パーツ（固定パス：scripts/generate-voices.mjs が生成）
const PART_VOICES = {
  confirm_prompt: `${VOICE_BASE}/parts/confirm_prompt.wav`,
  particle_no: `${VOICE_BASE}/parts/particle_no.wav`,
  fainted_suffix: `${VOICE_BASE}/parts/fainted_suffix.wav`,
  and_conjunction: `${VOICE_BASE}/parts/and_conjunction.wav`,
};

let manifestPromise = null;
function loadVoiceManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch(`${VOICE_BASE}/manifest.json`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
  }
  return manifestPromise;
}

// 起動時プリロード：最初の動的音声で manifest fetch の往復を待たせない
export function preloadVoiceManifest() {
  loadVoiceManifest();
}

// ja の固定ガイダンスは voicevox 生成 wav のみで再生する。
// 再生失敗（404・自動再生ブロック等）はログ出力のみで Web Speech API 読上げは行わない
export function speakKey(voiceKey, options = {}) {
  playVoiceSequence([`${VOICE_BASE}/${voiceKey}.wav`], options);
}

// manifest.json（名→相対 wav パス）から動的シークエンスを組み立てて再生する。
// 参照 wav が未生成のときは警告してシークエンス全体をスキップする（TTS フォールバック禁止）
export async function speakDynamic(dynamicKey, params, options = {}) {
  if (ttsMuted) return;
  const manifest = await loadVoiceManifest();
  if (!manifest) {
    console.warn("[battleTts] voice manifest unavailable:", dynamicKey);
    return;
  }
  const toSrc = (rel) => (rel ? `${VOICE_BASE}/${rel}` : null);
  const pokemonWav = toSrc(manifest.pokemon?.[String(params?.name ?? "")]);
  const moveWav = toSrc(manifest.moves?.[String(params?.move ?? "")]);
  let tracks = null;
  if (dynamicKey === "confirm_pokemon") {
    tracks = pokemonWav ? [pokemonWav, PART_VOICES.confirm_prompt] : null;
  } else if (dynamicKey === "confirm_move") {
    tracks =
      pokemonWav && moveWav
        ? [
            pokemonWav,
            PART_VOICES.particle_no,
            moveWav,
            PART_VOICES.confirm_prompt,
          ]
        : null;
  } else if (dynamicKey === "attack_announce") {
    tracks =
      pokemonWav && moveWav
        ? [pokemonWav, PART_VOICES.particle_no, moveWav]
        : null;
  } else if (dynamicKey === "fainted") {
    const names = (
      Array.isArray(params?.names) ? params.names : [params?.names]
    )
      .map((n) => String(n ?? ""))
      .filter(Boolean);
    if (names.length > 0) {
      const nameTracks = [];
      for (const [i, name] of names.entries()) {
        const wav = toSrc(manifest.pokemon?.[name]);
        if (!wav) {
          nameTracks.length = 0;
          break;
        }
        if (i > 0) nameTracks.push(PART_VOICES.and_conjunction);
        nameTracks.push(wav);
      }
      tracks =
        nameTracks.length > 0
          ? [...nameTracks, PART_VOICES.fainted_suffix]
          : null;
    }
  }
  if (!tracks) {
    console.warn("[battleTts] voice wav missing, skipped:", dynamicKey);
    return;
  }
  playVoiceSequence(tracks, options);
}
