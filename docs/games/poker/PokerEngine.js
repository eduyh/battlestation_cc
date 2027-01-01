// Pure deterministic Texas Hold'em engine for BATTLE STATION : POKER (max 10 soldiers)
// Provably fair flat 52-card array shuffle:
//   1. Start from the canonical 52-card 1D array.
//   2. Shuffle ONCE at hand start using Fisher-Yates seeded by a CSPRNG salt.
//   3. Freeze the deck array and publish its SHA-256 commitment hash BEFORE dealing.
//   4. Every hole card, burn card, flop, turn, and river is read strictly sequentially (deck[0], deck[1], ...).
//   5. ZERO randomness occurs during the hand. Full deck + salt + deal log are revealed after hand end.

export const POKER_MAX_SEATS = 10;
export const POKER_SUITS = Object.freeze(['s', 'h', 'd', 'c']);
export const POKER_RANKS = Object.freeze([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
export const POKER_DEFAULT_STACK = 1000;
export const POKER_DEFAULT_SB = 10;
export const POKER_DEFAULT_BB = 20;

export const POKER_AI_SKILLS = Object.freeze(['weak', 'normal_passive', 'normal_aggro', 'strong']);
export const POKER_AI_SKILL_LABELS = Object.freeze({
  weak: '弱い',
  normal_passive: '普通（弱気）',
  normal_aggro: '普通（強気）',
  strong: '強い',
});

export function normalizePokerAiSkill(skill) {
  return POKER_AI_SKILLS.includes(skill) ? skill : 'normal_passive';
}

export const POKER_SUIT_SYMBOL = Object.freeze({ s: '♠', h: '♥', d: '♦', c: '♣' });
export const POKER_RANK_LABEL = Object.freeze({
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A',
});

export const POKER_HAND_NAMES = Object.freeze([
  'ハイカード',
  'ワンペア',
  'ツーペア',
  'スリーカード',
  'ストレート',
  'フラッシュ',
  'フルハウス',
  'フォーカード',
  'ストレートフラッシュ',
  'ロイヤルフラッシュ',
]);

export const POKER_ROSTER_BY_TEAM = Object.freeze({
  blue: Object.freeze([
    Object.freeze({ name: 'ミラー大尉', team: 'blue', classId: 'officer', style: 'aggro' }),
    Object.freeze({ name: 'デイビス曹長', team: 'blue', classId: 'officer', style: 'tight' }),
    Object.freeze({ name: 'ジャック伍長', team: 'blue', classId: 'rifleman', style: 'steady' }),
    Object.freeze({ name: 'バートン銃手', team: 'blue', classId: 'gunner', style: 'loose' }),
    Object.freeze({ name: 'コリンズ狙撃手', team: 'blue', classId: 'sniper', style: 'tight' }),
    Object.freeze({ name: 'パーカー狙撃手', team: 'blue', classId: 'sniper', style: 'tight' }),
    Object.freeze({ name: 'カーター銃手', team: 'blue', classId: 'gunner', style: 'aggro' }),
    Object.freeze({ name: 'レイノルズ伍長', team: 'blue', classId: 'rifleman', style: 'steady' }),
    Object.freeze({ name: 'トミー二等兵', team: 'blue', classId: 'rifleman', style: 'loose' }),
    Object.freeze({ name: 'マーティン上等兵', team: 'blue', classId: 'rifleman', style: 'aggro' }),
  ]),
  red: Object.freeze([
    Object.freeze({ name: 'シュミット大尉', team: 'red', classId: 'officer', style: 'aggro' }),
    Object.freeze({ name: 'ウェーバー曹長', team: 'red', classId: 'officer', style: 'tight' }),
    Object.freeze({ name: 'フリッツ伍長', team: 'red', classId: 'rifleman', style: 'steady' }),
    Object.freeze({ name: 'ハンス兵長', team: 'red', classId: 'gunner', style: 'loose' }),
    Object.freeze({ name: 'クラウス狙撃手', team: 'red', classId: 'sniper', style: 'tight' }),
    Object.freeze({ name: 'ディーター狙撃手', team: 'red', classId: 'sniper', style: 'tight' }),
    Object.freeze({ name: 'カール銃手', team: 'red', classId: 'gunner', style: 'aggro' }),
    Object.freeze({ name: 'ヘルムート伍長', team: 'red', classId: 'rifleman', style: 'steady' }),
    Object.freeze({ name: 'オットー二等兵', team: 'red', classId: 'rifleman', style: 'loose' }),
    Object.freeze({ name: 'ルーカス上等兵', team: 'red', classId: 'rifleman', style: 'aggro' }),
  ]),
});

export const POKER_SOLDIER_ROSTER = POKER_ROSTER_BY_TEAM.blue;

export function getPokerRosterForTeam(team) {
  return POKER_ROSTER_BY_TEAM[team === 'red' ? 'red' : 'blue'];
}

const SPEECH_LINES = Object.freeze({
  fold: Object.freeze(['降りる、命が惜しい', '今回はパスだ', 'ここは引くぜ']),
  check: Object.freeze(['チェックだ', '様子を見よう', '回すぜ']),
  call: Object.freeze(['乗るぜ！', 'コールだ', 'ついていくぞ']),
  bet: Object.freeze(['張り込むぜ', 'これだけ置く', 'さあどう出る？']),
  raise: Object.freeze(['上乗せだ！', 'レイズするぞ！', '甘く見るなよ']),
  allin: Object.freeze(['全額勝負だ！', 'オールイン！覚悟しろ', '残弾ぜんぶぶち込む！']),
});

const RANK_CHAR_TO_VAL = Object.freeze({
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
  'T': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14,
});
const VAL_TO_RANK_CHAR = Object.freeze({
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9',
  10: 'T', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
});

export function parseCard(code) {
  if (typeof code !== 'string' || code.length !== 2) return null;
  const rank = RANK_CHAR_TO_VAL[code[0]];
  const suit = code[1];
  if (!rank || !POKER_SUITS.includes(suit)) return null;
  return { code, rank, suit };
}

export function formatCardLabel(code) {
  const c = parseCard(code);
  if (!c) return '??';
  return `${POKER_SUIT_SYMBOL[c.suit]}${POKER_RANK_LABEL[c.rank]}`;
}

export function createOrderedDeck() {
  const deck = [];
  for (const s of POKER_SUITS) {
    for (let r = 14; r >= 2; r--) {
      deck.push(`${VAL_TO_RANK_CHAR[r]}${s}`);
    }
  }
  return deck;
}

// Pure-JS synchronous SHA-256 (works in Node.js AND non-HTTPS LAN smartphone browsers!)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Bytes(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const c2 = str.charCodeAt(++i);
      const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return new Uint8Array(out);
}

export function sha256Hex(str) {
  const bytes = utf8Bytes(String(str));
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hi, false);
  view.setUint32(paddedLen - 4, lo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0; let b = h1; let c = h2; let d = h3;
    let e = h4; let f = h5; let g = h6; let h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

function generateCryptoHex(byteCount = 16) {
  const bytes = new Uint8Array(byteCount);
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteCount; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function computeDeckCommitment(handId, deck, saltHex) {
  return sha256Hex(`${handId}:${deck.join(',')}:${saltHex}`);
}

/**
 * Shuffles the canonical 52-card flat array once using Fisher-Yates seeded by SHA-256(seedHex).
 */
export function shuffleDeckArray(seedHex = null, handId = 1) {
  const salt = (typeof seedHex === 'string' && seedHex.length > 0) ? seedHex : generateCryptoHex(16);
  const deck = createOrderedDeck();

  // Derive deterministic uint32 stream strictly via chained SHA-256 blocks
  let blockIdx = 0;
  let blockBytes = [];
  const nextUint32 = () => {
    if (blockBytes.length < 4) {
      const hex = sha256Hex(`shuffle:${salt}:${blockIdx++}`);
      for (let i = 0; i < 64; i += 2) {
        blockBytes.push(Number.parseInt(hex.slice(i, i + 2), 16));
      }
    }
    const b0 = blockBytes.shift();
    const b1 = blockBytes.shift();
    const b2 = blockBytes.shift();
    const b3 = blockBytes.shift();
    return (((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0);
  };

  for (let i = deck.length - 1; i > 0; i--) {
    const j = nextUint32() % (i + 1);
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }

  const frozen = Object.freeze(deck);
  const deckHash = computeDeckCommitment(handId, frozen, salt);
  return { deck: frozen, seedHex: salt, deckHash };
}

export function verifyDeckCommitment(audit) {
  if (!audit || !Array.isArray(audit.deck) || audit.deck.length !== 52) {
    return { valid: false, reason: 'デッキ配列が52枚ではありません' };
  }
  const seen = new Set();
  for (const code of audit.deck) {
    if (!parseCard(code)) return { valid: false, reason: `不正なカードコード: ${code}` };
    if (seen.has(code)) return { valid: false, reason: `カード重複を検出: ${code}` };
    seen.add(code);
  }
  const recomputed = computeDeckCommitment(audit.handId, audit.deck, audit.deckSalt);
  if (recomputed !== audit.deckHash) {
    return { valid: false, reason: 'SHA-256コミットメントが一致しません', recomputed };
  }
  return { valid: true, recomputed, expected: audit.deckHash };
}

// ---------- Exact 5/6/7-card Texas Hold'em Hand Evaluator ----------

function encodeScore(cat, tieRanks) {
  let s = cat;
  for (let i = 0; i < 5; i++) {
    s = s * 16 + (tieRanks[i] || 0);
  }
  return s;
}

function evalFive(cards5) {
  const ranks = cards5.map((c) => c.rank).sort((a, b) => b - a);
  const suits = cards5.map((c) => c.suit);
  const isFlush = suits[0] === suits[1] && suits[1] === suits[2] && suits[2] === suits[3] && suits[3] === suits[4];

  // Check straight (including A-2-3-4-5 wheel)
  const uniq = [];
  for (const r of ranks) {
    if (uniq[uniq.length - 1] !== r) uniq.push(r);
  }
  let isStraight = false;
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) {
      isStraight = true;
      straightHigh = uniq[0];
    } else if (uniq[0] === 14 && uniq[1] === 5 && uniq[2] === 4 && uniq[3] === 3 && uniq[4] === 2) {
      isStraight = true;
      straightHigh = 5;
    }
  }

  if (isStraight && isFlush) {
    const cat = straightHigh === 14 ? 9 : 8;
    return { category: cat, score: encodeScore(cat, [straightHigh]), name: POKER_HAND_NAMES[cat], ranks: [straightHigh] };
  }

  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) || 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  if (groups[0][1] === 4) {
    const tie = [groups[0][0], groups[1][0]];
    return { category: 7, score: encodeScore(7, tie), name: POKER_HAND_NAMES[7], ranks: tie };
  }
  if (groups[0][1] === 3 && groups[1][1] === 2) {
    const tie = [groups[0][0], groups[1][0]];
    return { category: 6, score: encodeScore(6, tie), name: POKER_HAND_NAMES[6], ranks: tie };
  }
  if (isFlush) {
    return { category: 5, score: encodeScore(5, ranks), name: POKER_HAND_NAMES[5], ranks };
  }
  if (isStraight) {
    return { category: 4, score: encodeScore(4, [straightHigh]), name: POKER_HAND_NAMES[4], ranks: [straightHigh] };
  }
  if (groups[0][1] === 3) {
    const tie = [groups[0][0], groups[1][0], groups[2][0]];
    return { category: 3, score: encodeScore(3, tie), name: POKER_HAND_NAMES[3], ranks: tie };
  }
  if (groups[0][1] === 2 && groups[1][1] === 2) {
    const tie = [groups[0][0], groups[1][0], groups[2][0]];
    return { category: 2, score: encodeScore(2, tie), name: POKER_HAND_NAMES[2], ranks: tie };
  }
  if (groups[0][1] === 2) {
    const tie = [groups[0][0], groups[1][0], groups[2][0], groups[3][0]];
    return { category: 1, score: encodeScore(1, tie), name: POKER_HAND_NAMES[1], ranks: tie };
  }
  return { category: 0, score: encodeScore(0, ranks), name: POKER_HAND_NAMES[0], ranks };
}

export function evaluateBestHand(cardCodes) {
  const parsed = (cardCodes || []).map((c) => (typeof c === 'string' ? parseCard(c) : c)).filter(Boolean);
  if (parsed.length < 5) {
    return evaluatePartialHand(parsed);
  }
  let best = null;
  const n = parsed.length;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const combo = [parsed[a], parsed[b], parsed[c], parsed[d], parsed[e]];
            const ev = evalFive(combo);
            if (!best || ev.score > best.score) {
              best = { ...ev, cards: combo.map((x) => x.code) };
            }
          }
        }
      }
    }
  }
  return best;
}

