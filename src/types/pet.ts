export type BiomeType = 'desert' | 'grassland' | 'water' | 'forest';

export type SeasonType = 'spring' | 'summer' | 'autumn' | 'winter';

export type EvolutionPhase = 'Egg' | 'Baby' | 'Youth' | 'Adult' | 'Elder';

export interface PetStats {
  health: number; // 0 - 100
  hunger: number; // 0 - 100 (100 = full)
  energy: number; // 0 - 100
  hygiene: number; // 0 - 100
  happiness: number; // 0 - 100
  mana: number; // 0 - 100
}

export interface InventoryItem {
  id: string;
  name: string;
  name_de?: string;
  type: 'food' | 'material' | 'accessory' | 'decoration' | 'potion';
  rarity: 'common' | 'uncommon' | 'rare' | 'legendary';
  description: string;
  description_de?: string;
  icon: string;
  quantity: number;
  biomeSource?: BiomeType;
  slot?: 'head' | 'face' | 'back' | 'environment';
  hungerGain?: number;
  healthGain?: number;
  energyGain?: number;
  happinessGain?: number;
  satietyTicks?: number;
  sickChance?: number;
  cureSickness?: boolean;
}

export interface EquippedItems {
  head?: string;
  face?: string;
  back?: string;
  environment?: string;
}

export interface Recipe {
  id: string;
  name: string;
  name_de?: string;
  description: string;
  description_de?: string;
  icon: string;
  minLevel: number;
  ingredients: { itemId: string; name: string; name_de?: string; count: number }[];
  resultItem: InventoryItem;
  xpReward: number;
}

export interface Job {
  id: string;
  title: string;
  title_de?: string;
  description: string;
  description_de?: string;
  icon: string;
  minLevel: number;
  durationSeconds: number;
  coinReward: number;
  xpReward: number;
  possibleDrop: { itemId: string; name: string; name_de?: string; chance: number };
  bonusFoodDrop?: { itemId: string; name: string; name_de?: string; quantity: number; chance: number };
}

export interface MagicSpell {
  id: string;
  name: string;
  name_de?: string;
  description: string;
  description_de?: string;
  icon: string;
  minLevel: number;
  manaCost: number;
  biome: BiomeType;
  target: 'self' | 'friend' | 'both';
  effectDescription: string;
  effectDescription_de?: string;
  healthGain?: number;
  hungerGain?: number;
  happinessGain?: number;
  energyGain?: number;
  satietyTicks?: number;
  curesSickness?: boolean;
}

export type MissionActionType =
  | 'feed'
  | 'play'
  | 'bath'
  | 'login_streak'
  | 'send_treat'
  | 'cast_spell'
  | 'cook'
  | 'start_job';

export interface DailyMission {
  id: string;
  title: string;
  title_de?: string;
  description: string;
  description_de?: string;
  actionType: MissionActionType;
  targetCount: number;
  currentCount: number;
  coinReward: number;
  xpReward: number;
  completed: boolean;
  claimed: boolean;
  icon: string;
}

export interface DailyMissionsState {
  lastLoginDate: string;
  consecutiveLoginDays: number;
  missions: DailyMission[];
  lastStreakClaimedDate?: string;
}

export interface StreakBonusInfo {
  currentStreak: number;
  bonusCoins: number;
  bonusXp: number;
  canClaim: boolean;
  claimedToday: boolean;
  nextDayCoins: number;
  milestones: {
    day: number;
    coins: number;
    xp: number;
    isReached: boolean;
    isCurrent: boolean;
  }[];
}


export interface PetState {
  id: string;
  deviceId: string;
  name: string;
  trainerName: string;
  biome: BiomeType;
  season: SeasonType;
  phase: EvolutionPhase;
  level: number;
  xp: number;
  xpNext: number;
  stats: PetStats;
  coins: number;
  inventory: InventoryItem[];
  equipped: EquippedItems;
  activeJob: {
    jobId: string;
    startedAt: number;
    durationSeconds: number;
  } | null;
  recipesCraftedCount: number;
  jobsCompletedCount: number;
  spellsCastCount: number;
  treatsSentCount: number;
  poopCount: number;
  isSleeping: boolean;
  isSick?: boolean;
  satietyTicks?: number;
  eggWarmth: number; // For egg hatching (0-100)
  createdAt: number;
  lastFedAt: number;
  lastInteractedAt: number;
  dailyMissions?: DailyMissionsState;
  learnedSpells: string[]; // Array of spell IDs that have been learned/purchased
  /** false while the first-start wizard (name + biome) is still running. Missing = legacy save, treated as done. */
  setupDone?: boolean;
  /** Feature IDs the player has already used once (first-use XP bonus + intro hints). */
  seenFeatures?: string[];
  /** Timestamp of the last random event (cooldown). */
  lastEventAt?: number;
}

/** Actions that can count towards a shared co-op quest. */
export type CoopActionType = 'feed' | 'play' | 'bath' | 'send_treat' | 'chat';

/**
 * Shared goal of both partners. Lives outside PetState because it belongs to the pair;
 * on real hardware it is synced via the COOP_QUEST_* WebSocket messages.
 */
export interface CoopQuestState {
  questId: string;
  actionType: CoopActionType;
  targetPerPlayer: number;
  startedAt: number;
  expiresAt: number;
  progress: { DEV1: number; DEV2: number };
  status: 'active' | 'completed' | 'expired';
}

export interface FriendPetSummary {
  deviceId: string;
  deviceName: string;
  petName: string;
  biome: BiomeType;
  phase: EvolutionPhase;
  level: number;
  stats: {
    health: number;
    hunger: number;
    energy: number;
    happiness: number;
  };
  equipped: EquippedItems;
  isOnline: boolean;
  ipAddress?: string;
  port?: number;
  lastMessage?: string;
  lastMessageTime?: number;
  lastInteractionType?: string;
}

export interface TradeOffer {
  id: string;
  fromDeviceId: string;
  fromPetName: string;
  toDeviceId: string;
  offeredItem: InventoryItem;
  requestedItemId?: string;
  requestedItemName: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  timestamp: number;
}

export interface LeaderboardEntry {
  id: string;
  deviceId: string;
  petName: string;
  trainerName: string;
  biome: BiomeType;
  phase: EvolutionPhase;
  level: number;
  xp: number;
  recipesCrafted: number;
  jobsCompleted: number;
  spellsCast: number;
  friendTreatsSent: number;
  updatedAt: number;
}

export interface CYDMessagePacket {
  id: string;
  fromDeviceId: string;
  toDeviceId: string;
  type: 'TREAT' | 'CHAT' | 'MAGIC' | 'MAGIC_SYNC' | 'TRADE_OFFER' | 'TRADE_RESPONSE' | 'TRADE_CANCEL' | 'STATUS_SYNC';
  payload: any;
  timestamp: number;
}
