import React, { useEffect, useState } from 'react';
import { Car, Check, Dices, Sparkles, User, X } from 'lucide-react';
import {
  randomizeAppearance,
  randomizeBioStats,
  randomizePersonality,
  randomizePlayerGoal,
  randomizePlayerStats,
} from '../sim/campusEngine';
import type {
  FashionStyle,
  GenderIdentity,
  HairStyle,
  HumanPlayerProfile,
  SexualOrientation,
} from '../sim/types';
import type { CampusThemeTokens } from '../theme';

interface PlayerSetupModalProps {
  open: boolean;
  mode?: 'create' | 'edit';
  initialProfile?: HumanPlayerProfile | null;
  userDisplayName: string | null;
  themeTokens: CampusThemeTokens;
  onCancel: () => void;
  onConfirm: (profile: HumanPlayerProfile) => void;
}

const SAMPLE_STUDENT_NAMES = [
  'Sondre Solvik',
  'Maren Eikrem',
  'Vebjørn Lervik',
  'Nanna Giske',
  'Sigurd Kibsgaard',
  'Ida Margrete Viken',
  'Trygve Hjelset',
  'Linnea Valderhaug',
];

const GENDERS: GenderIdentity[] = ['Woman', 'Man', 'Non-binary'];
const ORIENTATIONS: SexualOrientation[] = [
  'Straight',
  'Bisexual',
  'Gay',
  'Lesbian',
  'Pansexual',
  'Asexual',
];
const HAIR_STYLES: HairStyle[] = ['short', 'bob', 'long', 'ponytail', 'curly', 'beanie'];

const FASHION_LABELS: Record<FashionStyle, string> = {
  nordic_chic: 'Nordic Chic',
  sporty: 'Outdoor Sporty',
  cozy_knit: 'Cozy Knit',
  streetwear: 'Streetwear',
  arts_alt: 'Arts & Indie',
  classic_blazer: 'Classic Blazer',
};