export function evaluatePartialHand(cardCodes) {
  const parsed = (cardCodes || []).map((c) => (typeof c === 'string' ? parseCard(c) : c)).filter(Boolean);
  if (parsed.length >= 5) return evaluateBestHand(parsed);
  if (parsed.length === 0) return { category: -1, score: 0, name: '—', ranks: [], cards: [] };
  const ranks = parsed.map((c) => c.rank).sort((a, b) => b - a);
  if (parsed.length === 2) {
    if (ranks[0] === ranks[1]) {
      return {
        category: 1,
        score: encodeScore(1, ranks),
        name: `ポケット${POKER_RANK_LABEL[ranks[0]]}`,
        ranks,
        cards: parsed.map((c) => c.code),
      };
    }
    const suited = parsed[0].suit === parsed[1].suit ? ' (同柄)' : '';
    return {
      category: 0,
      score: encodeScore(0, ranks),
      name: `${POKER_RANK_LABEL[ranks[0]]}-${POKER_RANK_LABEL[ranks[1]]}${suited}`,
      ranks,
      cards: parsed.map((c) => c.code),
    };
  }
  return { category: 0, score: encodeScore(0, ranks), name: 'ハイカード', ranks, cards: parsed.map((c) => c.code) };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function pickLine(kind, seedNum) {
  const arr = SPEECH_LINES[kind];
  if (!arr || !arr.length) return '';
  return arr[Math.abs(seedNum) % arr.length];
}

export class PokerTable {
  constructor(opts = {}) {
    this.startingChips = Math.max(100, Math.round(opts.startingChips ?? POKER_DEFAULT_STACK));
    this.smallBlind = Math.max(1, Math.round(opts.smallBlind ?? POKER_DEFAULT_SB));
    this.bigBlind = Math.max(this.smallBlind * 2, Math.round(opts.bigBlind ?? POKER_DEFAULT_BB));
    this.stepRunoutMode = Boolean(opts.stepRunout);
    this.defaultAiSkill = normalizePokerAiSkill(opts.aiSkill);
    this.tableTeam = (opts.tableTeam === 'blue' || opts.tableTeam === 'red')
      ? opts.tableTeam
      : (Math.random() < 0.5 ? 'blue' : 'red');

    this.handId = 0;
    this.phase = 'waiting'; // waiting | preflop | flop | turn | river | showdown
    this.dealerSeat = -1;
    this.sbSeat = -1;
    this.bbSeat = -1;
    this.actingSeat = -1;
    this.currentBet = 0;
    this.minRaise = this.bigBlind;
    this.pot = 0;
    this.communityCards = [];
    this.burnCards = [];
    this.deck = [];
    this.deckSalt = '';
    this.deckHash = '';
    this.deckCursor = 0;
    this.dealLog = [];
    this.showdownRevealed = false;
    this.winners = [];
    this.sidePots = [];
    this.lastAudit = null;
    this.history = [];
    this.actionSeq = 0;
    this.lastEvent = null;

    this.seats = Array.from({ length: POKER_MAX_SEATS }, (_, idx) => this._makeEmptySeat(idx));
  }

  _makeEmptySeat(seat) {
    const roster = getPokerRosterForTeam(this.tableTeam);
    return {
      seat,
      occupied: false,
      controller: 'empty',
      clientId: null,
      name: '',
      team: this.tableTeam,
      classId: roster[seat]?.classId || 'rifleman',
      style: roster[seat]?.style || 'steady',
      aiSkill: this.defaultAiSkill,
      ready: false,
      isMobile: false,
      lobbyClientId: null,
      chips: 0,
      holeCards: [],
      bet: 0,
      totalBet: 0,
      folded: false,
      allIn: false,
      acted: false,
      sittingOut: false,
      inHand: false,
      lastAction: '',
      speech: '',
      winningHand: null,
    };
  }

  _fundedSeats() {
    return this.seats.filter((s) => s.occupied && !s.sittingOut && s.chips > 0).map((s) => s.seat);
  }

  _nextSeatFrom(startSeat, predicate) {
    for (let step = 1; step <= POKER_MAX_SEATS; step++) {
      const idx = (startSeat + step + POKER_MAX_SEATS) % POKER_MAX_SEATS;
      if (predicate(this.seats[idx])) return idx;
    }
    return -1;
  }

  setTableTeam(team = null) {
    const nextTeam = (team === 'blue' || team === 'red')
      ? team
      : (Math.random() < 0.5 ? 'blue' : 'red');
    this.tableTeam = nextTeam;
    const roster = getPokerRosterForTeam(nextTeam);
    for (let i = 0; i < POKER_MAX_SEATS; i++) {
      const s = this.seats[i];
      const p = roster[i] || roster[0];
      s.team = nextTeam;
      if (s.controller === 'ai') {
        s.name = p.name;
        s.classId = p.classId;
        s.style = p.style;
      }
    }
    return nextTeam;
  }

  sit(seatIndex, {
    controller = 'human',
    clientId = null,
    lobbyClientId = null,
    name = '',
    team = null,
    classId = null,
    chips = null,
    style = null,
    aiSkill = null,
    ready = false,
    isMobile = false,
  } = {}) {
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= POKER_MAX_SEATS) return false;
    const s = this.seats[seatIndex];
    const roster = getPokerRosterForTeam(this.tableTeam);
    const preset = roster[seatIndex] || roster[0];
    s.occupied = true;
    s.controller = controller === 'ai' ? 'ai' : 'human';
    s.clientId = clientId || null;
    s.lobbyClientId = lobbyClientId ?? null;
    s.name = (String(name || '').trim() || preset.name).slice(0, 16);
    // Keep entire table unified to one WW2 faction (all US or all German)
    s.team = this.tableTeam;
    void team;
    s.classId = ['officer', 'rifleman', 'sniper', 'gunner'].includes(classId) ? classId : preset.classId;
    s.style = style || preset.style || 'steady';
    s.aiSkill = aiSkill ? normalizePokerAiSkill(aiSkill) : this.defaultAiSkill;
    s.ready = Boolean(ready);
    s.isMobile = Boolean(isMobile);
    s.chips = Number.isFinite(chips) && chips >= 0 ? Math.round(chips) : this.startingChips;
    s.sittingOut = false;
    if (this.phase === 'waiting' || this.phase === 'showdown') {
      s.holeCards = [];
      s.bet = 0;
      s.totalBet = 0;
      s.folded = false;
      s.allIn = false;
      s.acted = false;
      s.inHand = false;
      s.lastAction = '';
      s.speech = '';
      s.winningHand = null;
    }
    return true;
  }

  leave(seatIndex) {
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= POKER_MAX_SEATS) return false;
    const s = this.seats[seatIndex];
    if (!s.occupied) return false;
    if (this.phase !== 'waiting' && this.phase !== 'showdown' && s.inHand && !s.folded) {
      if (this.actingSeat === seatIndex) {
        this.applyAction(seatIndex, 'fold');
      } else {
        s.folded = true;
        s.acted = true;
        s.lastAction = '離席';
        if (!this._checkImmediateFoldWin()) {
          const activeCanAct = this.seats.filter((o) => o.inHand && !o.folded && !o.allIn);
          const roundDone = activeCanAct.every((o) => o.acted && o.bet === this.currentBet);
          if (roundDone) {
            this._advanceTurnOrStreet();
          }
        }
      }
    }
    this.seats[seatIndex] = this._makeEmptySeat(seatIndex);
    return true;
  }

  fillAi(targetTotalSeats = 6) {
    const cap = clamp(Math.round(targetTotalSeats), 2, POKER_MAX_SEATS);
    const roster = getPokerRosterForTeam(this.tableTeam);
    let occupied = this.seats.filter((s) => s.occupied).length;
    for (let i = 0; i < POKER_MAX_SEATS && occupied < cap; i++) {
      if (this.seats[i].occupied) continue;
      const p = roster[i];
      this.sit(i, { controller: 'ai', name: p.name, team: this.tableTeam, classId: p.classId, style: p.style });
      occupied++;
    }
    // Remove excess AI seats if shrinking when not mid-hand
    if (this.phase === 'waiting' || this.phase === 'showdown') {
      for (let i = POKER_MAX_SEATS - 1; i >= 0 && occupied > cap; i--) {
        if (this.seats[i].occupied && this.seats[i].controller === 'ai') {
          this.seats[i] = this._makeEmptySeat(i);
          occupied--;
        }
      }
    }
  }

  rebuy(seatIndex, amount = null) {
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= POKER_MAX_SEATS) return false;
    const s = this.seats[seatIndex];
    if (!s.occupied) return false;
    if (s.inHand && this.phase !== 'waiting' && this.phase !== 'showdown') return false;
    if (s.chips > 0) return false;
    s.chips = Math.max(this.bigBlind * 5, Math.round(amount ?? this.startingChips));
    s.lastAction = '補充';
    s.speech = '軍資金を補充したぜ';
    return true;
  }

  setSeatAiSkill(seatIndex, skill) {
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= POKER_MAX_SEATS) return false;
    const s = this.seats[seatIndex];
    if (!s || !s.occupied) return false;
    s.aiSkill = normalizePokerAiSkill(skill);
    return true;
  }

  setSeatController(seatIndex, controller) {
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= POKER_MAX_SEATS) return false;
    if (controller === 'empty') {
      this.leave(seatIndex);
      return true;
    }
    if (controller === 'ai') {
      const roster = getPokerRosterForTeam(this.tableTeam);
      const p = roster[seatIndex] || roster[0];
      return this.sit(seatIndex, {
        controller: 'ai',
        name: p.name,
        team: this.tableTeam,
        classId: p.classId,
        style: p.style,
        aiSkill: this.seats[seatIndex]?.aiSkill || this.defaultAiSkill,
      });
    }
    if (controller === 'human') {
      const s = this.seats[seatIndex];
      if (!s.occupied) {
        return this.sit(seatIndex, { controller: 'human', name: `プレイヤー${seatIndex + 1}` });
      }
      s.controller = 'human';
      return true;
    }
    return false;
  }

  configure({ startingChips, smallBlind, bigBlind, aiTargetCount, tableTeam, aiSkill } = {}) {
    if (tableTeam === 'blue' || tableTeam === 'red') {
      this.setTableTeam(tableTeam);
    } else if (tableTeam === 'random') {
      this.setTableTeam(null);
    }
    if (POKER_AI_SKILLS.includes(aiSkill)) {
      this.defaultAiSkill = normalizePokerAiSkill(aiSkill);
      for (const s of this.seats) {
        if (s.occupied && s.controller === 'ai') {
          s.aiSkill = this.defaultAiSkill;
        }
      }
    }
    if (Number.isFinite(startingChips) && startingChips >= 100) {
      this.startingChips = Math.round(startingChips);
    }
    if (Number.isFinite(smallBlind) && smallBlind >= 1) {
      this.smallBlind = Math.round(smallBlind);
    }
    if (Number.isFinite(bigBlind) && bigBlind >= this.smallBlind) {
      this.bigBlind = Math.round(bigBlind);
    } else if (this.bigBlind < this.smallBlind * 2) {
      this.bigBlind = this.smallBlind * 2;
    }
    if (Number.isFinite(aiTargetCount)) {
      this.fillAi(aiTargetCount);
    }
  }

  resetAllChips({ rerollTeam = true } = {}) {
    if (rerollTeam) this.setTableTeam(null);
    this.phase = 'waiting';
    this.actingSeat = -1;
    this.pot = 0;
    this.communityCards = [];
    this.burnCards = [];
    this.winners = [];
    this.sidePots = [];
    for (const s of this.seats) {
      if (!s.occupied) continue;
      s.chips = this.startingChips;
      s.holeCards = [];
      s.bet = 0;
      s.totalBet = 0;
      s.folded = false;
      s.allIn = false;
      s.acted = false;
      s.inHand = false;
      s.lastAction = '';
      s.speech = '';
      s.winningHand = null;
    }
  }

  _dealFromDeck(purpose) {
    if (this.deckCursor >= this.deck.length) {
      throw new Error('Deck exhausted');
    }
    const idx = this.deckCursor++;
    const card = this.deck[idx];
    this.dealLog.push({ index: idx, card, to: purpose });
    return card;
  }

  _postBlind(seatIndex, amount, label) {
    const s = this.seats[seatIndex];
    const pay = Math.min(s.chips, amount);
    s.chips -= pay;
    s.bet += pay;
    s.totalBet += pay;
    this.pot += pay;
    if (s.chips === 0) s.allIn = true;
    s.lastAction = label;
    return pay;
  }

  startHand({ seedHex = null } = {}) {
    const funded = this._fundedSeats();
    if (funded.length < 2) return false;

    this.handId++;
    this.phase = 'preflop';
    this.communityCards = [];
    this.burnCards = [];
    this.pot = 0;
    this.currentBet = 0;
    this.minRaise = this.bigBlind;
    this.showdownRevealed = false;
    this.winners = [];
    this.sidePots = [];
    this.dealLog = [];
    this.deckCursor = 0;

    // 1. Shuffle the flat 52-card array ONCE and publish SHA-256 commitment
    const shuffled = shuffleDeckArray(seedHex, this.handId);
    this.deck = shuffled.deck;
    this.deckSalt = shuffled.seedHex;
    this.deckHash = shuffled.deckHash;

    for (const s of this.seats) {
      s.holeCards = [];
      s.bet = 0;
      s.totalBet = 0;
      s.folded = false;
      s.allIn = false;
      s.acted = false;
      s.inHand = s.occupied && !s.sittingOut && s.chips > 0;
      s.lastAction = (s.occupied && s.chips <= 0) ? '破産' : '';
      s.speech = '';
      s.winningHand = null;
    }

    // 2. Advance Dealer / SB / BB (proper Heads-Up rule when 2 players)
    this.dealerSeat = this._nextSeatFrom(this.dealerSeat < 0 ? POKER_MAX_SEATS - 1 : this.dealerSeat, (s) => s.inHand);
    if (funded.length === 2) {
      this.sbSeat = this.dealerSeat;
      this.bbSeat = this._nextSeatFrom(this.sbSeat, (s) => s.inHand);
    } else {
      this.sbSeat = this._nextSeatFrom(this.dealerSeat, (s) => s.inHand);
      this.bbSeat = this._nextSeatFrom(this.sbSeat, (s) => s.inHand);
    }

    // 3. Post blinds
    this._postBlind(this.sbSeat, this.smallBlind, `SB ${Math.min(this.smallBlind, this.seats[this.sbSeat].totalBet)}`);
    this._postBlind(this.bbSeat, this.bigBlind, `BB ${Math.min(this.bigBlind, this.seats[this.bbSeat].totalBet)}`);
    this.currentBet = Math.max(this.seats[this.sbSeat].bet, this.seats[this.bbSeat].bet, this.bigBlind);

    // 4. Deal 2 hole cards strictly sequentially round-robin starting at SB
    const dealOrder = [];
    let cur = this.sbSeat;
    for (let i = 0; i < funded.length; i++) {
      dealOrder.push(cur);
      cur = this._nextSeatFrom(cur, (s) => s.inHand);
    }
    for (let round = 0; round < 2; round++) {
      for (const seatIdx of dealOrder) {
        this.seats[seatIdx].holeCards.push(this._dealFromDeck(`seat_${seatIdx + 1}`));
      }
    }

    this.actingSeat = this._nextSeatFrom(this.bbSeat, (s) => s.inHand && !s.folded && !s.allIn);
    this.actionSeq++;
    this.lastEvent = { type: 'handStart', handId: this.handId, seq: this.actionSeq };

    if (this.actingSeat === -1) {
      if (!this.stepRunoutMode) this._runoutToShowdown();
    }
    return true;
  }

  getLegalActions(seatIndex) {
    const s = this.seats[seatIndex];
    if (!s || !s.inHand || s.folded || s.allIn || this.actingSeat !== seatIndex) {
      return { canFold: false, canCheck: false, canCall: false, callAmount: 0, canBet: false, canRaise: false, minRaiseTo: 0, maxRaiseTo: 0, pot: this.pot };
    }
    const toCall = Math.max(0, this.currentBet - s.bet);
    const maxBetTo = s.bet + s.chips;
    const canCheck = toCall === 0;
    const canCall = toCall > 0;
    const callAmount = Math.min(toCall, s.chips);
    const canBet = this.currentBet === 0 && s.chips > 0;
    const minRaiseTo = this.currentBet === 0 ? Math.min(this.bigBlind, maxBetTo) : Math.min(this.currentBet + this.minRaise, maxBetTo);
    const canRaise = this.currentBet > 0 && s.chips > toCall;
    return {
      canFold: true,
      canCheck,
      canCall,
      callAmount,
      canBet,
      canRaise,
      minRaiseTo,
      maxRaiseTo: maxBetTo,
      pot: this.pot,
    };
  }

  applyAction(seatIndex, rawAction, amount = 0) {
    if (this.phase === 'waiting' || this.phase === 'showdown') return { ok: false, reason: 'not_in_hand' };
    if (this.actingSeat !== seatIndex) return { ok: false, reason: 'not_your_turn' };
    const s = this.seats[seatIndex];
    const legal = this.getLegalActions(seatIndex);
    const action = String(rawAction || '').toLowerCase();
    this.actionSeq++;

    if (action === 'fold') {
      s.folded = true;
      s.acted = true;
      s.lastAction = 'フォールド';
      s.speech = pickLine('fold', this.actionSeq + seatIndex);
      this.lastEvent = { type: 'fold', seat: seatIndex, seq: this.actionSeq };
    } else if (action === 'check') {
      if (!legal.canCheck) return { ok: false, reason: 'cannot_check' };
      s.acted = true;
      s.lastAction = 'チェック';
      s.speech = pickLine('check', this.actionSeq + seatIndex);
      this.lastEvent = { type: 'check', seat: seatIndex, seq: this.actionSeq };
    } else if (action === 'call') {
      if (!legal.canCall) {
        if (legal.canCheck) return this.applyAction(seatIndex, 'check');
        return { ok: false, reason: 'cannot_call' };
      }
      const pay = legal.callAmount;
      s.chips -= pay;
      s.bet += pay;
      s.totalBet += pay;
      this.pot += pay;
      if (s.chips === 0) s.allIn = true;
      s.acted = true;
      s.lastAction = s.allIn ? 'オールイン' : `コール ${pay}`;
      s.speech = s.allIn ? pickLine('allin', this.actionSeq) : pickLine('call', this.actionSeq + seatIndex);
      this.lastEvent = { type: 'call', seat: seatIndex, amount: pay, seq: this.actionSeq };
    } else if (action === 'allin') {
      const targetTo = legal.maxRaiseTo;
      const pay = s.chips;
      const prevBet = this.currentBet;
      const raiseDelta = targetTo - prevBet;
      s.chips = 0;
      s.bet = targetTo;
      s.totalBet += pay;
      s.allIn = true;
      s.acted = true;
      this.pot += pay;
      if (targetTo > this.currentBet) {
        this.currentBet = targetTo;
        if (raiseDelta >= this.minRaise) {
          this.minRaise = raiseDelta;
          this._reopenAction(seatIndex);
        } else {
          // Short all-in still lets players who haven't matched decide call/fold
          for (const other of this.seats) {
            if (other.seat !== seatIndex && other.inHand && !other.folded && !other.allIn && other.bet < this.currentBet) {
              other.acted = false;
            }
          }
        }
      }
      s.lastAction = `オールイン ${targetTo}`;
      s.speech = pickLine('allin', this.actionSeq + seatIndex);
      this.lastEvent = { type: 'allin', seat: seatIndex, amount: targetTo, seq: this.actionSeq };
    } else if (action === 'bet' || action === 'raise') {
      if (!legal.canBet && !legal.canRaise) {
        return { ok: false, reason: 'cannot_raise' };
      }
      const desiredTo = Math.round(Number(amount) || legal.minRaiseTo);
      const targetTo = clamp(desiredTo, legal.minRaiseTo, legal.maxRaiseTo);
      const pay = Math.max(0, targetTo - s.bet);
      const prevBet = this.currentBet;
      const isBet = prevBet === 0;
      s.chips -= pay;
      s.bet = targetTo;
      s.totalBet += pay;
      this.pot += pay;
      if (s.chips === 0) s.allIn = true;
      const raiseDelta = targetTo - prevBet;
      this.currentBet = Math.max(this.currentBet, targetTo);
      if (raiseDelta >= this.minRaise || isBet) {
        this.minRaise = Math.max(this.bigBlind, raiseDelta);
        this._reopenAction(seatIndex);
      } else {
        for (const other of this.seats) {
          if (other.seat !== seatIndex && other.inHand && !other.folded && !other.allIn && other.bet < this.currentBet) {
            other.acted = false;
          }
        }
      }
      s.acted = true;
      s.lastAction = s.allIn ? `オールイン ${targetTo}` : (isBet ? `ベット ${targetTo}` : `レイズ ${targetTo}`);
      s.speech = s.allIn ? pickLine('allin', this.actionSeq) : pickLine(isBet ? 'bet' : 'raise', this.actionSeq + seatIndex);
      this.lastEvent = { type: isBet ? 'bet' : 'raise', seat: seatIndex, amount: targetTo, seq: this.actionSeq };
    } else {
      return { ok: false, reason: 'unknown_action' };
    }

    if (this._checkImmediateFoldWin()) {
      return { ok: true, handEnded: true };
    }

    this._advanceTurnOrStreet();
    return { ok: true, handEnded: this.phase === 'showdown' };
  }

  _reopenAction(actorSeat) {
    for (const o of this.seats) {
      if (o.seat !== actorSeat && o.inHand && !o.folded && !o.allIn) {
        o.acted = false;
      }
    }
  }

  _checkImmediateFoldWin() {
    const alive = this.seats.filter((s) => s.inHand && !s.folded);
    if (alive.length !== 1) return false;
    const w = alive[0];
    w.chips += this.pot;
    this.winners = [{ seat: w.seat, name: w.name, amount: this.pot, handName: '全員フォールド', cards: [] }];
    this.sidePots = [{ amount: this.pot, winners: [w.seat] }];
    this.pot = 0;
    this.phase = 'showdown';
    this.actingSeat = -1;
    this.showdownRevealed = false;
    this._finalizeAudit();
    this.actionSeq++;
    this.lastEvent = { type: 'win', winners: this.winners, seq: this.actionSeq };
    return true;
  }

  _advanceTurnOrStreet() {
    const activeCanAct = this.seats.filter((s) => s.inHand && !s.folded && !s.allIn);
    const roundDone = activeCanAct.every((s) => s.acted && s.bet === this.currentBet);

    if (!roundDone) {
      this.actingSeat = this._nextSeatFrom(this.actingSeat, (s) => s.inHand && !s.folded && !s.allIn);
      return;
    }

    this._dealNextStreet();
    if (this.phase === 'showdown') return;

    const canActPost = this.seats.filter((s) => s.inHand && !s.folded && !s.allIn);
    if (canActPost.length <= 1) {
      this.actingSeat = -1;
      if (!this.stepRunoutMode) this._runoutToShowdown();
      return;
    }

    this.actingSeat = this._nextSeatFrom(this.dealerSeat, (s) => s.inHand && !s.folded && !s.allIn);
  }

  stepRunout() {
    if (this.phase === 'waiting' || this.phase === 'showdown') return false;
    if (this.actingSeat !== -1) return false;
    this._dealNextStreet();
    return true;
  }

  _runoutToShowdown() {
    while (this.phase !== 'showdown' && this.phase !== 'waiting') {
      this._dealNextStreet();
    }
  }

  _dealNextStreet() {
    for (const s of this.seats) {
      s.bet = 0;
      s.acted = false;
    }
    this.currentBet = 0;
    this.minRaise = this.bigBlind;
    this.actionSeq++;

    if (this.phase === 'preflop') {
      this.phase = 'flop';
      this.burnCards.push(this._dealFromDeck('burn_flop'));
      for (let i = 1; i <= 3; i++) this.communityCards.push(this._dealFromDeck(`flop_${i}`));
      this.lastEvent = { type: 'flop', cards: [...this.communityCards], seq: this.actionSeq };
    } else if (this.phase === 'flop') {
      this.phase = 'turn';
      this.burnCards.push(this._dealFromDeck('burn_turn'));
      this.communityCards.push(this._dealFromDeck('turn'));
      this.lastEvent = { type: 'turn', card: this.communityCards[3], seq: this.actionSeq };
    } else if (this.phase === 'turn') {
      this.phase = 'river';
      this.burnCards.push(this._dealFromDeck('burn_river'));
      this.communityCards.push(this._dealFromDeck('river'));
      this.lastEvent = { type: 'river', card: this.communityCards[4], seq: this.actionSeq };
    } else if (this.phase === 'river') {
      this._resolveShowdown();
    }
  }

  _resolveShowdown() {
    const alive = this.seats.filter((s) => s.inHand && !s.folded);
    this.showdownRevealed = true;
    const evals = new Map();
    for (const s of alive) {
      const ev = evaluateBestHand([...s.holeCards, ...this.communityCards]);
      evals.set(s.seat, ev);
      s.winningHand = ev;
    }

    // Build exact side pots from all contributors' totalBet (including folded dead money)
    const contributors = this.seats.filter((s) => s.inHand && s.totalBet > 0);
    const levels = [...new Set(contributors.map((s) => s.totalBet))].sort((a, b) => a - b);
    const totalWon = new Map();
    this.sidePots = [];
    let prev = 0;

    for (const level of levels) {
      const slicePlayers = contributors.filter((s) => s.totalBet >= level);
      const amount = (level - prev) * slicePlayers.length;
      prev = level;
      if (amount <= 0) continue;

      const eligible = alive.filter((s) => s.totalBet >= level);
      if (!eligible.length) continue;

      let bestScore = -1;
      for (const s of eligible) {
        const sc = evals.get(s.seat).score;
        if (sc > bestScore) bestScore = sc;
      }
      const tied = eligible.filter((s) => evals.get(s.seat).score === bestScore);
      const share = Math.floor(amount / tied.length);
      let rem = amount - share * tied.length;

      // Odd chip goes to first clockwise winner after the dealer button
      const sortedTied = [...tied].sort((a, b) => {
        const da = (a.seat - this.dealerSeat - 1 + POKER_MAX_SEATS) % POKER_MAX_SEATS;
        const db = (b.seat - this.dealerSeat - 1 + POKER_MAX_SEATS) % POKER_MAX_SEATS;
        return da - db;
      });
      for (const w of sortedTied) {
        const gain = share + (rem > 0 ? 1 : 0);
        if (rem > 0) rem--;
        w.chips += gain;
        totalWon.set(w.seat, (totalWon.get(w.seat) || 0) + gain);
      }
      this.sidePots.push({ amount, winners: sortedTied.map((w) => w.seat) });
    }

    this.winners = [...totalWon.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([seatIdx, amt]) => {
        const s = this.seats[seatIdx];
        const ev = evals.get(seatIdx);
        return { seat: seatIdx, name: s.name, amount: amt, handName: ev?.name || '', cards: ev?.cards || [] };
      });

    this.pot = 0;
    this.phase = 'showdown';
    this.actingSeat = -1;
    this._finalizeAudit();
    this.actionSeq++;
    this.lastEvent = { type: 'showdown', winners: this.winners, seq: this.actionSeq };
  }

  _finalizeAudit() {
    this.lastAudit = {
      handId: this.handId,
      deck: [...this.deck],
      deckSalt: this.deckSalt,
      deckHash: this.deckHash,
      dealLog: [...this.dealLog],
      communityCards: [...this.communityCards],
      burnCards: [...this.burnCards],
      winners: this.winners.map((w) => ({ ...w })),
    };
    this.history.unshift({
      handId: this.handId,
      deckHash: this.deckHash,
      winners: this.winners.map((w) => ({ ...w })),
    });
    if (this.history.length > 10) this.history.pop();
  }

  getSnapshotForSeat(viewerSeat = -1, { revealAllHands = false, includeUpcoming = false } = {}) {
    const canRevealAudit = this.phase === 'waiting' || this.phase === 'showdown';
    const isSeatBusted = (s) => Boolean(s && s.occupied && s.chips <= 0 && (!s.inHand || this.phase === 'showdown' || this.phase === 'waiting'));
    const viewerSeatObj = viewerSeat >= 0 ? this.seats[viewerSeat] : null;
    const viewerIsActivePlayer = Boolean(viewerSeatObj?.occupied && !isSeatBusted(viewerSeatObj));

    // Hard privacy guard: an active seated player can NEVER see opponents' hole cards or upcoming deck cards!
    const allowRevealAll = !viewerIsActivePlayer && Boolean(revealAllHands);
    const allowUpcoming = !viewerIsActivePlayer && Boolean(includeUpcoming);

    let upcoming = null;
    if (allowUpcoming && this.deck.length === 52 && this.phase !== 'waiting' && this.phase !== 'showdown') {
      const c = this.deckCursor;
      const d = this.deck;
      if (this.phase === 'preflop') {
        upcoming = {
          flop: [d[c + 1], d[c + 2], d[c + 3]].filter(Boolean),
          turn: d[c + 5] || null,
          river: d[c + 7] || null,
          burns: [d[c], d[c + 4], d[c + 6]].filter(Boolean),
          remaining: d.slice(c),
        };
      } else if (this.phase === 'flop') {
        upcoming = {
          flop: [],
          turn: d[c + 1] || null,
          river: d[c + 3] || null,
          burns: [d[c], d[c + 2]].filter(Boolean),
          remaining: d.slice(c),
        };
      } else if (this.phase === 'turn') {
        upcoming = {
          flop: [],
          turn: null,
          river: d[c + 1] || null,
          burns: [d[c]].filter(Boolean),
          remaining: d.slice(c),
        };
      } else {
        upcoming = {
          flop: [],
          turn: null,
          river: null,
          burns: [],
          remaining: d.slice(c),
        };
      }
    }

    const occupiedSeats = this.seats.filter((s) => s.occupied);
    const fundedSeats = occupiedSeats.filter((s) => s.chips > 0);
    const tournamentWinner = (canRevealAudit && occupiedSeats.length >= 2 && fundedSeats.length === 1)
      ? { seat: fundedSeats[0].seat, name: fundedSeats[0].name, chips: fundedSeats[0].chips }
      : null;
    const totalChipsInPlay = occupiedSeats.reduce((sum, s) => sum + s.chips, 0) + this.pot;

    return {
      handId: this.handId,
      phase: this.phase,
      tableTeam: this.tableTeam,
      aiSkill: this.defaultAiSkill,
      dealerSeat: this.dealerSeat,
      sbSeat: this.sbSeat,
      bbSeat: this.bbSeat,
      actingSeat: this.actingSeat,
      currentBet: this.currentBet,
      minRaise: this.minRaise,
      pot: this.pot,
      totalChipsInPlay,
      smallBlind: this.smallBlind,
      bigBlind: this.bigBlind,
      startingChips: this.startingChips,
      communityCards: [...this.communityCards],
      burnCount: this.burnCards.length,
      deckRemaining: Math.max(0, this.deck.length - this.deckCursor),
      deckHash: this.deckHash,
      showdownRevealed: this.showdownRevealed,
      tournamentWinner,
      winners: this.winners.map((w) => ({ ...w })),
      sidePots: this.sidePots.map((p) => ({ ...p, winners: [...p.winners] })),
      lastEvent: this.lastEvent ? { ...this.lastEvent } : null,
      actionSeq: this.actionSeq,
      legal: viewerSeat >= 0 ? this.getLegalActions(viewerSeat) : null,
      upcoming,
      audit: canRevealAudit ? this.lastAudit : null,
      history: this.history.map((h) => ({ ...h, winners: h.winners.map((w) => ({ ...w })) })),
      seats: this.seats.map((s) => {
        const busted = isSeatBusted(s);
        const showHole = s.seat === viewerSeat
          || (allowRevealAll && s.inHand && s.holeCards.length >= 2)
          || (this.phase === 'showdown' && this.showdownRevealed && s.inHand && !s.folded);
        return {
          seat: s.seat,
          occupied: s.occupied,
          controller: s.controller,
          name: s.name,
          team: s.team,
          classId: s.classId,
          aiSkill: s.aiSkill,
          ready: Boolean(s.ready),
          style: s.seat === viewerSeat ? s.style : undefined,
          chips: s.chips,
          busted,
          holeCards: showHole ? [...s.holeCards] : (s.holeCards.length ? [null, null] : []),
          bet: s.bet,
          totalBet: s.totalBet,
          folded: s.folded,
          allIn: s.allIn,
          acted: s.acted,
          inHand: s.inHand,
          lastAction: s.lastAction,
          speech: s.speech,
          winningHand: (this.phase === 'showdown' && this.showdownRevealed && !s.folded && s.winningHand)
            ? { name: s.winningHand.name, category: s.winningHand.category, cards: [...s.winningHand.cards] }
            : null,
        };
      }),
    };
  }
}

