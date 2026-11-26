// Token launch radar, model radar-2: comparables-calibrated implied value.
//
// Every figure comes from the sealed snapshot alone. No protocol name is
// special-cased: the same functions score every row.
//
//   multiple   = median market-cap / TVL among live-token protocols in the
//                same category (at least 3 comparables); else the same
//                median over the category's family; else the global median,
//                discounted 10% for being a fallback. Clamped to [0.02, 2.5].
//   size       = (100M / TVL) ^ 0.12, clamped to [0.7, 1.3]: a dollar of TVL
//                is worth less, per dollar, at very large scale.
//   growth     = 1 + clamp(change_7d, -40, 80) / 100 * 0.4
//   maturity   = 0.85 + min(age_days, 1095) / 1095 * 0.15 (age unknown: 365d)
//   chains     = 1 + 0.03 * min(chains - 1, 4)
//   implied    = round(TVL * multiple * size * growth * maturity * chains
//                      * fallback_discount)
//
// A protocol is pre-token when its record carries no market cap, no
// CoinGecko id and no symbol. Live-token protocols are never ranked: they
// are shown apart, at the market's own value. The watchlist is the floor:
// every watchlist slug is ranked, then every other rankable pre-token
// protocol is added, so the board is the whole pre-token universe the
// snapshot can rank, not a hand-picked list.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  reference_tvl: number;
  size_exponent: number;
  size_floor: number;
  size_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_max_bonus: number;
  fallback_discount: number;
  multiple_floor: number;
  multiple_cap: number;
  min_comps: number;
}

