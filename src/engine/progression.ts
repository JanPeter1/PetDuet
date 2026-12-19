/**
 * ============================================================================
 * progression.ts
 * Level-based feature unlocks, random events and co-op quests.
 * ============================================================================
 * UI-agnostic and DOM-free, like TamagotchiCoreEngine. Everything is driven by the
 * `progression`, `events` and `coop_quests` sections of rules.json, so balance and
 * onboarding can be changed over the air without touching code.
 *
 * Backwards compatible: if a rules file has no `progression` section (old rules,
 * INI fallback) nothing is locked and no events/quests exist.
 *
 * Firmware parity: the C++ engine has to mirror these helpers 1:1 (see doc/PetDuet.md,
 * section "Progression, Events & Co-op Quests").
 */

import { CoopActionType, CoopQuestState } from '../types/pet';
import defaultRulesJson from './config/rules.json?raw';

export type FeatureId =
  | 'feed'
  | 'pet'
  | 'chat'
  | 'bath'
  | 'daily_bonus'
  | 'play'
  | 'treat'
  | 'jobs'
  | 'inventory'
  | 'cook'
  | 'shop'
  | 'magic'
  | 'coop_quest'
  | 'trade'
  | 'coop_events'
  | 'dual_spell'
  | 'evolution';

export interface UnlockDef {
  id: string;
  minLevel: number;
  icon: string;
  name: string;
  nameDe: string;
  hint: string;
  hintDe: string;
}

export interface EffectSet {
  happiness?: number;
  energy?: number;
  hunger?: number;
  hygiene?: number;
  mana?: number;
  coins?: number;
  xp?: number;
}

export interface GameEventDef {
  id: string;
  minLevel: number;
  weight: number;
  coop: boolean;
  icon: string;
  name: string;
  nameDe: string;
  text: string;
  textDe: string;
  effects: EffectSet;
}

export interface CoopQuestDef {
  id: string;
  minLevel: number;
  icon: string;
  name: string;
  nameDe: string;
  description: string;
  descriptionDe: string;
  actionType: CoopActionType;
  targetPerPlayer: number;
  rewards: { coins?: number; xp?: number; mana?: number };
}

export type CooldownKind = 'feed' | 'play' | 'bath' | 'treat';

export interface ProgressionRules {
  cooldowns: Record<CooldownKind, number>; // seconds, 0 = none
  firstUseBonusXp: number;
  earlyLevels: number[];
  basicFood: {
    name: string;
    nameDe: string;
    icon: string;
    hungerGain: number;
    xp: number;
    maxHungerToEat: number;
  } | null;
  unlocks: UnlockDef[];
  events: {
    enabledFromLevel: number;
    checkIntervalSeconds: number;
    chancePercent: number;
    cooldownSeconds: number;
    list: GameEventDef[];
  };
  coopQuests: {
    timeLimitMinutes: number;
    list: CoopQuestDef[];
  };
}

const EMPTY_PROGRESSION: ProgressionRules = {
  cooldowns: { feed: 0, play: 0, bath: 0, treat: 0 },
  firstUseBonusXp: 0,
  earlyLevels: [],
  basicFood: null,
  unlocks: [],
  events: { enabledFromLevel: 1, checkIntervalSeconds: 45, chancePercent: 0, cooldownSeconds: 120, list: [] },
  coopQuests: { timeLimitMinutes: 20, list: [] },
};

const COOP_ACTIONS: CoopActionType[] = ['feed', 'play', 'bath', 'send_treat', 'chat'];

// ----------------------------------------------------------------------------
// Parsing
// ----------------------------------------------------------------------------

