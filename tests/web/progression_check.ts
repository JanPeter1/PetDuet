// Logic checks for src/engine/progression.ts against the shipped rules.json.
// Run: node tests/web/run_progression_check.mjs
import {
  parseProgression, setProgressionRules, getProgression, isFeatureUnlocked, getNextUnlock, getNewUnlocks,
  getEarlyXpForLevel, rollRandomEvent, getAvailableCoopQuests, startCoopQuest, recordCoopProgress,
  expireCoopQuest, applyEventStats,
} from '../../src/engine/progression';
import raw from '../../src/engine/config/rules.json?raw';

let failed = 0;
const check = (cond: boolean, name: string) => { if (!cond) failed++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}`); };

const p = getProgression();
check(p.unlocks.length === 17, '17 unlocks parsed');
check(p.events.list.length === 10 && p.coopQuests.list.length === 5, '10 events, 5 quests parsed');

// ladder
check(isFeatureUnlocked(1, 'feed') && isFeatureUnlocked(1, 'chat') && isFeatureUnlocked(1, 'pet'), 'Lv1: feed, chat, pet');
check(!isFeatureUnlocked(1, 'bath') && !isFeatureUnlocked(1, 'play') && !isFeatureUnlocked(1, 'shop'), 'Lv1: bath/play/shop locked');
check(isFeatureUnlocked(2, 'bath') && isFeatureUnlocked(2, 'daily_bonus') && !isFeatureUnlocked(2, 'play'), 'Lv2: bath + daily bonus');
check(isFeatureUnlocked(3, 'play') && isFeatureUnlocked(3, 'treat'), 'Lv3: play + treat');
check(isFeatureUnlocked(5, 'cook') && isFeatureUnlocked(5, 'shop') && !isFeatureUnlocked(5, 'magic'), 'Lv5: cook + shop, no magic');
check(isFeatureUnlocked(6, 'magic') && isFeatureUnlocked(6, 'coop_quest') && !isFeatureUnlocked(6, 'trade'), 'Lv6: magic + quest, no trade');
check(isFeatureUnlocked(10, 'dual_spell') && isFeatureUnlocked(10, 'evolution'), 'Lv10: dual spell + evolution');
check(isFeatureUnlocked(1, 'unknown_feature'), 'unknown feature counts as unlocked');
check(getNextUnlock(1)?.level === 2 && getNextUnlock(1)?.unlocks.length === 2, 'next unlock after Lv1 = Lv2 (2 features)');
check(getNextUnlock(10) === null, 'nothing after Lv10');
check(getNewUnlocks(1, 3).map(u => u.id).join() === 'bath,daily_bonus,play,treat', 'unlocks between Lv1 and Lv3');
check(getNewUnlocks(3, 3).length === 0, 'no unlocks when level unchanged');

// backwards compat: rules without progression lock nothing
setProgressionRules('{"version":"1.0.0"}');
check(isFeatureUnlocked(1, 'trade') && getNextUnlock(1) === null && getProgression().events.list.length === 0, 'old rules: nothing locked, no events');
setProgressionRules('not json at all');
check(isFeatureUnlocked(1, 'trade'), 'broken rules text: nothing locked');
setProgressionRules(raw);

// xp curve
check(getEarlyXpForLevel(1) === 60 && getEarlyXpForLevel(10) === 1000 && getEarlyXpForLevel(11) === null, 'early xp curve (Lv1=60, Lv10=1000, Lv11=formula)');

// events
const always = () => 0; // always passes chance check, picks first eligible
check(rollRandomEvent({ level: 1, partnerLevel: 1, rng: always }) === null, 'no events below enabled_from_level');
const e2 = rollRandomEvent({ level: 2, partnerLevel: 2, rng: always });
check(e2?.id === 'evt_butterfly', 'Lv2 can roll butterfly');
check(rollRandomEvent({ level: 2, partnerLevel: 2, rng: () => 0.99 }) === null, 'chance gate (rng 0.99 -> nothing)');
let sawCoop = false, sawHighEventAtLv2 = false;
for (let i = 0; i < 400; i++) {
  const r = Math.random;
  const e = rollRandomEvent({ level: 5, partnerLevel: 5, rng: r });
  if (e?.coop || (e && e.minLevel > 5)) sawHighEventAtLv2 = true;
}
check(!sawHighEventAtLv2, 'Lv5 never rolls coop or Lv6+ events (400 rolls)');
for (let i = 0; i < 2000; i++) { if (rollRandomEvent({ level: 8, partnerLevel: 8 })?.coop) sawCoop = true; }
check(sawCoop, 'Lv8 with Lv8 partner can roll coop events');
let coopWithLowPartner = false;
for (let i = 0; i < 2000; i++) { if (rollRandomEvent({ level: 8, partnerLevel: 3 })?.coop) coopWithLowPartner = true; }
check(!coopWithLowPartner, 'coop events need the partner to qualify too');
const st = applyEventStats({ happiness: 95, energy: 5, hunger: 50, hygiene: 10, mana: 50 }, { happiness: 20, hygiene: -30, mana: 10 });
check(st.happiness === 100 && st.hygiene === 0 && st.mana === 60 && st.energy === 5, 'event stats clamp to 0..100');

// coop quests
check(getAvailableCoopQuests(5, 9).length === 0, 'no quest below Lv6');
check(getAvailableCoopQuests(9, 5).length === 0, 'lower partner level blocks quests');
check(getAvailableCoopQuests(6, 6).length === 3 && getAvailableCoopQuests(7, 7).length === 5, 'Lv6 -> 3 quests, Lv7 -> 5 quests');

const def = getAvailableCoopQuests(6, 6).find(q => q.id === 'cq_picnic')!;
let q = startCoopQuest(def, 1_000);
check(q.status === 'active' && q.targetPerPlayer === 2 && q.expiresAt === 1_000 + 20 * 60_000, 'quest starts, 20 min limit');
let r = recordCoopProgress(q, 'DEV1', 'play', 2_000);
check(r.quest.progress.DEV1 === 0, 'wrong action type is ignored');
r = recordCoopProgress(q, 'DEV1', 'feed', 2_000); q = r.quest;
r = recordCoopProgress(q, 'DEV1', 'feed', 2_100); q = r.quest;
r = recordCoopProgress(q, 'DEV1', 'feed', 2_200); q = r.quest;
check(q.progress.DEV1 === 2 && q.status === 'active' && !r.completed, 'one player alone cannot finish (capped at target)');
r = recordCoopProgress(q, 'DEV2', 'feed', 2_300); q = r.quest;
check(!r.completed && q.progress.DEV2 === 1, 'partner at 1/2 -> not done');
r = recordCoopProgress(q, 'DEV2', 'feed', 2_400); q = r.quest;
check(r.completed && q.status === 'completed', 'both reached target -> completed exactly once');
r = recordCoopProgress(q, 'DEV2', 'feed', 2_500);
check(!r.completed && r.quest.status === 'completed', 'finished quest does not complete again');

let q2 = startCoopQuest(def, 0);
check(expireCoopQuest(q2, 20 * 60_000 - 1).status === 'active' && expireCoopQuest(q2, 20 * 60_000).status === 'expired', 'quest expires after the time limit');
const late = recordCoopProgress(q2, 'DEV1', 'feed', 21 * 60_000);
check(late.quest.status === 'expired' && late.quest.progress.DEV1 === 0, 'action after expiry does not count');

// rules sanity: every quest action type is supported, every event has bilingual text
check(p.coopQuests.list.every(x => ['feed', 'play', 'bath', 'send_treat', 'chat'].includes(x.actionType)), 'all quest goals use supported actions');
check(p.events.list.every(e => e.text && e.textDe && e.nameDe), 'all events bilingual');
check(p.unlocks.every(u => u.hint && u.hintDe && u.nameDe), 'all unlocks bilingual');

console.log(failed === 0 ? '\nALL OK' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
