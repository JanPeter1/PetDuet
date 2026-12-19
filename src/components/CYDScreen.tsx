import React, { useEffect, useState } from 'react';
import { PetState, FriendPetSummary, BiomeType, CoopQuestState } from '../types/pet';
import { PetPixelSprite } from './PetPixelSprite';
import { BIOMES, SEASONS, SPELLS } from '../utils/petLogic';
import { cydAudio } from '../utils/audio';
import { FeatureId, getCoopQuestDef, getNextUnlock, getProgression, isFeatureUnlocked } from '../engine/progression';

import { translations, Language } from '../utils/i18n';

interface CYDScreenProps {
  cooldowns?: Partial<Record<'feed' | 'play' | 'bath' | 'treat', number>>; // seconds left
  myPet: PetState;
  friendPet: FriendPetSummary;
  language?: Language;
  onFeed: () => void;
  onFeedItem?: (itemId: string) => void;
  /** Free fallback meal (rules.json progression.basic_food) so a pet never starves before the shop unlocks. */
  onFeedBasic?: () => void;
  onOpenShop?: () => void;
  onPlay: () => void;
  onBath: () => void;
  onOpenRPG: () => void;
  onOpenStats?: () => void;
  onCloudSave: () => void;
  onEggTap: () => void;
  onPetTouch: () => void;
  onSendTreat: () => void;
  onOpenChat: () => void;
  onCastFriendMagic: () => void;
  onCastSpell?: (spellId: string) => void;
  onStartQuest: () => void;
  onOpenTrade: () => void;
  connectionType?: 'direct_socket' | 'server_relay' | 'disconnected';
  activeNotification?: string | null;
  friendChatBalloon?: string | null;
  isActionAnimating?: 'feed' | 'play' | 'bath' | 'magic' | null;
  isAuroraActive?: boolean;
  coopWaitingRole?: 'initiator' | 'partner_ready' | null;
  coopRemainingSec?: number;
  pendingIncomingTradesCount?: number;
  /** Shared co-op quest (shown in the bottom strip while active). */
  coopQuest?: CoopQuestState | null;
  /** Which side of the quest this screen belongs to. */
  deviceRole?: 'DEV1' | 'DEV2';
}