export const MODEL: ModelConstants = {
  reference_tvl: 100_000_000,
  size_exponent: 0.12,
  size_floor: 0.7,
  size_cap: 1.3,
  growth_weight: 0.4,
  growth_floor: -40,
  growth_cap: 80,
  maturity_floor: 0.85,
  maturity_range: 0.15,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_step: 0.03,
  chain_max_bonus: 4,
  fallback_discount: 0.9,
  multiple_floor: 0.02,
  multiple_cap: 2.5,
  min_comps: 3,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One comparable set: the median multiple and how many protocols set it. */
export interface ComparableSet {
  multiple: number;
  count: number;
  source: 'category' | 'family' | 'global';
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    multiple: number;
    multiple_source: 'category' | 'family' | 'global';
    comps: number;
    size_multiplier: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  multiple: number;
  multiple_source: 'category' | 'family' | 'global';
  comps: number;
  size_multiplier: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One row of the dashboard's comparables table. */
export interface ComparableRow {
  category: string;
  multiple: number;
  count: number;
  source: 'category' | 'family' | 'global';
}

/** Everything the dashboard needs: the board, the live set, the comparables and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  comparables: ComparableRow[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a sorted list of ratios; 0 when empty. */
function median(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A category's family: keyword groups, never a protocol name. */
export function familyOf(category: string | null): string {
  const c = (category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('credit')) return 'lending';
  if (c.includes('dex') || c.includes('amm') || c.includes('swap') || c.includes('liquidity manager')) return 'dex';
  if (c.includes('yield') || c.includes('vault') || c.includes('aggregator') || c.includes('curator') || c.includes('allocator') || c.includes('farm')) return 'yield';
  if (c.includes('bridge') || c.includes('cross chain')) return 'bridge';
  if (c.includes('stak') || c.includes('restak')) return 'staking';
  if (c.includes('perpetual') || c.includes('derivat') || c.includes('option') || c.includes('basis')) return 'derivatives';
  if (c.includes('predict')) return 'prediction';
  if (c.includes('rwa') || c.includes('real world') || c.includes('tokenized')) return 'rwa';
  if (c.includes('stable')) return 'stable';
  if (c.includes('insur')) return 'insurance';
  if (c.includes('payment')) return 'payments';
  if (c.includes('chain')) return 'chain';
  if (c.includes('govern') || c.includes('incentiv')) return 'governance';
  return 'other';
}

/** Median market-cap / TVL ratios, by exact category and by family, from live-token protocols only. */
export function comparables(snapshot: Snapshot, model: ModelConstants = MODEL): {
  byCategory: Map<string, ComparableSet>;
  byFamily: Map<string, ComparableSet>;
  global: ComparableSet;
} {
  const byCategory = new Map<string, number[]>();
  const byFamily = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    all.push(ratio);
    const cat = p.category ?? 'Uncategorized';
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat)!.push(ratio);
    const fam = familyOf(p.category);
    if (!byFamily.has(fam)) byFamily.set(fam, []);
    byFamily.get(fam)!.push(ratio);
  }
  const toSet = (ratios: number[], source: ComparableSet['source']): ComparableSet => {
    const sorted = [...ratios].sort((a, b) => a - b);
    const m = Math.min(model.multiple_cap, Math.max(model.multiple_floor, median(sorted)));
    return { multiple: round4(m), count: sorted.length, source };
  };
  const catSets = new Map<string, ComparableSet>();
  for (const [cat, ratios] of byCategory) catSets.set(cat, toSet(ratios, 'category'));
  const famSets = new Map<string, ComparableSet>();
  for (const [fam, ratios] of byFamily) famSets.set(fam, toSet(ratios, 'family'));
  return { byCategory: catSets, byFamily: famSets, global: toSet(all, 'global') };
}

/** The multiple one category gets, with its source and comparable count. */
export function multipleFor(
  category: string | null,
  comps: ReturnType<typeof comparables>,
  model: ModelConstants = MODEL,
): ComparableSet {
  const cat = category ?? 'Uncategorized';
  const exact = comps.byCategory.get(cat);
  if (exact !== undefined && exact.count >= model.min_comps) return exact;
  const fam = comps.byFamily.get(familyOf(category));
  if (fam !== undefined && fam.count >= model.min_comps) return fam;
  return comps.global;
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  comps: ReturnType<typeof comparables>,
  model: ModelConstants = MODEL,
): {
  implied: number;
  multiple: number;
  multipleSource: ComparableSet['source'];
  compsCount: number;
  sizeMult: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  chainMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const set = multipleFor(protocol.category, comps, model);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const sizeMult = Math.min(
    model.size_cap,
    Math.max(model.size_floor, Math.pow(model.reference_tvl / Math.max(protocol.tvl_usd, 1), model.size_exponent)),
  );
  const chainMult = 1 + model.chain_step * Math.min(Math.max(protocol.chains.length - 1, 0), model.chain_max_bonus);
  const discount = set.source === 'global' ? model.fallback_discount : 1;
  const implied = Math.max(
    1,
    Math.round(protocol.tvl_usd * set.multiple * sizeMult * growthMult * maturityMult * chainMult * discount),
  );
  return {
    implied,
    multiple: set.multiple,
    multipleSource: set.source,
    compsCount: set.count,
    sizeMult: round4(sizeMult),
    growthPct,
    growthMult: round4(growthMult),
    maturityMult: round4(maturityMult),
    chainMult: round4(chainMult),
    age,
  };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whole-word wrapped / staked / staking in a name: a product of a token that already trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** An exchange's name at the start of a protocol name. */
const EXCHANGE_START = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;

/** Categories the watchlist rule treats as wrapped, staked or bridged products. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank beyond the watchlist floor. */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !PRODUCT_CATEGORIES.has(p.category ?? '') &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_START.test(p.name)
  );
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const comps = comparables(snapshot, model);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, v: impliedValue(p, snapshot.as_of, comps, model) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      multiple: s.v.multiple,
      multiple_source: s.v.multipleSource,
      comps: s.v.compsCount,
      size_multiplier: s.v.sizeMult,
      growth_pct: s.v.growthPct,
      growth_multiplier: s.v.growthMult,
      maturity_multiplier: s.v.maturityMult,
      chain_multiplier: s.v.chainMult,
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** A chain's typical gas for one simple transaction, from the chain name alone. */
function gasFor(chain: string): number {
  if (/ethereum/i.test(chain)) return 9;
  if (/bitcoin/i.test(chain)) return 4;
  return 2;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The farm family: lending, dex, yield, bridge, staking, derivatives, prediction, rwa, stable, insurance, payments, chain, governance, or generic. */
export function farmFamily(p: SnapshotProtocol): string {
  return familyOf(p.category);
}

/** The family's primary action, in the words a farmer can follow. */
function primaryAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const name = p.name;
  switch (farmFamily(p)) {
    case 'lending':
      return `Supply $${capital} of USDC to ${name} on ${chain}, keep the loan-to-value low, and keep the position open.`;
    case 'dex':
      return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} in a balanced pair and keep the position open.`;
    case 'yield':
      return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the vault shares in the same wallet.`;
    case 'bridge':
      return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds inside an app on that chain.`;
    case 'staking':
      return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token.`;
    case 'derivatives':
      return `Deposit $${capital} of USDC as margin on ${name} on ${chain} and open one small hedged position, not a leveraged bet.`;
    case 'prediction':
      return `Fund $${capital} on ${name} on ${chain} and place one small position in a market you have actually read.`;
    case 'rwa':
      return `Mint or buy $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it in the farming wallet.`;
    case 'stable':
      return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and keep it in the farming wallet.`;
    case 'insurance':
      return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active for the full cover period.`;
    case 'payments':
      return `Route $${capital} of real payments through ${name} on ${chain} over several days instead of one lump sum.`;
    case 'chain':
      return `Bridge $${capital} of USDC to ${chain} through ${name}'s own bridge and use one native app on that chain.`;
    case 'governance':
      return `Deposit $${capital} into ${name} on ${chain} and vote once in a live proposal with the farming wallet.`;
    default:
      return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
  }
}