export function parseProgression(rawText: string): ProgressionRules {
  const trimmed = (rawText || '').trim();
  if (!trimmed.startsWith('{')) return EMPTY_PROGRESSION;

  let json: any;
  try {
    json = JSON.parse(trimmed);
  } catch {
    return EMPTY_PROGRESSION;
  }

  const prog = json.progression;
  const events = json.events;
  const quests = json.coop_quests;

  const unlocks: UnlockDef[] = Array.isArray(prog?.unlocks)
    ? prog.unlocks.map((u: any) => ({
        id: String(u.id),
        minLevel: Number(u.min_level) || 1,
        icon: u.icon || '✨',
        name: u.name || String(u.id),
        nameDe: u.name_de || u.name || String(u.id),
        hint: u.hint || '',
        hintDe: u.hint_de || u.hint || '',
      }))
    : [];

  const basic = prog?.basic_food;

  const cd = json.cooldowns;
  const cdSec = (v: any) => Math.min(3600, Math.max(0, Number(v) || 0));

  return {
    cooldowns: { feed: cdSec(cd?.feed), play: cdSec(cd?.play), bath: cdSec(cd?.bath), treat: cdSec(cd?.treat) },
    firstUseBonusXp: Number(prog?.first_use_bonus_xp) || 0,
    earlyLevels: Array.isArray(prog?.xp_curve?.early_levels)
      ? prog.xp_curve.early_levels.map((n: any) => Number(n)).filter((n: number) => n > 0)
      : [],
    basicFood: basic
      ? {
          name: basic.name || 'Pet Porridge',
          nameDe: basic.name_de || basic.name || 'Pet-Brei',
          icon: basic.icon || '🥣',
          hungerGain: Number(basic.hunger_gain) || 15,
          xp: Number(basic.xp) || 0,
          maxHungerToEat: Number(basic.max_hunger_to_eat) || 90,
        }
      : null,
    unlocks,
    events: {
      enabledFromLevel: Number(events?.enabled_from_level) || 1,
      checkIntervalSeconds: Number(events?.check_interval_seconds) || 45,
      chancePercent: Number(events?.chance_percent) || 0,
      cooldownSeconds: Number(events?.cooldown_seconds) || 120,
      list: Array.isArray(events?.list)
        ? events.list.map((e: any) => ({
            id: String(e.id),
            minLevel: Number(e.min_level) || 1,
            weight: Math.max(1, Number(e.weight) || 1),
            coop: Boolean(e.coop),
            icon: e.icon || '✨',
            name: e.name || String(e.id),
            nameDe: e.name_de || e.name || String(e.id),
            text: e.text || '',
            textDe: e.text_de || e.text || '',
            effects: e.effects || {},
          }))
        : [],
    },
    coopQuests: {
      timeLimitMinutes: Number(quests?.time_limit_minutes) || 20,
      list: Array.isArray(quests?.list)
        ? quests.list
            .filter((q: any) => COOP_ACTIONS.includes(q?.goal?.action_type))
            .map((q: any) => ({
              id: String(q.id),
              minLevel: Number(q.min_level) || 1,
              icon: q.icon || '⚔️',
              name: q.name || String(q.id),
              nameDe: q.name_de || q.name || String(q.id),
              description: q.description || '',
              descriptionDe: q.description_de || q.description || '',
              actionType: q.goal.action_type as CoopActionType,
              targetPerPlayer: Math.max(1, Number(q.goal.target_per_player) || 1),
              rewards: q.rewards || {},
            }))
        : [],
    },
  };
}

// Module-level cache so UI components can ask "is X unlocked?" without prop drilling.
// App calls setProgressionRules() whenever the rules are hot-reloaded.
let current: ProgressionRules = parseProgression(defaultRulesJson);

export function setProgressionRules(rawText: string): void {
  current = parseProgression(rawText);
}

export function getProgression(): ProgressionRules {
  return current;
}

// ----------------------------------------------------------------------------
// Feature unlocks
// ----------------------------------------------------------------------------

/** Unknown features (or rules without a progression section) count as unlocked. */
export function isFeatureUnlocked(level: number, featureId: FeatureId | string): boolean {
  const def = current.unlocks.find((u) => u.id === featureId);
  return def ? level >= def.minLevel : true;
}

export function getUnlockDef(featureId: FeatureId | string): UnlockDef | undefined {
  return current.unlocks.find((u) => u.id === featureId);
}

/** Features that become available when going from `fromLevel` up to `toLevel` (inclusive). */
export function getNewUnlocks(fromLevel: number, toLevel: number): UnlockDef[] {
  return current.unlocks.filter((u) => u.minLevel > fromLevel && u.minLevel <= toLevel);
}

/** The next level that unlocks something, with everything it unlocks. */
export function getNextUnlock(level: number): { level: number; unlocks: UnlockDef[] } | null {
  const upcoming = current.unlocks.filter((u) => u.minLevel > level);
  if (upcoming.length === 0) return null;
  const nextLevel = Math.min(...upcoming.map((u) => u.minLevel));
  return { level: nextLevel, unlocks: upcoming.filter((u) => u.minLevel === nextLevel) };
}