// ---------- Soldier AI (Deterministic style-based Texas Hold'em decisions) ----------

function preflopStrength(cards) {
  const c1 = parseCard(cards[0]);
  const c2 = parseCard(cards[1]);
  if (!c1 || !c2) return 0.3;
  const hi = Math.max(c1.rank, c2.rank);
  const lo = Math.min(c1.rank, c2.rank);
  const suited = c1.suit === c2.suit;
  const gap = hi - lo;
  if (hi === lo) {
    return clamp(0.55 + (hi - 2) * 0.036, 0.55, 0.99);
  }
  let score = (hi * 0.042 + lo * 0.022);
  if (suited) score += 0.09;
  if (gap === 1) score += 0.07;
  else if (gap === 2) score += 0.035;
  if (hi >= 13 && lo >= 10) score += 0.12;
  return clamp(score - 0.15, 0.08, 0.94);
}

function hasDrawBonus(cards) {
  const parsed = cards.map((c) => parseCard(c)).filter(Boolean);
  if (parsed.length < 5 || parsed.length >= 7) return 0;
  const suitCounts = {};
  for (const c of parsed) suitCounts[c.suit] = (suitCounts[c.suit] || 0) + 1;
  let bonus = 0;
  if (Object.values(suitCounts).some((n) => n === 4)) bonus += 0.16; // flush draw
  const uniq = [...new Set(parsed.map((c) => c.rank))].sort((a, b) => a - b);
  for (let i = 0; i <= uniq.length - 4; i++) {
    if (uniq[i + 3] - uniq[i] === 3) { bonus += 0.11; break; } // open-ended straight draw
  }
  return bonus;
}

