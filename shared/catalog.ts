// Game catalog: the single list of games, shared by the server (validation,
// limits) and the app (lobby, search, game headers). Copy is user-facing zh-TW.

export const GAME_IDS = [
  'blackjack', 'crash', 'dice', 'mines', 'plinko',
  'flip', 'limbo', 'slide', 'pump', 'hilo', 'chicken', 'tower', 'rps', 'bars', 'wheel',
  'andarbahar', 'dragontiger', 'baccarat', 'reddog', 'sicbo', 'keno', 'diamonds', 'roulette', 'videopoker', 'slot',
] as const;

export type GameId = (typeof GAME_IDS)[number];

export type GameCategory = 'originals' | 'ladder' | 'cards' | 'table' | 'machines';

export const CATEGORIES: { id: GameCategory; name: string; blurb: string }[] = [
  { id: 'originals', name: '快玩', blurb: '一按就開，幾秒一局' },
  { id: 'ladder', name: '闖關', blurb: '越走越高，隨時收手' },
  { id: 'cards', name: '紙牌', blurb: '經典牌桌，看牌比大小' },
  { id: 'table', name: '轉盤', blurb: '押一格，看指針停在哪' },
  { id: 'machines', name: '機台', blurb: '拉霸、彩球、寶石與骰盅' },
];

export interface GameMeta {
  id: GameId;
  /** Display name. */
  name: string;
  /** One-line pitch shown under the name in lists. */
  pitch: string;
  category: GameCategory;
  /** Long-run return to player as a fraction (e.g. 0.99). Used for sorting/badges. */
  rtp: number;
  /** Exact RTP wording shown to players in the game's info sheet. */
  rtpLabel: string;
  /** Round needs more than one tap (hit/stand, cash out, …). */
  multiStep: boolean;
  /** Featured on the home screen. */
  featured?: boolean;
  /** Cover art, 512px and 256px (lists). */
  cover: string;
  coverSmall: string;
}

function g(
  id: GameId, name: string, pitch: string, category: GameCategory,
  rtp: number, rtpLabel: string, multiStep: boolean, featured = false,
): GameMeta {
  return { id, name, pitch, category, rtp, rtpLabel, multiStep, featured, cover: `/assets/games/${id}.webp`, coverSmall: `/assets/games/${id}-256.webp` };
}

export const GAMES: GameMeta[] = [
  g('blackjack', '21 點', '標準 21 點，牌局決定回購倍率', 'cards', 0.996, 'RTP 約 99.60% · 莊家優勢 約 0.40%（六副牌、可分牌，基本策略 1,600 萬局模擬）', true, true),
  g('crash', '火箭', '倍率一路往上，爆炸前記得領取', 'originals', 0.99, 'RTP 99.00% · 莊家優勢 1.00%', true, true),
  g('dice', '骰子', '自己選勝率，擲骰定輸贏', 'originals', 0.99, 'RTP 約 99.00% · 莊家優勢 約 1.00%（依勝率 98.60%–99.44%）', false, true),
  g('mines', '尋寶挖礦', '5×5 寶石礦，避開地雷隨時收手', 'ladder', 0.99, 'RTP 約 99.00% · 莊家優勢 約 1.00%（收手倍率上限 10.00x）', true, true),
  g('plinko', '彈珠掉落', '選風險和排數，看球落在哪格', 'originals', 0.99, 'RTP 98.80%–99.05% · 莊家優勢 0.95%–1.20%（依排數與風險）', false, true),
  g('flip', '拋硬幣', '正面或反面，猜中 1.98x', 'originals', 0.99, 'RTP 99.00% · 莊家優勢 1.00%', false),
  g('limbo', '林波', '選目標倍率，開出的數字達到目標就贏', 'originals', 0.99, 'RTP 99.00% · 莊家優勢 1.00%', false),
  g('slide', '滑軌', '滑軌停在目標之上就贏', 'originals', 0.99, 'RTP 99.00% · 莊家優勢 1.00%', false),
  g('pump', '氣球', '氣球撐到目標倍率就贏', 'originals', 0.99, 'RTP 99.00% · 莊家優勢 1.00%', false),
  g('hilo', '猜大小', '猜下一張比現在大或小，可以一路過關', 'ladder', 0.99, 'RTP 每步 99.00%–99.33%', true),
  g('chicken', '小雞過馬路', '過一條車道倍率漲一次', 'ladder', 0.988, 'RTP 每步 98.60%–99.00%（依難度）', true, true),
  g('tower', '高塔攀爬', '每層躲開一個陷阱，越爬越高', 'ladder', 0.99, 'RTP 98.96%–99.14% · 莊家優勢 0.86%–1.04%（依難度與收手層數）', true),
  g('rps', '猜拳連勝', '贏一局倍率 ×1.98，平手重出', 'ladder', 0.99, 'RTP 每局 99.00%', true),
  g('bars', '酒吧轉盤', '押一段，轉盤停在那段就中', 'table', 0.99, 'RTP 98.88%–99.12% · 莊家優勢 0.88%–1.12%（依押哪一段）', false),
  g('wheel', '幸運轉盤', '54 格轉盤，最高 50x', 'table', 0.9875, 'RTP 約 98.75% · 莊家優勢 約 1.25%', false),
  g('andarbahar', '安達巴哈', '押安達或巴哈，先出同點的一邊贏', 'cards', 0.994, 'RTP 約 99.40%（安達）· 約 98.94%（巴哈）', false),
  g('dragontiger', '龍虎鬥', '龍虎各一張牌比大小，押和 16.83x', 'cards', 0.9906, 'RTP 約 99.06% · 莊家優勢 約 0.94%', false),
  g('baccarat', '百家樂', '閒 2.00x · 莊 1.95x · 和 9.00x', 'cards', 0.9894, 'RTP 閒 98.76% · 莊 98.94% · 和 85.64%（8 副牌標準）', false, true),
  g('reddog', '紅狗', '第三張落在兩張牌之間就贏', 'cards', 0.9905, 'RTP 99.05% · 莊家優勢 0.95%', false),
  g('sicbo', '骰寶', '押大小、總和或圍骰', 'machines', 0.99, 'RTP 98.96%–99.17%（依押法）', false),
  g('keno', '基諾', '1–40 選號，開出越多中越多', 'machines', 0.9904, 'RTP 約 99.04% · 莊家優勢 約 0.96%', false),
  g('diamonds', '鑽石連線', '發 7 顆寶石，同種越多倍率越高', 'machines', 0.9893, 'RTP 約 98.93% · 莊家優勢 約 1.07%', false),
  g('roulette', '輪盤', '歐式單零，紅黑 2.00x · 單號 36.00x', 'table', 0.973, 'RTP 97.30% · 莊家優勢 2.70%（歐式單零標準）', false),
  g('videopoker', '視訊撲克', 'Jacks or Better，留牌換牌湊牌型', 'cards', 0.9954, 'RTP 99.54%（最佳策略 · 9/6 標準）', true),
  g('slot', '老虎機', '5 軸 3 行，10 條中獎線', 'machines', 0.9894, 'RTP 98.94% · 莊家優勢 1.06%', false),
];

export const GAME_BY_ID: Record<GameId, GameMeta> = Object.fromEntries(GAMES.map((x) => [x.id, x])) as Record<GameId, GameMeta>;

export function isGameId(x: unknown): x is GameId {
  return typeof x === 'string' && (GAME_IDS as readonly string[]).includes(x);
}
