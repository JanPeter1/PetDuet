import React, { useEffect, useRef, useState } from 'react';
import { BiomeType } from '../types/pet';
import { PetPixelSprite } from './PetPixelSprite';
import { BIOMES } from '../utils/petLogic';
import { cydAudio } from '../utils/audio';
import { translations, Language } from '../utils/i18n';

/**
 * First-start wizard for a 320x240 CYD screen (touch only, no hardware keyboard needed):
 *   1. name your pet (on-screen keyboard)
 *   2. pick a biome
 *   3. short egg intro -> game starts
 * Physical keyboard input also works in the simulator (window key listener).
 */

interface SetupWizardProps {
  language?: Language;
  initialBiome?: BiomeType;
  onComplete: (petName: string, biome: BiomeType) => void;
}

const MAX_NAME_LENGTH = 10;

const KEY_ROWS: Record<Language, string[]> = {
  de: ['QWERTZUIOP', 'ASDFGHJKL', 'YXCVBNM'],
  en: ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'],
};

const BIOME_ORDER: BiomeType[] = ['grassland', 'forest', 'water', 'desert'];
const BIOME_ICON: Record<BiomeType, string> = { desert: '🌵', grassland: '🌿', water: '🌊', forest: '🌲' };

type Step = 'name' | 'biome' | 'egg';