/**
 * Structural zero-cheating AI: operates strictly on a sanitized per-seat snapshot
 * returned by getSnapshotForSeat(seatIndex), which contains NO deck, NO salt,
 * NO audit, and null for every opponent's hole cards.
 */
export function computePokerAiDecisionFromView(view, seatIndex) {
  const s = view?.seats?.[seatIndex];
  const legal = view?.legal;
  if (!s || !legal?.canFold) return { action: 'fold' };

  const skill = normalizePokerAiSkill(s.aiSkill || view.aiSkill);
  const rawNoise = Math.sin((view.handId || 0) * 7.3 + seatIndex * 13.1 + (view.actionSeq || 0) * 2.7);
  const noiseAmp = skill === 'weak' ? 0.16 : (skill === 'strong' ? 0.03 : 0.07);
  const noise = rawNoise * noiseAmp;

  let strength = 0.3;
  let drawBonus = 0;
  if (view.phase === 'preflop') {
    strength = preflopStrength(s.holeCards);
  } else {
    const cards = [...s.holeCards, ...view.communityCards];
    const ev = evaluateBestHand(cards);
    drawBonus = hasDrawBonus(cards);
    const drawWeight = skill === 'strong' ? 1.15 : 1.0;
    strength = clamp(0.18 + ev.category * 0.13 + (ev.ranks?.[0] || 0) * 0.008 + drawBonus * drawWeight, 0.1, 0.99);
  }

  const eff = strength + noise;
  const potOdds = legal.callAmount > 0 ? legal.callAmount / Math.max(1, legal.pot + legal.callAmount) : 0;
  const spr = s.chips / Math.max(1, legal.pot);

  const raiseTo = (mult) => Math.round(clamp(
    (view.currentBet === 0 ? legal.minRaiseTo : view.currentBet) + Math.max(view.minRaise || view.bigBlind, legal.pot * mult),
    legal.minRaiseTo,
    legal.maxRaiseTo,
  ));

  if (skill === 'weak') {
    // Calling station: loose calls, wide noise, rarely raises
    if (legal.canCheck) {
      if (eff >= 0.86 && (legal.canBet || legal.canRaise)) {
        return { action: view.currentBet === 0 ? 'bet' : 'raise', amount: legal.minRaiseTo };
      }
      if (noise > 0.08 && (legal.canBet || legal.canRaise)) {
        return { action: view.currentBet === 0 ? 'bet' : 'raise', amount: legal.minRaiseTo };
      }
      return { action: 'check' };
    }
    if (eff >= 0.88 && legal.canRaise) {
      return { action: 'raise', amount: legal.minRaiseTo };
    }
    if (eff >= 0.18 || legal.callAmount <= view.bigBlind * 3) {
      return { action: 'call' };
    }
    return { action: 'fold' };
  }

  if (skill === 'normal_passive') {
    // Tight-passive: careful folds, modest value bets, no bluffs
    if (legal.canCheck) {
      if (eff >= 0.74 && (legal.canBet || legal.canRaise)) {
        return { action: view.currentBet === 0 ? 'bet' : 'raise', amount: raiseTo(0.35) };
      }
      return { action: 'check' };
    }
    if (eff >= 0.88 && legal.canRaise) {
      const target = raiseTo(0.45);
      return { action: target >= legal.maxRaiseTo ? 'allin' : 'raise', amount: target };
    }
    if (eff >= Math.max(0.36, potOdds + 0.20) || (legal.callAmount <= view.bigBlind && eff >= 0.24)) {
      return { action: 'call' };
    }
    return { action: 'fold' };
  }

  if (skill === 'normal_aggro') {
    // Loose-aggressive: proactive betting and raising, wider calling range
    if (legal.canCheck) {
      if ((eff >= 0.52 || noise > 0.04) && (legal.canBet || legal.canRaise)) {
        const target = raiseTo(0.65);
        return { action: target >= legal.maxRaiseTo ? 'allin' : (view.currentBet === 0 ? 'bet' : 'raise'), amount: target };
      }
      return { action: 'check' };
    }
    if (eff >= 0.80 && legal.canRaise) {
      const target = raiseTo(0.85);
      return { action: target >= legal.maxRaiseTo ? 'allin' : 'raise', amount: target };
    }
    if (eff >= 0.62 && legal.canRaise) {
      return { action: 'raise', amount: legal.minRaiseTo };
    }
    if (eff >= Math.max(0.24, potOdds + 0.10) || legal.callAmount <= view.bigBlind * 2) {
      return { action: 'call' };
    }
    return { action: 'fold' };
  }

  // 'strong': tight-aggressive, pot-odds/SPR-aware, minimal noise, selective semi-bluffs
  if (legal.canCheck) {
    if (eff >= 0.64 && (legal.canBet || legal.canRaise)) {
      if (spr <= 2.5 && eff >= 0.70) {
        return { action: 'allin' };
      }
      const target = raiseTo(0.60);
      return { action: target >= legal.maxRaiseTo ? 'allin' : (view.currentBet === 0 ? 'bet' : 'raise'), amount: target };
    }
    if (drawBonus >= 0.11 && noise > 0 && (legal.canBet || legal.canRaise)) {
      const target = raiseTo(0.45);
      return { action: view.currentBet === 0 ? 'bet' : 'raise', amount: target };
    }
    return { action: 'check' };
  }
  if (spr <= 2.5 && eff >= 0.70 && legal.canRaise) {
    return { action: 'allin' };
  }
  if (eff >= 0.78 && legal.canRaise) {
    const target = raiseTo(0.75);
    return { action: target >= legal.maxRaiseTo ? 'allin' : 'raise', amount: target };
  }
  if (eff >= Math.max(0.32, potOdds + 0.16) || (drawBonus >= 0.11 && eff >= potOdds + 0.08)) {
    return { action: 'call' };
  }
  return { action: 'fold' };
}

export function computePokerAiDecision(tableOrView, seatIndex) {
  const view = typeof tableOrView?.getSnapshotForSeat === 'function'
    ? tableOrView.getSnapshotForSeat(seatIndex)
    : tableOrView;
  return computePokerAiDecisionFromView(view, seatIndex);
}