/** XP needed for level -> level+1 from the early curve, or null to use the engine formula. */
export function getEarlyXpForLevel(level: number): number | null {
  const v = current.earlyLevels[level - 1];
  return typeof v === 'number' ? v : null;
}

// ----------------------------------------------------------------------------
// Random events
// ----------------------------------------------------------------------------

export interface PickEventOptions {
  /** Level of the pet the event is rolled for. */
  level: number;
  /** Level of the partner pet. Coop events need both pets to qualify. */
  partnerLevel: number;
  /** Injectable for tests. */
  rng?: () => number;
}

/** Rolls the dice for one event check. Returns null when nothing happens. */
export function rollRandomEvent({ level, partnerLevel, rng = Math.random }: PickEventOptions): GameEventDef | null {
  const cfg = current.events;
  if (cfg.list.length === 0 || level < cfg.enabledFromLevel) return null;
  if (rng() * 100 >= cfg.chancePercent) return null;

  const coopUnlocked = isFeatureUnlocked(level, 'coop_events');
  const pool = cfg.list.filter((e) => {
    if (level < e.minLevel) return false;
    if (e.coop) return coopUnlocked && partnerLevel >= e.minLevel;
    return true;
  });
  if (pool.length === 0) return null;

  const total = pool.reduce((sum, e) => sum + e.weight, 0);
  let pick = rng() * total;
  for (const e of pool) {
    pick -= e.weight;
    if (pick < 0) return e;
  }
  return pool[pool.length - 1];
}

const clamp100 = (n: number) => Math.max(0, Math.min(100, n));

/** Applies the stat part of an event (coins/xp are handled by the caller). */
export function applyEventStats<T extends { happiness: number; energy: number; hunger: number; hygiene: number; mana: number }>(
  stats: T,
  effects: EffectSet
): T {
  return {
    ...stats,
    happiness: clamp100(stats.happiness + (effects.happiness || 0)),
    energy: clamp100(stats.energy + (effects.energy || 0)),
    hunger: clamp100(stats.hunger + (effects.hunger || 0)),
    hygiene: clamp100(stats.hygiene + (effects.hygiene || 0)),
    mana: clamp100(stats.mana + (effects.mana || 0)),
  };
}

// ----------------------------------------------------------------------------
// Co-op quests
// ----------------------------------------------------------------------------

/** Quests available to the pair: both players must have reached the quest level. */
export function getAvailableCoopQuests(level: number, partnerLevel: number): CoopQuestDef[] {
  const lowest = Math.min(level, partnerLevel);
  return current.coopQuests.list.filter((q) => lowest >= q.minLevel);
}

export function startCoopQuest(def: CoopQuestDef, now = Date.now()): CoopQuestState {
  return {
    questId: def.id,
    actionType: def.actionType,
    targetPerPlayer: def.targetPerPlayer,
    startedAt: now,
    expiresAt: now + current.coopQuests.timeLimitMinutes * 60_000,
    progress: { DEV1: 0, DEV2: 0 },
    status: 'active',
  };
}

export function getCoopQuestDef(questId: string): CoopQuestDef | undefined {
  return current.coopQuests.list.find((q) => q.id === questId);
}

/** Marks an active quest as expired once its time is up. */
export function expireCoopQuest(quest: CoopQuestState, now = Date.now()): CoopQuestState {
  if (quest.status === 'active' && now >= quest.expiresAt) return { ...quest, status: 'expired' };
  return quest;
}

/**
 * Counts one action for one partner. Progress per player is capped at the target so
 * a single player cannot "carry" the quest. `completed` is true only on the call that
 * finishes the quest.
 */
export function recordCoopProgress(
  quest: CoopQuestState,
  device: 'DEV1' | 'DEV2',
  action: CoopActionType,
  now = Date.now()
): { quest: CoopQuestState; completed: boolean } {
  const checked = expireCoopQuest(quest, now);
  if (checked.status !== 'active' || checked.actionType !== action) return { quest: checked, completed: false };
  if (checked.progress[device] >= checked.targetPerPlayer) return { quest: checked, completed: false };

  const progress = { ...checked.progress, [device]: checked.progress[device] + 1 };
  const done = progress.DEV1 >= checked.targetPerPlayer && progress.DEV2 >= checked.targetPerPlayer;
  return {
    quest: { ...checked, progress, status: done ? 'completed' : 'active' },
    completed: done,
  };
}