export const SetupWizard: React.FC<SetupWizardProps> = ({ language = 'en', initialBiome = 'grassland', onComplete }) => {
  const t = translations[language] || translations.en;
  const [step, setStep] = useState<Step>('name');
  const [name, setName] = useState('');
  const [biome, setBiome] = useState<BiomeType>(initialBiome);

  const biomeLabel: Record<BiomeType, string> = {
    desert: t.biomeDesert,
    grassland: t.biomeGrassland,
    water: t.biomeWater,
    forest: t.biomeForest,
  };
  const biomePerk: Record<BiomeType, string> = {
    desert: t.biomePerkDesert,
    grassland: t.biomePerkGrassland,
    water: t.biomePerkWater,
    forest: t.biomePerkForest,
  };

  const typeLetter = (letter: string) => {
    cydAudio.click();
    setName((prev) => (prev.length < MAX_NAME_LENGTH ? prev + letter : prev));
  };
  const deleteLetter = () => {
    cydAudio.click();
    setName((prev) => prev.slice(0, -1));
  };

  // Physical keyboard (simulator only). A window listener works without the screen having focus.
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (step !== 'name' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Backspace') {
      e.preventDefault();
      deleteLetter();
    } else if (e.key === 'Enter' && name.length > 0) {
      e.preventDefault();
      cydAudio.click();
      setStep('biome');
    } else if (/^[a-zA-Z]$/.test(e.key)) {
      e.preventDefault();
      typeLetter(e.key.toUpperCase());
    }
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const primaryBtn =
    'h-[26px] px-3 rounded border text-[8px] font-bold tracking-wide transition-transform active:scale-95';
  const enabledBtn = 'bg-emerald-700 hover:bg-emerald-600 border-emerald-300 text-white';
  const disabledBtn = 'bg-slate-800 border-slate-600 text-slate-500 cursor-not-allowed';
  const ghostBtn = 'bg-slate-800 hover:bg-slate-700 border-slate-500 text-slate-200';

  return (
    <div
      className="relative w-[320px] h-[240px] bg-slate-950 overflow-hidden select-none border-2 border-slate-800 font-pixel text-slate-100 flex flex-col"
      style={{ boxShadow: 'inset 0 0 12px rgba(0, 0, 0, 0.85)' }}
    >
      <div className="absolute inset-0 cyd-scanlines pointer-events-none z-30 opacity-40" />

      {/* Progress dots */}
      <div className="flex items-center justify-center gap-1.5 pt-2">
        {(['name', 'biome', 'egg'] as Step[]).map((s) => (
          <span
            key={s}
            className={`w-1.5 h-1.5 rounded-full ${s === step ? 'bg-amber-400' : 'bg-slate-700'}`}
          />
        ))}
      </div>

      {/* ------------------------------------------------------------------ */}
      {step === 'name' && (
        <div className="flex-1 flex flex-col items-center px-2 pt-1">
          <div className="text-[10px] font-bold text-amber-300 tracking-wide">{t.setupNameTitle}</div>
          <div className="mt-1.5 w-[200px] h-[28px] rounded border-2 border-emerald-500/80 bg-black/60 flex items-center justify-center text-[14px] tracking-[0.25em] text-white">
            {name || <span className="text-[7px] tracking-normal text-slate-500">{t.setupNameHint}</span>}
            {name && <span className="animate-pulse text-emerald-400">_</span>}
          </div>

          <div className="mt-2 flex flex-col items-center gap-[3px]">
            {KEY_ROWS[language].map((row, rowIndex) => (
              <div key={row} className="flex gap-[2px]">
                {row.split('').map((letter) => (
                  <button
                    key={letter}
                    onClick={() => typeLetter(letter)}
                    className="w-[29px] h-[27px] rounded border border-slate-600 bg-slate-800 hover:bg-slate-700 active:bg-emerald-700 text-[10px] font-bold text-slate-100 transition-transform active:scale-90"
                  >
                    {letter}
                  </button>
                ))}
                {rowIndex === 2 && (
                  <button
                    onClick={deleteLetter}
                    className="w-[44px] h-[27px] rounded border border-rose-500/80 bg-rose-950/90 hover:bg-rose-900 text-[7px] font-bold text-rose-200 active:scale-90"
                  >
                    ⌫ {t.setupDelete}
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="mt-auto pb-2">
            <button
              disabled={name.length === 0}
              onClick={() => {
                cydAudio.click();
                setStep('biome');
              }}
              className={`${primaryBtn} ${name.length > 0 ? enabledBtn : disabledBtn}`}
            >
              {t.setupNext} ▶
            </button>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {step === 'biome' && (
        <div className="flex-1 flex flex-col items-center px-3 pt-1">
          <div className="text-[10px] font-bold text-amber-300 tracking-wide">{t.setupBiomeTitle}</div>
          <div className="mt-2 grid grid-cols-2 gap-2 w-full">
            {BIOME_ORDER.map((b) => {
              const selected = biome === b;
              return (
                <button
                  key={b}
                  onClick={() => {
                    cydAudio.click();
                    setBiome(b);
                  }}
                  className={`h-[68px] rounded border-2 flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 ${
                    selected ? 'bg-slate-800 ring-2 ring-white/70' : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                  style={{ borderColor: BIOMES[b].primaryHex }}
                >
                  <span className="text-[20px] leading-none">{BIOME_ICON[b]}</span>
                  <span className="text-[9px] font-bold" style={{ color: BIOMES[b].primaryHex }}>
                    {biomeLabel[b]}
                  </span>
                  <span className="text-[6.5px] text-slate-300">{biomePerk[b]}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-auto pb-2 flex gap-2">
            <button
              onClick={() => {
                cydAudio.back();
                setStep('name');
              }}
              className={`${primaryBtn} ${ghostBtn}`}
            >
              ◀ {t.setupBack}
            </button>
            <button
              onClick={() => {
                cydAudio.click();
                setStep('egg');
              }}
              className={`${primaryBtn} ${enabledBtn}`}
            >
              {t.setupNext} ▶
            </button>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {step === 'egg' && (
        <div className="flex-1 flex flex-col items-center px-4 pt-1">
          <div className="text-[10px] font-bold text-amber-300 tracking-wide">{t.setupEggTitle}</div>
          <div className="text-[8px] text-slate-200 mt-0.5">
            {name} · <span style={{ color: BIOMES[biome].primaryHex }}>{biomeLabel[biome]}</span>
          </div>
          <div className="flex-1 flex items-center justify-center">
            <PetPixelSprite biome={biome} season="spring" phase="Egg" eggWarmth={35} equipped={{}} scale={1.3} />
          </div>
          <div className="text-[7.5px] text-center leading-snug text-slate-300 px-2">{t.setupEggText}</div>
          <div className="mt-2 pb-2 flex gap-2">
            <button
              onClick={() => {
                cydAudio.back();
                setStep('biome');
              }}
              className={`${primaryBtn} ${ghostBtn}`}
            >
              ◀ {t.setupBack}
            </button>
            <button
              onClick={() => {
                cydAudio.levelUp();
                onComplete(name.trim(), biome);
              }}
              className={`${primaryBtn} ${enabledBtn}`}
            >
              {t.setupStart}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