export const CYDScreen: React.FC<CYDScreenProps> = ({
  cooldowns = {},
  myPet,
  friendPet,
  language = 'en',
  onFeed,
  onFeedItem,
  onFeedBasic,
  onOpenShop,
  onPlay,
  onBath,
  onOpenRPG,
  onOpenStats,
  onCloudSave,
  onEggTap,
  onPetTouch,
  onSendTreat,
  onOpenChat,
  onCastFriendMagic,
  onCastSpell,
  onStartQuest,
  onOpenTrade,
  connectionType = 'direct_socket',
  activeNotification = null,
  friendChatBalloon = null,
  isActionAnimating = null,
  isAuroraActive = false,
  coopWaitingRole = null,
  coopRemainingSec = 0,
  pendingIncomingTradesCount = 0,
  coopQuest = null,
  deviceRole = 'DEV1',
}) => {
  const [feedMenuOpen, setFeedMenuOpen] = useState(false);
  const [spellMenuOpen, setSpellMenuOpen] = useState(false);
  const t = translations[language] || translations.en;
  const availableFoods = (myPet.inventory || []).filter((item) => item.type === 'food' && item.quantity > 0);
  const learnedSpellIds = myPet.learnedSpells || [];
  const availableSpells = SPELLS.filter((spell) => learnedSpellIds.includes(spell.id));
  const myBiome = BIOMES[myPet.biome] || BIOMES.grassland;
  const friendBiome = BIOMES[friendPet.biome] || BIOMES.desert;
  const seasonInfo = SEASONS[myPet.season] || SEASONS.spring;

  // --- Progressive UI: only unlocked buttons are shown -----------------------
  const level = myPet.level;
  const unlocked = (id: FeatureId) => isFeatureUnlocked(level, id);
  const nextUnlock = getNextUnlock(level);
  const basicFood = getProgression().basicFood;

  /** Empty slot keeps button positions stable; the very next unlock shows a dim ghost slot. */
  const lockedSlot = (id: FeatureId) => {
    const isNext = Boolean(nextUnlock?.unlocks.some((u) => u.id === id));
    if (!isNext) return <div className="w-full h-[40px]" aria-hidden />;
    return (
      <div
        className="w-full h-[40px] border border-dashed border-slate-600/70 rounded flex flex-col items-center justify-center text-[6px] text-slate-500"
        title={language === 'de' ? `Ab Lv.${nextUnlock!.level}` : `Unlocks at Lv.${nextUnlock!.level}`}
      >
        <span className="text-[10px] leading-none">🔒</span>
        <span className="mt-0.5">Lv.{nextUnlock!.level}</span>
      </div>
    );
  };

  // Countdown for the co-op quest strip (only ticks while a quest is running)
  const [nowMs, setNowMs] = useState(() => Date.now());
  const questActive = coopQuest?.status === 'active';
  useEffect(() => {
    if (!questActive) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [questActive]);

  const questDef = coopQuest ? getCoopQuestDef(coopQuest.questId) : undefined;
  const questSecondsLeft = coopQuest ? Math.max(0, Math.ceil((coopQuest.expiresAt - nowMs) / 1000)) : 0;
  const questMe = coopQuest ? coopQuest.progress[deviceRole] : 0;
  const questOther = coopQuest ? coopQuest.progress[deviceRole === 'DEV1' ? 'DEV2' : 'DEV1'] : 0;
  const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  // Background styling based on biomes
  const biomeBgStyles: Record<BiomeType, string> = {
    desert: 'from-amber-950/90 via-amber-900/60 to-yellow-950/90',
    grassland: 'from-emerald-950/90 via-emerald-900/60 to-teal-950/90',
    water: 'from-cyan-950/90 via-blue-900/60 to-sky-950/90',
    forest: 'from-stone-950/90 via-amber-950/60 to-stone-900/90',
  };

  return (
    <div 
      className="relative w-[320px] h-[240px] bg-slate-950 overflow-hidden select-none border-2 border-slate-800 font-pixel text-slate-100 shadow-inner"
      style={{
        boxShadow: 'inset 0 0 12px rgba(0, 0, 0, 0.85)',
      }}
    >
      {/* 2.8" LCD Pixel Grid Scanlines Overlay */}
      <div className="absolute inset-0 cyd-scanlines pointer-events-none z-30 opacity-40" />

      {/* Dual Astral Harmony Co-op Aurora Overlay */}
      {isAuroraActive && (
        <div className="absolute inset-0 z-25 pointer-events-none cyd-aurora border-2 border-cyan-300/80">
          <div className="absolute inset-x-0 top-1.5 flex justify-center">
            <span className="px-2 py-0.5 rounded bg-slate-950/85 border border-amber-400 text-[7px] font-bold text-amber-300 tracking-wider shadow-lg animate-pulse">
              ✨ ASTRAL HARMONY ✨
            </span>
          </div>
          <div className="absolute top-8 left-12 text-[10px] animate-bounce">🌟</div>
          <div className="absolute top-10 right-12 text-[10px] animate-bounce">✨</div>
          <div className="absolute bottom-8 left-16 text-[9px] animate-pulse">💫</div>
          <div className="absolute bottom-8 right-16 text-[9px] animate-pulse">🌠</div>
        </div>
      )}

      {/* Main 320x240 Layout Split: Left (Your Pet) + Right (Friend's Pet) */}
      <div className="relative w-full h-full flex">
        {/* ========================================================= */}
        {/* LEFT FAR-EDGE BUTTONS (X: 0 to 36)                        */}
        {/* User Pet Primary Actions                                  */}
        {/* ========================================================= */}
        <div className="w-[36px] h-full bg-slate-900 border-r border-slate-700/80 flex flex-col justify-between p-1 z-20 shrink-0">
          {/* FEED (toggles horizontal food selection bar to the right) */}
          {unlocked('feed') ? (
          <button
            onClick={() => {
              cydAudio.click();
              if (onFeedItem) {
                setFeedMenuOpen((prev) => !prev);
              } else {
                onFeed();
              }
            }}
            className={`w-full h-[40px] border rounded flex flex-col items-center justify-center text-[7px] transition-transform active:scale-90 ${
              feedMenuOpen
                ? 'bg-emerald-700 border-amber-400 text-white shadow-sm shadow-emerald-500/40'
                : 'bg-emerald-950/90 hover:bg-emerald-900 active:bg-emerald-700 border-emerald-500/80 text-emerald-200'
            } ${cooldowns.feed ? 'opacity-50' : ''}`}
            title={language === 'de' ? 'Essen aus Inventar wählen' : 'Select food from inventory'}
          >
            <span className="text-[12px] leading-none">🍖</span>
            <span className="mt-0.5 tracking-tighter">{cooldowns.feed ? `${cooldowns.feed}s` : t.btnFeed}</span>
          </button>
        ) : (
          lockedSlot('feed')
        )}

          {/* PLAY */}
          {unlocked('play') ? (
          <button
            onClick={() => {
              cydAudio.click();
              onPlay();
            }}
            className={`w-full h-[40px] bg-sky-950/90 hover:bg-sky-900 active:bg-sky-700 border border-sky-500/80 rounded flex flex-col items-center justify-center text-[7px] text-sky-200 transition-transform active:scale-90 ${cooldowns.play ? 'opacity-50' : ''}`}
            title="Play outdoor minigame"
          >
            <span className="text-[12px] leading-none">🎾</span>
            <span className="mt-0.5 tracking-tighter">{cooldowns.play ? `${cooldowns.play}s` : t.btnPlay}</span>
          </button>
        ) : (
          lockedSlot('play')
        )}

          {/* CLEAN */}
          {unlocked('bath') ? (
          <button
            onClick={() => {
              cydAudio.click();
              onBath();
            }}
            className={`w-full h-[40px] bg-cyan-950/90 hover:bg-cyan-900 active:bg-cyan-700 border border-cyan-500/80 rounded flex flex-col items-center justify-center text-[7px] text-cyan-200 transition-transform active:scale-90 ${cooldowns.bath ? 'opacity-50' : ''}`}
            title="Clean & bubble bath"
          >
            <span className="text-[12px] leading-none">🫧</span>
            <span className="mt-0.5 tracking-tighter">{cooldowns.bath ? `${cooldowns.bath}s` : t.btnBath}</span>
          </button>
        ) : (
          lockedSlot('bath')
        )}

          {/* RPG / MAGIC - Opens Spell Flyout when spells are learned, else RPG Modal */}
          {unlocked('magic') ? (
          <button
            onClick={() => {
              cydAudio.click();
              if (onCastSpell) {
                setSpellMenuOpen((prev) => !prev);
                setFeedMenuOpen(false); // Close feed menu if open
              } else {
                onOpenRPG();
              }
            }}
            className={`w-full h-[40px] border rounded flex flex-col items-center justify-center text-[7px] transition-transform active:scale-90 ${
              spellMenuOpen
                ? 'bg-purple-700 border-amber-400 text-white shadow-sm shadow-purple-500/40'
                : 'bg-purple-950/90 hover:bg-purple-900 active:bg-purple-700 border-purple-500/80 text-purple-200'
            }`}
            title={onCastSpell
              ? (language === 'de' ? 'Zaubersprüche auswählen' : 'Select learned spell')
              : 'RPG Crafting, Jobs & Magic'}
          >
            <span className="text-[12px] leading-none">✨</span>
            <span className="mt-0.5 tracking-tighter">{t.btnRpg}</span>
          </button>
        ) : (
          lockedSlot('magic')
        )}

          {/* STATS / SUB-SCREEN */}
          {unlocked('daily_bonus') ? (
          <button
            onClick={() => {
              cydAudio.click();
              if (onOpenStats) {
                onOpenStats();
              } else {
                onOpenRPG();
              }
            }}
            className="w-full h-[40px] bg-cyan-950/90 hover:bg-cyan-900 active:bg-cyan-700 border border-cyan-500/80 rounded flex flex-col items-center justify-center text-[7px] text-cyan-200 transition-transform active:scale-90"
            title="Stats, Inventory, Jobs & Magic"
          >
            <span className="text-[12px] leading-none">📊</span>
            <span className="mt-0.5 tracking-tighter">{t.btnStats}</span>
          </button>
        ) : (
          lockedSlot('daily_bonus')
        )}
        </div>

        {/* ========================================================= */}
        {/* LEFT VIEWPORT: YOUR PET & STATS (X: 36 to 160)            */}
        {/* Uses user's chosen biome color scheme                      */}
        {/* ========================================================= */}
        <div 
          className={`flex-1 h-full relative p-1.5 pb-[14px] flex flex-col justify-between bg-gradient-to-b ${biomeBgStyles[myPet.biome]} overflow-hidden`}
        >
          {/* Ambient Biome Weather / Seasonal Particle Effect */}
          {myPet.season === 'spring' && (
            <div className="absolute top-2 left-6 text-[8px] opacity-40 animate-pulse pointer-events-none">🌸</div>
          )}
          {myPet.season === 'summer' && (
            <div className="absolute top-1 right-2 text-[9px] opacity-50 pointer-events-none">☀️</div>
          )}
          {myPet.season === 'autumn' && (
            <div className="absolute bottom-6 left-2 text-[8px] opacity-40 pointer-events-none">🍂</div>
          )}
          {myPet.season === 'winter' && (
            <div className="absolute top-2 left-4 text-[8px] opacity-50 pointer-events-none">❄️</div>
          )}

          {/* Top Info Header */}
          <div className="relative z-10 flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[8px]">
              <div className="flex items-center gap-1 min-w-0">
                <span className="px-1 py-0.2 bg-emerald-500/30 text-emerald-300 rounded text-[5px] font-bold border border-emerald-500/40">
                  {language === 'de' ? 'DU' : 'YOU'}
                </span>
                <span className="truncate max-w-[55px] text-white font-bold tracking-tight">
                  {myPet.name}
                </span>
              </div>
              <span className="text-amber-300 text-[7px] shrink-0 font-bold">
                Lv.{myPet.level}
              </span>
            </div>

            <div className="flex items-center justify-between text-[6px] text-slate-300">
              <span style={{ color: myBiome.primaryHex }} className="uppercase font-bold">
                {myBiome.name}
              </span>
              <span className="text-slate-400">
                {seasonInfo.icon} {myPet.phase}
              </span>
            </div>

            {/* Tiny Pixel Stat Bars */}
            <div className="grid grid-cols-2 gap-1 mt-0.5">
              {/* HP Bar */}
              <div className="flex items-center gap-1 bg-black/50 px-1 py-0.5 rounded border border-slate-700/60">
                <span className="text-[6px] text-rose-400">{t.statHealth}</span>
                <div className="flex-1 h-1.5 bg-slate-900 rounded-sm overflow-hidden border border-slate-800">
                  <div
                    className="h-full bg-rose-500 transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(0, myPet.stats.health))}%` }}
                  />
                </div>
              </div>

              {/* Hunger Bar */}
              <div className="flex items-center gap-1 bg-black/50 px-1 py-0.5 rounded border border-slate-700/60">
                <span className="text-[6px] text-amber-400">{t.statHunger}</span>
                <div className="flex-1 h-1.5 bg-slate-900 rounded-sm overflow-hidden border border-slate-800">
                  <div
                    className="h-full bg-amber-500 transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(0, myPet.stats.hunger))}%` }}
                  />
                </div>
              </div>
            </div>

            {/* EXP Bar (full width) */}
            <div className="flex items-center gap-1 bg-black/40 px-1 py-0.5 rounded border border-slate-800">
              <span className="text-[5px] text-purple-300">{t.statXp}</span>
              <div className="flex-1 h-1 bg-slate-900 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-purple-500 transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.round((myPet.xp / myPet.xpNext) * 100))}%` }}
                />
              </div>
            </div>

            {/* Satiety Shield & Sickness Status Badges */}
            {((myPet.satietyTicks || 0) > 0 || myPet.isSick) && (
              <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                {(myPet.satietyTicks || 0) > 0 && (
                  <span className="px-1 py-0.2 rounded bg-emerald-900/90 border border-emerald-500/60 text-emerald-300 text-[5px] font-bold">
                    🛡️ {myPet.satietyTicks}T
                  </span>
                )}
                {myPet.isSick && (
                  <span className="px-1 py-0.2 rounded bg-rose-900/95 border border-rose-500 text-rose-200 text-[5px] font-bold animate-pulse">
                    🤢 {language === 'de' ? 'KRANK' : 'SICK'}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Center Pet Sprite & Interaction Area (Your Pet) */}
          <div 
            onClick={() => {
              if (myPet.phase === 'Egg') {
                cydAudio.click();
                onEggTap();
              } else {
                cydAudio.click();
                onPetTouch();
              }
            }}
            className="flex-1 flex flex-col items-center justify-center cursor-pointer transition-transform active:scale-95 py-1"
            title="Tap your pet to cuddle / warm egg"
          >
            <PetPixelSprite
              biome={myPet.biome}
              season={myPet.season}
              phase={myPet.phase}
              isSleeping={myPet.isSleeping}
              isHappy={isActionAnimating === 'play' || isAuroraActive}
              isEating={isActionAnimating === 'feed'}
              isBath={isActionAnimating === 'bath'}
              eggWarmth={myPet.eggWarmth}
              equipped={myPet.equipped}
              scale={0.9}
            />
          </div>

          {/* Bottom Bar: Coins, Mood, Energy & Mana */}
          <div className="flex items-center justify-between text-[5.5px] text-slate-300 bg-black/50 px-1 py-0.5 rounded border border-slate-800">
            {unlocked('daily_bonus') && <span className="text-amber-400">🪙{myPet.coins}</span>}
            <span>❤️{myPet.stats.happiness}</span>
            {unlocked('jobs') && <span>⚡{myPet.stats.energy}</span>}
            {unlocked('magic') && <span className="text-purple-300">✨{myPet.stats.mana}</span>}
          </div>
        </div>

        {/* ========================================================= */}
        {/* CENTER DIVIDER: DUAL-PET HARDWARE WIRELESS SYNC BRIDGE     */}
        {/* ========================================================= */}
        <div className="w-[8px] h-full bg-slate-900 flex flex-col items-center justify-between py-2 border-x border-slate-800 z-20">
          <div className="w-1 h-1 rounded-full bg-emerald-400 animate-pulse" title="Your Pet (Online)" />
          <div className="flex flex-col items-center gap-1.5 my-auto">
            <div className="w-0.5 h-6 bg-slate-700" />
            <span 
              className="text-[5px] text-slate-400 rotate-90 whitespace-nowrap font-bold tracking-widest cursor-default"
              title={`Hardware Link: ${connectionType === 'direct_socket' ? 'Direct Socket (WiFi 8888)' : 'PHP Server Relay'}`}
            >
              SYNC
            </span>
            <div className="w-0.5 h-6 bg-slate-700" />
          </div>
          <div 
            className={`w-1 h-1 rounded-full ${
              friendPet.isOnline ? 'bg-cyan-400 animate-ping' : 'bg-rose-500'
            }`} 
            title={friendPet.isOnline ? `Partner Connected via ${connectionType}` : 'Seeking Partner'}
          />
        </div>

        {/* ========================================================= */}
        {/* RIGHT VIEWPORT: PARTNER'S PET (Right of Your Own Pet)     */}
        {/* Displays friend's live pet sprite & status in real-time   */}
        {/* ========================================================= */}
        <div 
          className={`flex-1 h-full relative p-1.5 pb-[14px] flex flex-col justify-between bg-gradient-to-b ${biomeBgStyles[friendPet.biome]} overflow-hidden`}
        >
          {/* Top Info Header: Friend/Partner Pet */}
          <div className="relative z-10 flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[8px]">
              <div className="flex items-center gap-1 min-w-0">
                <span className="px-1 py-0.2 bg-cyan-500/30 text-cyan-300 rounded text-[5px] font-bold border border-cyan-500/40">
                  {language === 'de' ? 'PARTNER' : 'PARTNER'}
                </span>
                <span className="truncate max-w-[55px] text-cyan-200 font-bold tracking-tight">
                  {friendPet.petName}
                </span>
              </div>
              <span className="text-amber-300 text-[7px] shrink-0 font-bold">
                Lv.{friendPet.level}
              </span>
            </div>

            <div className="flex items-center justify-between text-[6px] text-slate-300">
              <span style={{ color: friendBiome.primaryHex }} className="uppercase font-bold">
                {friendBiome.name}
              </span>
              <span className={friendPet.isOnline ? 'text-emerald-400 font-semibold' : 'text-slate-500'}>
                {friendPet.isOnline ? `● ${t.statusOnline}` : `○ ${t.statusAsleep}`}
              </span>
            </div>

            {/* Friend Health & Hunger Bars */}
            <div className="grid grid-cols-2 gap-1 mt-0.5">
              <div className="flex items-center gap-1 bg-black/50 px-1 py-0.5 rounded border border-slate-700/60">
                <span className="text-[6px] text-rose-400">{t.statHealth}</span>
                <div className="flex-1 h-1.5 bg-slate-900 rounded-sm overflow-hidden border border-slate-800">
                  <div
                    className="h-full bg-rose-500 transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(0, friendPet.stats.health))}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center gap-1 bg-black/50 px-1 py-0.5 rounded border border-slate-700/60">
                <span className="text-[6px] text-amber-400">{t.statHunger}</span>
                <div className="flex-1 h-1.5 bg-slate-900 rounded-sm overflow-hidden border border-slate-800">
                  <div
                    className="h-full bg-amber-500 transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(0, friendPet.stats.hunger))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Friend Speech Balloon / Status Alert */}
          {friendChatBalloon && (
            <div className="absolute top-12 left-2 right-2 z-20 bg-white text-slate-950 px-1.5 py-1 rounded shadow-lg border border-slate-400 text-[7px] leading-tight animate-bounce">
              <span className="font-bold text-sky-800">💬 </span>
              {friendChatBalloon}
            </div>
          )}

          {/* Friend Sprite */}
          <div className="flex-1 flex flex-col items-center justify-center py-1">
            <PetPixelSprite
              biome={friendPet.biome}
              phase={friendPet.phase}
              equipped={friendPet.equipped}
              isHappy={isActionAnimating === 'magic' || isAuroraActive}
              scale={0.9}
            />
          </div>

          {/* Friend Bottom Footer */}
          <div className="flex items-center justify-between text-[6px] text-slate-300 bg-black/50 px-1 py-0.5 rounded border border-slate-800">
            <span className="text-cyan-300">{friendPet.deviceName}</span>
            <span>❤️ {friendPet.stats.happiness}%</span>
          </div>
        </div>

        {/* ========================================================= */}
        {/* RIGHT FAR-EDGE BUTTONS (X: 284 to 320)                    */}
        {/* Friend Direct Interactions                                */}
        {/* ========================================================= */}
        <div className="w-[36px] h-full bg-slate-900 border-l border-slate-700/80 flex flex-col justify-between p-1 z-20 shrink-0">
          {/* TREAT FRIEND */}
          {unlocked('treat') ? (
          <button
            onClick={() => {
              cydAudio.click();
              onSendTreat();
            }}
            className={`w-full h-[40px] bg-rose-950/90 hover:bg-rose-900 active:bg-rose-700 border border-rose-500/80 rounded flex flex-col items-center justify-center text-[7px] text-rose-200 transition-transform active:scale-90 ${cooldowns.treat ? 'opacity-50' : ''}`}
            title="Send treat to friend's CYD"
          >
            <span className="text-[12px] leading-none">🍩</span>
            <span className="mt-0.5 tracking-tighter">{cooldowns.treat ? `${cooldowns.treat}s` : t.btnTreat}</span>
          </button>
        ) : (
          lockedSlot('treat')
        )}

          {/* CHAT */}
          {unlocked('chat') ? (
          <button
            onClick={() => {
              cydAudio.click();
              onOpenChat();
            }}
            className="w-full h-[40px] bg-blue-950/90 hover:bg-blue-900 active:bg-blue-700 border border-blue-500/80 rounded flex flex-col items-center justify-center text-[7px] text-blue-200 transition-transform active:scale-90"
            title="Send quick chat to friend"
          >
            <span className="text-[12px] leading-none">💬</span>
            <span className="mt-0.5 tracking-tighter">{t.btnChat}</span>
          </button>
        ) : (
          lockedSlot('chat')
        )}

          {/* CO-OP MAGIC */}
          {unlocked('dual_spell') ? (
          <button
            onClick={() => {
              cydAudio.click();
              onCastFriendMagic();
            }}
            className={`relative w-full h-[40px] border rounded flex flex-col items-center justify-center text-[7px] transition-transform active:scale-90 ${
              coopWaitingRole === 'partner_ready'
                ? 'bg-fuchsia-900/95 hover:bg-fuchsia-800 border-cyan-300 text-cyan-100 ring-2 ring-cyan-400 animate-pulse'
                : coopWaitingRole === 'initiator'
                ? 'bg-amber-900/90 hover:bg-amber-800 border-amber-400 text-amber-100 animate-pulse'
                : 'bg-indigo-950/90 hover:bg-indigo-900 active:bg-indigo-700 border-indigo-500/80 text-indigo-200'
            }`}
            title="Cast shared Co-op Magic blessing (MGC+)"
          >
            {coopWaitingRole && coopRemainingSec > 0 && (
              <span className={`absolute -top-1 -right-1 px-1 rounded text-[5px] font-bold border ${
                coopWaitingRole === 'partner_ready'
                  ? 'bg-cyan-400 text-slate-950 border-white'
                  : 'bg-amber-400 text-slate-950 border-amber-200'
              }`}>
                {coopRemainingSec}s
              </span>
            )}
            <span className="text-[12px] leading-none">🌟</span>
            <span className="mt-0.5 tracking-tighter">{t.btnMagicPlus}</span>
          </button>
        ) : (
          lockedSlot('dual_spell')
        )}

          {/* CO-OP QUEST / JOBS */}
          {unlocked('coop_quest') ? (
          <button
            onClick={() => {
              cydAudio.click();
              onStartQuest();
            }}
            className="w-full h-[40px] bg-emerald-950/90 hover:bg-emerald-900 active:bg-emerald-700 border border-emerald-500/80 rounded flex flex-col items-center justify-center text-[7px] text-emerald-200 transition-transform active:scale-90"
            title="Shared co-op quest"
          >
            <span className="text-[12px] leading-none">⚔️</span>
            <span className="mt-0.5 tracking-tighter">{t.btnQuest}</span>
          </button>
        ) : (
          lockedSlot('coop_quest')
        )}

          {/* TRADE */}
          {unlocked('trade') ? (
          <button
            onClick={() => {
              cydAudio.click();
              onOpenTrade();
            }}
            className={`relative w-full h-[40px] border rounded flex flex-col items-center justify-center text-[7px] transition-transform active:scale-90 ${
              pendingIncomingTradesCount > 0
                ? 'bg-amber-800/95 hover:bg-amber-700 border-amber-300 text-white ring-1 ring-amber-400 animate-pulse'
                : 'bg-amber-950/90 hover:bg-amber-900 active:bg-amber-700 border-amber-500/80 text-amber-200'
            }`}
            title="Trade items & accessories via escrow"
          >
            {pendingIncomingTradesCount > 0 && (
              <span className="absolute -top-1 -right-1 px-1 rounded-full bg-rose-500 text-white text-[5px] font-bold border border-white">
                {pendingIncomingTradesCount}
              </span>
            )}
            <span className="text-[12px] leading-none">🎁</span>
            <span className="mt-0.5 tracking-tighter">{t.btnTrade}</span>
          </button>
        ) : (
          lockedSlot('trade')
        )}
        </div>
      </div>


      {/* Bottom strip: running co-op quest, otherwise a hint what unlocks next */}
      {(questActive || nextUnlock) && (
        <div className="absolute left-[36px] right-[36px] bottom-0 h-[12px] z-20 bg-black/80 border-t border-slate-700/80 flex items-center justify-center px-1 text-[6px] leading-none whitespace-nowrap overflow-hidden">
          {questActive && coopQuest ? (
            <span className="text-amber-200 truncate">
              {questDef?.icon || '⚔️'} {language === 'de' ? questDef?.nameDe : questDef?.name} ·{' '}
              {language === 'de' ? 'Du' : 'You'} {questMe}/{coopQuest.targetPerPlayer} ·{' '}
              {language === 'de' ? 'Partner' : 'Partner'} {questOther}/{coopQuest.targetPerPlayer} ·{' '}
              {fmtTime(questSecondsLeft)}
            </span>
          ) : (
            nextUnlock && (
              <span className="text-slate-300 truncate">
                🔒 {t.unlockNextPrefix} Lv.{nextUnlock.level}:{' '}
                {nextUnlock.unlocks.map((u) => `${u.icon} ${language === 'de' ? u.nameDe : u.name}`).join(' · ')}
              </span>
            )
          )}
        </div>
      )}

      {/* Horizontal Feed Flyout Bar (Directly to the right of top-left FEED button) */}
      {feedMenuOpen && (
        <div className="absolute top-1 left-[39px] right-[39px] z-35 bg-slate-950/95 border border-emerald-500/80 rounded-lg p-1 shadow-2xl flex items-center gap-1 overflow-x-auto">
          {basicFood && onFeedBasic && (
            <button
              onClick={() => {
                cydAudio.munch();
                setFeedMenuOpen(false);
                onFeedBasic();
              }}
              title={`${language === 'de' ? basicFood.nameDe : basicFood.name} (+${basicFood.hungerGain} FD)`}
              className="shrink-0 h-[36px] min-w-[44px] px-1.5 rounded border flex flex-col items-center justify-center transition-transform active:scale-90 bg-slate-900 hover:bg-slate-800 border-slate-500 text-slate-100"
            >
              <div className="flex items-center gap-0.5 leading-none">
                <span className="text-[11px]">{basicFood.icon}</span>
                <span className="text-[6px] font-bold text-emerald-300">∞</span>
              </div>
              <div className="text-[5px] leading-none mt-0.5">+{basicFood.hungerGain}</div>
            </button>
          )}
          {availableFoods.length > 0 ? (
            availableFoods.map((food) => {
              const foodName = language === 'de' && food.name_de ? food.name_de : food.name;
              const hasRisk = (food.sickChance || 0) > 0;
              const hasSatiety = (food.satietyTicks || 0) > 0;
              return (
                <button
                  key={food.id}
                  onClick={() => {
                    cydAudio.munch();
                    setFeedMenuOpen(false);
                    onFeedItem?.(food.id);
                  }}
                  title={`${foodName} (+${food.hungerGain || 15} FD${hasSatiety ? `, ${food.satietyTicks}T` : ''}${hasRisk ? `, ${Math.round((food.sickChance || 0) * 100)}% Risk` : ''})`}
                  className={`shrink-0 h-[36px] min-w-[44px] px-1.5 rounded border flex flex-col items-center justify-center transition-transform active:scale-90 ${
                    hasRisk
                      ? 'bg-amber-950/90 hover:bg-amber-900 border-amber-500/80 text-amber-200'
                      : hasSatiety
                      ? 'bg-emerald-900/90 hover:bg-emerald-800 border-emerald-400/80 text-emerald-100'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-600 text-slate-100'
                  }`}
                >
                  <div className="flex items-center gap-0.5 leading-none">
                    <span className="text-[11px]">{food.icon}</span>
                    <span className="text-[6px] font-bold text-amber-300">x{food.quantity}</span>
                  </div>
                  <div className="text-[5px] leading-none mt-0.5 flex items-center gap-0.5">
                    <span>+{food.hungerGain || 12}</span>
                    {hasSatiety && <span className="text-emerald-300">🛡️{food.satietyTicks}</span>}
                    {hasRisk && <span className="text-rose-400">!</span>}
                  </div>
                </button>
              );
            })
          ) : unlocked('shop') ? (
            <button
              onClick={() => {
                cydAudio.click();
                setFeedMenuOpen(false);
                onOpenShop?.();
              }}
              className="flex-1 h-[36px] px-2 rounded bg-rose-950/90 hover:bg-rose-900 border border-rose-500/80 text-rose-200 text-[6px] flex items-center justify-center gap-1"
            >
              <span>🛒</span>
              <span>{t.feedMenuEmptyShop}</span>
            </button>
          ) : (
            <div className="flex-1" />
          )}
          <button
            onClick={() => {
              cydAudio.back();
              setFeedMenuOpen(false);
            }}
            className="shrink-0 w-[20px] h-[36px] rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 text-[7px] flex items-center justify-center"
            title="Close"
          >
            ✕
          </button>
        </div>
      )}

      {/* Horizontal Spell Flyout Bar (Directly to the right of Magic button) */}
      {spellMenuOpen && (
        <div className="absolute top-[127px] left-[39px] right-[39px] z-35 bg-slate-950/95 border border-purple-500/80 rounded-lg p-1 shadow-2xl flex items-center gap-1 overflow-x-auto">
          {availableSpells.length > 0 ? (
            availableSpells.map((spell) => {
              const spellName = language === 'de' && spell.name_de ? spell.name_de : spell.name;
              const canAfford = myPet.stats.mana >= spell.manaCost;
              const targetIcon = spell.target === 'friend' ? '🤝' : spell.target === 'both' ? '🌟' : '💫';
              return (
                <button
                  key={spell.id}
                  onClick={() => {
                    if (!canAfford) {
                      cydAudio.warning();
                      return;
                    }
                    cydAudio.magicCast();
                    setSpellMenuOpen(false);
                    onCastSpell?.(spell.id);
                  }}
                  disabled={!canAfford}
                  title={`${spellName} (${spell.manaCost} MP) - ${spell.effectDescription}${language === 'de' ? (spell.effectDescription_de ? ` / ${spell.effectDescription_de}` : '') : ''}`}
                  className={`shrink-0 h-[36px] min-w-[48px] px-2 rounded border flex flex-col items-center justify-center transition-transform active:scale-90 ${
                    !canAfford
                      ? 'bg-slate-800/90 border-slate-600 text-slate-500 cursor-not-allowed opacity-60'
                      : 'bg-purple-950/90 hover:bg-purple-900 border-purple-500/80 text-purple-100'
                  }`}
                >
                  <div className="flex items-center gap-0.5 leading-none">
                    <span className="text-[11px]">{spell.icon}</span>
                    <span className="text-[6px] font-bold text-amber-300">{targetIcon}</span>
                  </div>
                  <div className="text-[5px] leading-none mt-0.5 flex items-center gap-0.5">
                    <span className="text-cyan-300">{spell.manaCost} MP</span>
                    {spell.satietyTicks && <span className="text-emerald-300">🛡️{spell.satietyTicks}</span>}
                    {spell.curesSickness && <span className="text-rose-400">💊</span>}
                  </div>
                </button>
              );
            })
          ) : (
            <button
              onClick={() => {
                cydAudio.click();
                setSpellMenuOpen(false);
                onOpenRPG?.();
              }}
              className="flex-1 h-[36px] px-2 rounded bg-purple-950/90 hover:bg-purple-900 border border-purple-500/80 text-purple-200 text-[6px] flex items-center justify-center gap-1"
            >
              <span>📖</span>
              <span>{language === 'de' ? 'Keine Zauber gelernt! RPG → Magie' : 'No spells learned! RPG → Magic'}</span>
            </button>
          )}
          <button
            onClick={() => {
              cydAudio.back();
              setSpellMenuOpen(false);
            }}
            className="shrink-0 w-[20px] h-[36px] rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 text-[7px] flex items-center justify-center"
            title="Close"
          >
            ✕
          </button>
        </div>
      )}

      {/* Screen Overlay Notification Toast */}
      {activeNotification && (
        <div className="absolute top-2 left-10 right-10 z-40 bg-slate-900/95 text-amber-300 border border-amber-500 px-2 py-1 rounded text-center text-[7px] tracking-wide shadow-2xl animate-fade-in">
          {activeNotification}
        </div>
      )}
    </div>
  );
};