export const PlayerSetupModal: React.FC<PlayerSetupModalProps> = ({
  open,
  mode = 'create',
  initialProfile = null,
  userDisplayName,
  themeTokens,
  onCancel,
  onConfirm,
}) => {
  const [name, setName] = useState('');
  const [gender, setGender] = useState<GenderIdentity | null>(null);
  const [stats, setStats] = useState(() => randomizePlayerStats('Non-binary'));

  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && initialProfile) {
      setName(initialProfile.name);
      setGender(initialProfile.gender);
      setStats({
        age: initialProfile.age,
        birthday: initialProfile.birthday,
        orientation: initialProfile.orientation,
        role: initialProfile.role,
        roleNo: initialProfile.roleNo,
        lifeGoalEn: initialProfile.lifeGoalEn,
        lifeGoalNo: initialProfile.lifeGoalNo,
        personality: { ...initialProfile.personality },
        appearance: { ...initialProfile.appearance },
      });
    } else if (mode === 'create') {
      setName('');
      setGender(null);
      setStats(randomizePlayerStats('Non-binary'));
    }
  }, [initialProfile, mode, open]);

  if (!open) return null;

  const trimmedName = name.trim();
  const canJoin = trimmedName.length >= 1 && gender !== null;

  const handleRandomizeName = () => {
    const pick =
      SAMPLE_STUDENT_NAMES[Math.floor(Math.random() * SAMPLE_STUDENT_NAMES.length)];
    setName(pick);
  };

  const handleRandomizeAllStats = () => {
    setStats(randomizePlayerStats(gender || 'Non-binary'));
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canJoin || !gender) return;
    const playerId =
      mode === 'edit' && initialProfile
        ? initialProfile.playerId
        : `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    onConfirm({
      playerId,
      name: trimmedName.slice(0, 48),
      gender,
      outfitId: mode === 'edit' && initialProfile ? initialProfile.outfitId : undefined,
      ...stats,
      role: stats.role.trim() || 'Campus Student',
      roleNo: stats.roleNo.trim() || stats.role.trim() || 'NTNU-student',
      lifeGoalEn: stats.lifeGoalEn.trim() || 'Explore NTNU Ålesund',
      lifeGoalNo: stats.lifeGoalNo.trim() || stats.lifeGoalEn.trim() || 'Utforske NTNU Ålesund',
      birthday: stats.birthday.trim() || 'May 17, 2004',
    });
  };

  const { appearance, personality } = stats;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="player-setup-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-3 pointer-events-auto"
    >
      <form
        onSubmit={handleConfirm}
        className={`w-full max-w-[580px] max-h-[90vh] overflow-y-auto rounded-3xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} p-4 sm:p-5 space-y-4`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="player-setup-title" className="font-display text-lg sm:text-xl font-bold leading-tight">
                {mode === 'edit' ? 'Edit Campus Character' : 'Create Your Campus Character'}
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${themeTokens.surfaceAlt} ${themeTokens.border}`}
              >
                <User className="w-3 h-3" />
                {userDisplayName ? userDisplayName : 'Guest Player'}
              </span>
            </div>
            <p className={`text-xs font-semibold ${themeTokens.inkMuted} mt-0.5`}>
              {mode === 'edit'
                ? 'Customize any trait, outfit color, goal, or personality anytime.'
                : 'Customize every field or roll the dice — you will arrive by car at Ankeret Plaza!'}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel character setup"
            className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer shrink-0`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Top Preview + Required Name & Gender */}
        <div className={`grid grid-cols-1 sm:grid-cols-[124px_1fr] gap-3 rounded-2xl ${themeTokens.surfaceAlt} ${themeTokens.border} p-3`}>
          {/* Live SVG Character Preview */}
          <div className="flex flex-col items-center justify-center gap-1.5">
            <div className={`w-24 h-28 rounded-2xl ${themeTokens.surface} ${themeTokens.border} flex items-center justify-center relative overflow-hidden`}>
              <svg viewBox="0 0 100 120" className="w-20 h-24" aria-hidden="true">
                <ellipse cx="50" cy="112" rx="22" ry="5" fill="rgba(0,0,0,0.16)" />
                {appearance.hasBackpack && (
                  <rect x="27" y="54" width="46" height="24" rx="7" fill={appearance.accentColor} opacity="0.9" />
                )}
                {appearance.hasSkirt ? (
                  <>
                    <path d="M36 78 L64 78 L69 96 L31 96 Z" fill={appearance.pantsColor} />
                    <rect x="40" y="95" width="7" height="14" rx="3" fill={appearance.skinColor} />
                    <rect x="53" y="95" width="7" height="14" rx="3" fill={appearance.skinColor} />
                  </>
                ) : (
                  <>
                    <rect x="38" y="76" width="10" height="33" rx="4" fill={appearance.pantsColor} />
                    <rect x="52" y="76" width="10" height="33" rx="4" fill={appearance.pantsColor} />
                  </>
                )}
                <rect x="33" y="47" width="34" height="33" rx="10" fill={appearance.jacketColor} />
                <rect x="24" y="49" width="9" height="24" rx="4.5" fill={appearance.jacketColor} />
                <rect x="67" y="49" width="9" height="24" rx="4.5" fill={appearance.jacketColor} />
                {appearance.hasScarf && (
                  <path d="M37 46 Q50 53 63 46 L61 54 Q50 59 39 54 Z" fill={appearance.accentColor} />
                )}
                {(appearance.hairStyle === 'long' || appearance.hairStyle === 'bob') && (
                  <rect
                    x="32"
                    y="16"
                    width="36"
                    height={appearance.hairStyle === 'long' ? 36 : 24}
                    rx="14"
                    fill={appearance.hairColor}
                  />
                )}
                <circle cx="50" cy="30" r="15" fill={appearance.skinColor} />
                <circle cx="45" cy="31" r="1.7" fill="#1e293b" />
                <circle cx="55" cy="31" r="1.7" fill="#1e293b" />
                <path d="M46 36 Q50 39 54 36" stroke="#1e293b" strokeWidth="1.5" fill="none" strokeLinecap="round" />
                {appearance.hasBeanie ? (
                  <>
                    <path d="M35 26 Q50 8 65 26 Z" fill={appearance.accentColor} />
                    <circle cx="50" cy="12" r="4" fill={appearance.accentColor} />
                  </>
                ) : (
                  <path
                    d="M35 27 Q38 12 50 13 Q62 12 65 27 Q57 20 50 22 Q43 20 35 27 Z"
                    fill={appearance.hairColor}
                  />
                )}
              </svg>
            </div>
            <span className={`text-[10px] font-extrabold ${themeTokens.inkMuted}`}>
              {FASHION_LABELS[appearance.fashionStyle]}
            </span>
          </div>

          {/* Required Fields: Name + Gender */}
          <div className="space-y-3">
            <div>
              <label htmlFor="player-name-input" className="flex items-center justify-between text-xs font-extrabold mb-1">
                <span>
                  Name <span className="text-rose-600">*</span>
                </span>
                <span className={`text-[10px] font-bold ${themeTokens.inkMuted}`}>Required</span>
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="player-name-input"
                  type="text"
                  maxLength={48}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your student name..."
                  autoFocus
                  className={`flex-1 min-w-0 px-3 py-1.5 rounded-xl ${themeTokens.surface} ${themeTokens.border} text-xs font-bold focus:outline-none focus:ring-2 focus:ring-amber-500/40`}
                />
                <button
                  type="button"
                  onClick={handleRandomizeName}
                  title="Pick a random Norwegian name"
                  aria-label="Randomize name"
                  className={`p-1.5 rounded-xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer shrink-0`}
                >
                  <Dices className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-extrabold mb-1">
                <span>
                  Gender <span className="text-rose-600">*</span>
                </span>
                <span className={`text-[10px] font-bold ${themeTokens.inkMuted}`}>
                  {gender ? gender : 'Choose one'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Select gender">
                {GENDERS.map((g) => {
                  const selected = gender === g;
                  return (
                    <button
                      key={g}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setGender(g)}
                      className={`py-1.5 px-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                        selected
                          ? themeTokens.accentPrimary
                          : `${themeTokens.surface} ${themeTokens.border} ${themeTokens.surfaceHover}`
                      }`}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Randomize All Stats Bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-extrabold">
            <Sparkles className={`w-3.5 h-3.5 ${themeTokens.accentPrimaryText}`} />
            <span>Custom & Randomizable Details</span>
          </div>
          <button
            type="button"
            onClick={handleRandomizeAllStats}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-extrabold ${themeTokens.accentSecondary} cursor-pointer hover:brightness-105 active:translate-y-[1px] transition-all`}
          >
            <Dices className="w-3.5 h-3.5" />
            <span>Randomize All Stats</span>
          </button>
        </div>

        {/* Editable Stat Sections */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          {/* Bio & Orientation */}
          <div className={`rounded-2xl ${themeTokens.surfaceAlt} ${themeTokens.border} p-2.5 space-y-2`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-extrabold ${themeTokens.accentPrimaryText}`}>
                Bio & Orientation
              </span>
              <button
                type="button"
                onClick={() => setStats((s) => ({ ...s, ...randomizeBioStats() }))}
                aria-label="Randomize bio and orientation"
                className={`p-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
              >
                <Dices className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-[72px_1fr] gap-1.5">
              <label className="space-y-0.5">
                <span className={`text-[10px] font-bold ${themeTokens.inkMuted}`}>Age</span>
                <input
                  type="number"
                  min={18}
                  max={99}
                  value={stats.age}
                  onChange={(e) =>
                    setStats((s) => ({
                      ...s,
                      age: Math.max(18, Math.min(99, Number(e.target.value) || 21)),
                    }))
                  }
                  className={`w-full px-2 py-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} text-xs font-bold`}
                />
              </label>
              <label className="space-y-0.5">
                <span className={`text-[10px] font-bold ${themeTokens.inkMuted}`}>Orientation</span>
                <select
                  value={stats.orientation}
                  onChange={(e) =>
                    setStats((s) => ({
                      ...s,
                      orientation: e.target.value as SexualOrientation,
                    }))
                  }
                  className={`w-full px-2 py-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} text-xs font-bold`}
                >
                  {ORIENTATIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-0.5">
              <span className={`text-[10px] font-bold ${themeTokens.inkMuted}`}>Birthday</span>
              <input
                type="text"
                maxLength={32}
                value={stats.birthday}
                onChange={(e) => setStats((s) => ({ ...s, birthday: e.target.value }))}
                className={`w-full px-2 py-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} text-xs font-bold`}
              />
            </label>
          </div>

          {/* Role & Life Goal */}
          <div className={`rounded-2xl ${themeTokens.surfaceAlt} ${themeTokens.border} p-2.5 space-y-2`}>
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-extrabold ${themeTokens.accentSecondaryText}`}>
                Role & Life Goal
              </span>
              <button
                type="button"
                onClick={() => setStats((s) => ({ ...s, ...randomizePlayerGoal() }))}
                aria-label="Randomize role and life goal"
                className={`p-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
              >
                <Dices className="w-3.5 h-3.5" />
              </button>
            </div>
            <label className="block space-y-0.5">
              <span className={`text-[10px] font-bold ${themeTokens.inkMuted}`}>Campus Role</span>
              <input
                type="text"
                maxLength={60}
                value={stats.role}
                onChange={(e) =>
                  setStats((s) => ({ ...s, role: e.target.value, roleNo: e.target.value }))
                }
                className={`w-full px-2 py-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} text-xs font-bold`}
              />
            </label>
            <label className="block space-y-0.5">
              <span className={`text-[10px] font-bold ${themeTokens.inkMuted}`}>Life Goal</span>
              <input
                type="text"
                maxLength={120}
                value={stats.lifeGoalEn}
                onChange={(e) =>
                  setStats((s) => ({
                    ...s,
                    lifeGoalEn: e.target.value,
                    lifeGoalNo: e.target.value,
                  }))
                }
                className={`w-full px-2 py-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} text-xs font-bold`}
              />
            </label>
          </div>

          {/* Personality Sliders */}
          <div className={`rounded-2xl ${themeTokens.surfaceAlt} ${themeTokens.border} p-2.5 space-y-1.5`}>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-emerald-700">Personality</span>
              <button
                type="button"
                onClick={() => setStats((s) => ({ ...s, personality: randomizePersonality() }))}
                aria-label="Randomize personality"
                className={`p-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
              >
                <Dices className="w-3.5 h-3.5" />
              </button>
            </div>
            {(
              [
                ['extraversion', 'Social'],
                ['conscientiousness', 'Focus'],
                ['curiosity', 'Curious'],
                ['spontaneity', 'Spontaneous'],
                ['dramaProneness', 'Drama'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center justify-between gap-2 text-[11px] font-bold">
                <span className={`${themeTokens.inkMuted} w-20 shrink-0`}>{label}</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(personality[key] * 100)}
                  onChange={(e) =>
                    setStats((s) => ({
                      ...s,
                      personality: {
                        ...s.personality,
                        [key]: Number(e.target.value) / 100,
                      },
                    }))
                  }
                  className="flex-1 accent-amber-500 h-1.5"
                />
                <span className="w-8 text-right tabular-nums">{Math.round(personality[key] * 100)}%</span>
              </label>
            ))}
          </div>

          {/* Style, Hair & Outfit Colors */}
          <div className={`rounded-2xl ${themeTokens.surfaceAlt} ${themeTokens.border} p-2.5 space-y-2`}>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-rose-700">Style & Outfit</span>
              <button
                type="button"
                onClick={() =>
                  setStats((s) => ({
                    ...s,
                    appearance: randomizeAppearance(gender || 'Non-binary'),
                  }))
                }
                aria-label="Randomize outfit and appearance"
                className={`p-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
              >
                <Dices className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <select
                aria-label="Fashion style"
                value={appearance.fashionStyle}
                onChange={(e) =>
                  setStats((s) => ({
                    ...s,
                    appearance: {
                      ...s.appearance,
                      fashionStyle: e.target.value as FashionStyle,
                    },
                  }))
                }
                className={`px-2 py-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} text-[11px] font-bold`}
              >
                {(Object.keys(FASHION_LABELS) as FashionStyle[]).map((fs) => (
                  <option key={fs} value={fs}>
                    {FASHION_LABELS[fs]}
                  </option>
                ))}
              </select>
              <select
                aria-label="Hair style"
                value={appearance.hairStyle}
                onChange={(e) =>
                  setStats((s) => ({
                    ...s,
                    appearance: {
                      ...s.appearance,
                      hairStyle: e.target.value as HairStyle,
                    },
                  }))
                }
                className={`px-2 py-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} text-[11px] font-bold capitalize`}
              >
                {HAIR_STYLES.map((hs) => (
                  <option key={hs} value={hs}>
                    {hs}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              {(
                [
                  ['jacketColor', 'Coat'],
                  ['pantsColor', 'Pants'],
                  ['accentColor', 'Accent'],
                  ['hairColor', 'Hair'],
                  ['skinColor', 'Skin'],
                ] as const
              ).map(([cKey, cLabel]) => (
                <label key={cKey} className="flex flex-col items-center gap-0.5 text-[9px] font-bold">
                  <input
                    type="color"
                    aria-label={`${cLabel} color`}
                    value={appearance[cKey]}
                    onChange={(e) =>
                      setStats((s) => ({
                        ...s,
                        appearance: { ...s.appearance, [cKey]: e.target.value },
                      }))
                    }
                    className="w-7 h-6 rounded-md cursor-pointer border border-black/15 bg-transparent p-0"
                  />
                  <span className={themeTokens.inkMuted}>{cLabel}</span>
                </label>
              ))}
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  ['hasBackpack', 'Pack'],
                  ['hasBeanie', 'Beanie'],
                  ['hasScarf', 'Scarf'],
                  ['hasSkirt', 'Skirt'],
                ] as const
              ).map(([bKey, bLabel]) => {
                const active = appearance[bKey];
                return (
                  <button
                    key={bKey}
                    type="button"
                    onClick={() =>
                      setStats((s) => ({
                        ...s,
                        appearance: { ...s.appearance, [bKey]: !active },
                      }))
                    }
                    className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold cursor-pointer ${
                      active
                        ? themeTokens.accentSecondary
                        : `${themeTokens.surface} ${themeTokens.border}`
                    }`}
                  >
                    {active ? `✓ ${bLabel}` : bLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer Submit */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-current/10">
          <span className={`text-[11px] font-bold ${themeTokens.inkMuted}`}>
            {!canJoin
              ? 'Enter a name & pick a gender to continue'
              : mode === 'edit'
                ? 'Updates apply immediately on campus!'
                : 'Ready for drop-off at Ankeret Plaza!'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canJoin}
              className={`flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-extrabold transition-all ${
                canJoin
                  ? `${themeTokens.accentPrimary} cursor-pointer hover:brightness-105 active:translate-y-[1px]`
                  : 'bg-black/10 text-black/40 border border-black/10 cursor-not-allowed'
              }`}
            >
              {mode === 'edit' ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Character</span>
                </>
              ) : (
                <>
                  <Car className="w-3.5 h-3.5" />
                  <span>Arrive by Car</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