/** The family's second, different interaction: a board that only ever does one action is thin. */
function secondaryAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const name = p.name;
  const small = Math.max(10, Math.round(capital / 5));
  switch (farmFamily(p)) {
    case 'lending':
      return `Borrow $${small} against the supply on ${name}, keeping the health factor above 2, then repay it in the same week.`;
    case 'dex':
      return `Swap $${small} through ${name} on ${chain} in the pool you did not provide liquidity to, and keep the receipt.`;
    case 'yield':
      return `Move $${small} into a second ${name} vault or strategy on ${chain} so the wallet shows more than one vault.`;
    case 'bridge':
      return `Bridge $${small} back through ${name} to the chain you started on, so the wallet shows a round trip.`;
    case 'staking':
      return `Delegate or re-stake $${small} of the receipt through ${name} so the wallet shows a second staking action.`;
    case 'derivatives':
      return `Close the hedged position on ${name} and open one fresh small position, keeping total margin at $${capital}.`;
    case 'prediction':
      return `Settle or close the first market position on ${name}, then place one more small position in a different market.`;
    case 'rwa':
      return `Redeem $${small} of the asset on ${name} and re-mint it, so the wallet shows both a mint and a redemption.`;
    case 'stable':
      return `Swap $${small} of the stable asset through ${name} on ${chain} and hold the rest, so the wallet shows both actions.`;
    case 'insurance':
      return `File no claim; instead renew or extend the cover on ${name} once, so the policy shows continued use.`;
    case 'payments':
      return `Send a second, smaller payment of $${small} through ${name} to a different recipient a few days later.`;
    case 'chain':
      return `Use a second native app on ${chain} with $${small} through ${name}, so the wallet is active beyond the bridge.`;
    case 'governance':
      return `Delegate $${small} of voting weight or join a second proposal on ${name} in a later week.`;
    default:
      return `Make a second, smaller deposit of $${small} into ${name} on ${chain} a few days after the first one.`;
  }
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time.
 * The plan is derived from the protocol's own record (category, chains, TVL,
 * age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const gas = gasFor(chain);
  const hold = holdDaysFor(age);
  const extraChains = p.chains.length > 1 ? ` Repeat the main action once on ${p.chains[1]}.` : '';
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: `under $${gas} of gas for the first transaction`,
      time: '5 minutes',
    },
    { text: primaryAction(p, capital, chain), cost: `$${capital} of capital and about $${gas} of gas`, time: '15 minutes to set up' },
    {
      text: secondaryAction(p, capital, chain),
      cost: `about $${gas} of gas`,
      time: '10 minutes',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a swap, a vote or a claim check.${extraChains}`,
      cost: `about $${gas} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page from the link it publishes itself, and never pay anyone to claim for you.`,
      cost: 'no fee to check',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log, set a reminder to re-check in ${hold} days, and unwind in reverse order.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow, watchlist: Set<string>): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    watchlist: watchlist.has(row.slug),
    implied_value_usd: row.implied_value_usd,
    multiple: row.model.multiple,
    multiple_source: row.model.multiple_source,
    comps: row.model.comps,
    size_multiplier: row.model.size_multiplier,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const comps = comparables(snapshot, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const compRows: ComparableRow[] = [...new Set(board.map((r) => r.category ?? 'Uncategorized'))]
    .sort((a, b) => (a < b ? -1 : 1))
    .map((category) => {
      const set = multipleFor(category === 'Uncategorized' ? null : category, comps, model);
      return { category, multiple: set.multiple, count: set.count, source: set.source };
    });
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    comparables: compRows,
    rows: board.map((r) => radarRow(r, new Set(snapshot.watchlist))),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const sorted = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.implied_value_usd > sorted[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  }
  if (board.length >= 2 && sorted[0]!.implied_value_usd === sorted[sorted.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${sorted[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
