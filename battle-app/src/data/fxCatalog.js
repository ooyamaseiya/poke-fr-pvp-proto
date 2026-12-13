// 技エフェクトパーツカタログ：AI推論プロンプト・管理UIが参照する
// パーツID・ラベル・レイヤー区分の定義
export const FX_LAYER_CATALOG = {
  // レイヤー1：発生・チャージ系（攻撃側 origin に描画）
  layer1: [
    {
      id: "aura_rise",
      label: "足元オーラ上昇",
      desc: "足元からドット光の輪と粒が上昇する（バフ・気合溜め）",
    },
    {
      id: "charge_orb",
      label: "光球チャージ",
      desc: "四隅から中心へドット粒が集まりコアが点滅する（ビーム・大技の溜め）",
    },
    {
      id: "ground_stomp",
      label: "踏み込み波紋",
      desc: "足元の地面に四角い衝撃枠が段階的に広がる（物理・地面技）",
    },
    {
      id: "dark_mist",
      label: "暗黒・毒のモヤ",
      desc: "ドット塊の煙・気泡が交互に点滅しながら湧き上がる（ゴースト・どく・あく）",
    },
  ],
  // レイヤー2：軌道・フィールド全体系（origin → targets、または陣地全体）
  layer2: [
    {
      id: "beam_ray",
      label: "直線ビーム",
      desc: "発射元から対象へ階段状の太いドット光線が貫く",
    },
    {
      id: "wind_storm",
      label: "吹雪・疾風",
      desc: "相手陣地全体を横切るドット風線と点滅フラッシュ幕",
    },
    {
      id: "ground_wave",
      label: "地走り衝撃波",
      desc: "地面を走る直角ジグザグのドット亀裂ライン",
    },
    {
      id: "meteor_rain",
      label: "流星・弾幕降り",
      desc: "上空から対象へ向かって段階的に落下するドット光弾",
    },
    {
      id: "wave_surge",
      label: "波濤・炎の壁",
      desc: "凹凸のドットブロック列が相手陣地へ押し寄せる",
    },
  ],
  // レイヤー3：着弾・ヒット系（防御側 targets 各座標に描画）
  layer3: [
    {
      id: "slash_cross",
      label: "交差斬撃",
      desc: "階段状に交差する鋭いドット斬撃と火花ドット",
    },
    {
      id: "burst_ring",
      label: "衝撃波リング",
      desc: "中心から放射状に広がるドット枠と8方向ドット火花",
    },
    {
      id: "sparkle_star",
      label: "十字星フラッシュ",
      desc: "十字型のドット星（＋と×の切り替え）がキラッと点滅する",
    },
    {
      id: "ice_crystals",
      label: "氷晶散乱",
      desc: "ドット絵の菱形・雪結晶ブロックが弾け飛ぶ",
    },
    {
      id: "bolt_strike",
      label: "稲妻ストライク",
      desc: "上空から落ちる直角カギ型のドット雷撃",
    },
    {
      id: "rock_drop",
      label: "岩石落とし",
      desc: "黒フチ付きのゴツゴツしたドット岩塊が落下して4破片に砕ける",
    },
    {
      id: "pillar_erupt",
      label: "エネルギー柱噴出",
      desc: "対象の下から上へ段階的に突き上げるドット柱（水柱・火柱・岩柱）",
    },
    {
      id: "claw_triple",
      label: "3本爪の引っかき",
      desc: "並行する3本の階段状ドット爪痕が左上→右下へ走る",
    },
  ],
};
