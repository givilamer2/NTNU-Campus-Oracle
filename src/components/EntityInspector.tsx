import React, { useState } from 'react';
import {
  Bike,
  Building2,
  Bus,
  Cake,
  Car,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  Eye,
  Heart,
  MapPin,
  Minimize2,
  Move,
  Shirt,
  Sparkles,
  Trash2,
  User,
  Users,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { GOD_SPARK_PRESETS } from '../sim/bilingualBrain';
import { isEntityDeletable, isEntityMovable } from '../sim/campusEngine';
import {
  MOOD_TRANSLATIONS,
  type FashionStyle,
  type MoodType,
  type NpcActivityState,
  type SelectedEntityRef,
  type SimulationState,
} from '../sim/types';
import type { CampusThemeTokens } from '../theme';

interface EntityInspectorProps {
  sim: SimulationState;
  selectedRef: SelectedEntityRef;
  followSelected: boolean;
  onToggleFollow: () => void;
  firstPersonMode: boolean;
  onToggleFirstPerson: () => void;
  minimized: boolean;
  onToggleMinimize: () => void;
  onSelectEntity: (ref: SelectedEntityRef) => void;
  onDeleteEntity: (ref: SelectedEntityRef) => void;
  onSparkThought: (npcId: string, textNo: string, textEn: string, mood?: MoodType) => void;
  onClose: () => void;
  themeTokens: CampusThemeTokens;
}

const FASHION_LABELS: Record<FashionStyle, string> = {
  nordic_chic: 'Nordic Chic',
  sporty: 'Outdoor Sporty',
  cozy_knit: 'Cozy Knit',
  streetwear: 'Streetwear',
  arts_alt: 'Arts & Indie',
  classic_blazer: 'Classic Blazer',
};

const MOOD_LIST: MoodType[] = [
  'Lykkelig',
  'Kaffetørst',
  'Inspirert',
  'Koselig',
  'Forelsket',
  'Yr',
  'Stressa',
  'Grumpy',
];

function describeActivity(state: NpcActivityState, insideLabel?: string | null): string {
  switch (state) {
    case 'inside_building':
      return insideLabel ? `Inside ${insideLabel}` : 'Inside Building';
    case 'driving_car':
      return 'Driving Campus Car';
    case 'riding_bike':
      return 'Cycling Campus Loop';
    case 'riding_bus':
      return 'Aboard 30-Seat Bus';
    case 'using_vending':
      return 'At Vending Machine';
    case 'coffee':
      return 'Grabbing Coffee';
    case 'studying':
      return 'Studying';
    case 'socializing':
      return 'Chatting Outdoors';
    case 'admiring_fjord':
      return 'Watching Borgundfjorden';
    case 'resting_bench':
      return 'Relaxing on Bench';
    case 'waiting_bus':
      return 'Waiting at Bus Stop';
    case 'exploring_entity':
      return 'Exploring Campus';
    default:
      return 'Strolling Campus';
  }
}

const MeterRow: React.FC<{
  label: string;
  value: number;
  color: string;
  themeTokens: CampusThemeTokens;
}> = ({ label, value, color, themeTokens }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px] font-bold">
      <span className={themeTokens.inkMuted}>{label}</span>
      <span className="font-mono-tabular">{Math.round(value)}%</span>
    </div>
    <div className={`h-2 w-full rounded-lg ${themeTokens.surfaceAlt} ${themeTokens.border} overflow-hidden`}>
      <div
        className="h-full rounded-md transition-all duration-300"
        style={{ width: `${Math.max(5, Math.min(100, value))}%`, backgroundColor: color }}
      />
    </div>
  </div>
);

export const EntityInspector: React.FC<EntityInspectorProps> = ({
  sim,
  selectedRef,
  followSelected,
  onToggleFollow,
  firstPersonMode,
  onToggleFirstPerson,
  minimized,
  onToggleMinimize,
  onSelectEntity,
  onDeleteEntity,
  onSparkThought,
  onClose,
  themeTokens,
}) => {
  const [npcTab, setNpcTab] = useState<'overview' | 'stats' | 'social'>('overview');
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [sparkOpen, setSparkOpen] = useState(false);
  const [sparkText, setSparkText] = useState('');
  const [sparkMood, setSparkMood] = useState<MoodType | ''>('');

  if (!selectedRef) return null;
  const movable = isEntityMovable(selectedRef, sim.hitboxes);
  const deletable = isEntityDeletable(selectedRef, sim.hitboxes);

  // Compact Follow / FPV Chip when card is minimized
  if (minimized) {
    let targetLabel = 'Selection';
    let canFpv = false;
    if (selectedRef.type === 'npc') {
      const npc = sim.npcs.find((n) => n.id === selectedRef.id);
      if (!npc) return null;
      targetLabel = npc.name;
      canFpv = true;
    } else if (selectedRef.type === 'player') {
      const pl = sim.players.find((p) => p.playerId === selectedRef.id);
      if (!pl) return null;
      targetLabel = `★ ${pl.name}`;
      canFpv = true;
    } else if (selectedRef.type === 'bus') {
      const bus = sim.buses.find((b) => b.id === selectedRef.id);
      if (!bus) return null;
      targetLabel = bus.lineName;
      canFpv = true;
    } else if (selectedRef.type === 'car') {
      const car = sim.cars.find((c) => c.id === selectedRef.id);
      if (!car) return null;
      targetLabel = car.loopType === 'coastal' ? 'Coastal Car' : 'Campus Car';
      canFpv = true;
    } else if (selectedRef.type === 'bike') {
      const bike = sim.bikes.find((b) => b.id === selectedRef.id);
      if (!bike) return null;
      const rider = bike.riderId ? sim.npcs.find((n) => n.id === bike.riderId) : null;
      targetLabel = rider ? `${rider.name.split(' ')[0]}'s Bike` : 'Campus Bicycle';
      canFpv = true;
    } else {
      const hb = sim.hitboxes.find((h) => h.id === selectedRef.id);
      if (!hb) return null;
      targetLabel = hb.label;
    }

    return (
      <div
        role="status"
        aria-label={`Following ${targetLabel}`}
        className={`fixed top-16 right-3 z-20 pointer-events-auto flex items-center gap-1.5 rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} px-2.5 py-1.5 max-w-[92vw]`}
      >
        <Crosshair className={`w-3.5 h-3.5 shrink-0 ${themeTokens.accentPrimaryText}`} />
        <span className="text-xs font-extrabold truncate max-w-[140px]">{targetLabel}</span>

        {canFpv && (
          <button
            type="button"
            onClick={onToggleFirstPerson}
            aria-pressed={firstPersonMode}
            className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-extrabold cursor-pointer whitespace-nowrap ${
              firstPersonMode
                ? themeTokens.accentSecondary
                : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
            }`}
          >
            <Video className="w-3 h-3" />
            <span>{firstPersonMode ? 'Iso' : '1st POV'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleMinimize}
          aria-label="Expand details card"
          className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-extrabold ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer whitespace-nowrap`}
        >
          <Eye className="w-3 h-3" />
          <span>Card</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Stop following and clear selection"
          className={`p-1 rounded-lg ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  // Human / AI-Takeover Player Card
  if (selectedRef.type === 'player') {
    const pl = sim.players.find((p) => p.playerId === selectedRef.id);
    if (!pl) return null;

    return (
      <aside
        aria-label={`Player inspector for ${pl.name}`}
        className={`fixed top-16 right-3 z-20 w-[320px] max-w-[92vw] max-h-[calc(100vh-170px)] overflow-y-auto rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} p-4 space-y-3 pointer-events-auto`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <User className="w-4 h-4 text-cyan-700 mt-1 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold leading-snug truncate">★ {pl.name}</h2>
              <p className={`text-xs font-extrabold ${pl.isHumanControlled ? 'text-cyan-700' : themeTokens.accentPrimaryText}`}>
                {pl.isHumanControlled ? 'Human Controlled' : 'AI Takeover Roaming'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleMinimize}
              aria-label="Hide card while following"
              className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close player inspector"
              className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 border-y border-current/10 py-2">
          <button
            type="button"
            onClick={onToggleFollow}
            className={`flex-1 flex items-center justify-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold cursor-pointer ${
              followSelected
                ? themeTokens.accentPrimary
                : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>{followSelected ? 'Following' : 'Follow'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleFirstPerson}
            aria-pressed={firstPersonMode}
            className={`flex-1 flex items-center justify-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold cursor-pointer ${
              firstPersonMode
                ? themeTokens.accentSecondary
                : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>{firstPersonMode ? 'Exit 1st' : '1st POV'}</span>
          </button>
        </div>

        {pl.chatMessage && (
          <div className="rounded-xl bg-cyan-50/90 border border-cyan-500/40 p-2.5 text-xs">
            <div className="text-[10px] font-extrabold text-cyan-800">Latest Chat</div>
            <p className="font-bold text-slate-900 mt-0.5">“{pl.chatMessage}”</p>
          </div>
        )}

        <div className={`rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} p-2.5 space-y-1.5 text-xs`}>
          <div className="font-bold">
            {pl.role} · {pl.age} yrs
          </div>
          <div className={`text-[11px] font-semibold ${themeTokens.inkMuted}`}>
            {pl.gender} · {pl.orientation} · Born {pl.birthday}
          </div>
          <div className="pt-1 border-t border-current/10">
            <div className={`text-[10px] font-extrabold ${themeTokens.accentSecondaryText}`}>Life Goal</div>
            <div className="font-bold text-[11px]">{pl.lifeGoalEn}</div>
          </div>
        </div>
      </aside>
    );
  }

  if (selectedRef.type === 'npc') {
    const npc = sim.npcs.find((n) => n.id === selectedRef.id);
    if (!npc) return null;
    const moodInfo = MOOD_TRANSLATIONS[npc.mood];
    const relList = Object.values(npc.relationships).sort((a, b) => b.affinity - a.affinity);
    const insideHb = npc.insideBuildingId
      ? sim.hitboxes.find((h) => h.id === npc.insideBuildingId)
      : null;

    const handleSubmitSpark = (e: React.FormEvent) => {
      e.preventDefault();
      const text = sparkText.trim();
      if (!text && !sparkMood) return;
      const chosenMood = sparkMood || undefined;
      const fallbackText = chosenMood
        ? `Plutselig ${MOOD_TRANSLATIONS[chosenMood].en.toLowerCase()}!`
        : text;
      const fallbackEn = chosenMood
        ? `Suddenly feeling ${MOOD_TRANSLATIONS[chosenMood].en.toLowerCase()}!`
        : text;
      onSparkThought(
        npc.id,
        text || fallbackText,
        text || fallbackEn,
        chosenMood,
      );
      setSparkText('');
    };

    return (
      <aside
        aria-label={`Citizen inspector for ${npc.name}`}
        className={`fixed top-16 right-3 z-20 w-[336px] max-w-[92vw] max-h-[calc(100vh-170px)] overflow-y-auto rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} p-3.5 space-y-2.5 pointer-events-auto`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold leading-tight truncate">{npc.name}</h2>
            <p className={`text-xs font-bold ${themeTokens.inkMuted} mt-0.5`}>
              {npc.role} · {npc.age} yrs · {describeActivity(npc.state, insideHb?.label)}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {deletable && (
              <button
                type="button"
                onClick={() => onDeleteEntity(selectedRef)}
                aria-label={`Delete ${npc.name}`}
                title="Delete from campus"
                className={`p-1.5 rounded-xl ${themeTokens.accentDanger} cursor-pointer hover:brightness-105`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleMinimize}
              aria-label="Hide card while following"
              title="Hide card (keep following)"
              className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close citizen inspector"
              className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Mood + Camera Controls (Follow & First Person POV) */}
        <div className="flex items-center justify-between gap-1.5 border-y border-current/10 py-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-xs font-extrabold">
            <span
              className={`w-2.5 h-2.5 ${moodInfo.shape === 'devil' ? 'rounded-full' : 'rotate-45'} border border-black/25 shrink-0`}
              style={{ backgroundColor: moodInfo.color }}
              aria-hidden="true"
            />
            <span>
              {moodInfo.emoji} {npc.mood} ({moodInfo.en})
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleFollow}
              className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold cursor-pointer transition-all whitespace-nowrap ${
                followSelected
                  ? themeTokens.accentPrimary
                  : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
              }`}
            >
              <Crosshair className="w-3 h-3" />
              <span>{followSelected ? 'Following' : 'Follow'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleFirstPerson}
              aria-pressed={firstPersonMode}
              className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold cursor-pointer transition-all whitespace-nowrap ${
                firstPersonMode
                  ? themeTokens.accentSecondary
                  : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
              }`}
            >
              <Video className="w-3 h-3" />
              <span>{firstPersonMode ? 'Exit 1st' : '1st POV'}</span>
            </button>
          </div>
        </div>

        {/* Organized Tabs: Overview | Stats | Social */}
        <div
          role="tablist"
          aria-label="Citizen info sections"
          className={`grid grid-cols-3 gap-1 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} p-0.5`}
        >
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'stats', label: 'Needs & Traits' },
              { id: 'social', label: `Social (${relList.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={npcTab === t.id}
              onClick={() => setNpcTab(t.id)}
              className={`py-1 px-2 rounded-lg text-[11px] font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                npcTab === t.id
                  ? themeTokens.accentPrimary
                  : `border border-transparent ${themeTokens.inkMuted} ${themeTokens.surfaceHover}`
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {npcTab === 'overview' && (
          <div className="space-y-2.5">
            {/* Romance Status */}
            <div className={`flex items-center justify-between gap-2 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} px-2.5 py-1.5 text-xs`}>
              <span className="inline-flex items-center gap-1.5 font-extrabold">
                <Heart
                  className={`w-3.5 h-3.5 ${
                    npc.relationshipStatus === 'Single'
                      ? themeTokens.inkMuted
                      : 'fill-current text-rose-600'
                  }`}
                />
                <span>{npc.relationshipStatus}</span>
              </span>
              {npc.partnerId && npc.partnerName ? (
                <button
                  type="button"
                  onClick={() => onSelectEntity({ type: 'npc', id: npc.partnerId! })}
                  className={`text-[11px] font-extrabold ${themeTokens.accentPrimaryText} hover:underline cursor-pointer truncate max-w-[175px]`}
                >
                  💛 {npc.partnerName}
                </button>
              ) : (
                <span className={`text-[11px] font-semibold ${themeTokens.inkMuted}`}>Single</span>
              )}
            </div>

            {/* Bilingual Thought & Current Plan */}
            <div className={`rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} p-2.5`}>
              <div className={`text-[11px] font-extrabold ${themeTokens.accentPrimaryText}`}>
                {npc.speechNo ? 'Saying Now' : 'Thinking'}
              </div>
              <p className="text-xs font-extrabold mt-0.5">“{npc.speechNo || npc.thoughtNo}”</p>
              <p className={`text-[11px] font-semibold ${themeTokens.inkMuted} italic mt-0.5`}>
                “{npc.speechEn || npc.thoughtEn}”
              </p>
            </div>

            <div>
              <div className={`text-[11px] font-extrabold ${themeTokens.accentSecondaryText}`}>
                Current Plan
              </div>
              <p className="text-xs font-bold mt-0.5">{npc.currentWillNo}</p>
              <p className={`text-[11px] font-semibold ${themeTokens.inkMuted} italic`}>
                {npc.currentWillEn}
              </p>
            </div>

            {/* God Mode: Spark Thought into NPC's Head */}
            <div className={`rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} p-2 space-y-2`}>
              <button
                type="button"
                onClick={() => setSparkOpen((o) => !o)}
                aria-expanded={sparkOpen}
                className="w-full flex items-center justify-between text-[11px] font-extrabold cursor-pointer"
              >
                <span className={`inline-flex items-center gap-1 ${themeTokens.accentPrimaryText}`}>
                  <Zap className="w-3.5 h-3.5" />
                  <span>Spark Thought (God Mode)</span>
                </span>
                {sparkOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {sparkOpen && (
                <form onSubmit={handleSubmitSpark} className="space-y-2 pt-1 border-t border-current/10">
                  <div className="flex flex-wrap gap-1">
                    {GOD_SPARK_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onSparkThought(npc.id, preset.no, preset.en, preset.mood)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${themeTokens.surface} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 flex-wrap">
                    <span className={`text-[10px] font-bold ${themeTokens.inkMuted}`}>Mood:</span>
                    {MOOD_LIST.map((m) => {
                      const info = MOOD_TRANSLATIONS[m];
                      const active = sparkMood === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setSparkMood((curr) => (curr === m ? '' : m))}
                          title={info.en}
                          className={`px-1.5 py-0.5 rounded-lg text-[10px] font-extrabold cursor-pointer ${
                            active
                              ? themeTokens.accentPrimary
                              : `${themeTokens.surface} ${themeTokens.border} ${themeTokens.surfaceHover}`
                          }`}
                        >
                          {info.emoji}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      maxLength={80}
                      value={sparkText}
                      onChange={(e) => setSparkText(e.target.value)}
                      placeholder="Plant a custom thought..."
                      aria-label="Custom thought to spark"
                      className={`flex-1 min-w-0 px-2 py-1 rounded-lg ${themeTokens.surface} ${themeTokens.border} text-xs font-bold focus:outline-none`}
                    />
                    <button
                      type="submit"
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${themeTokens.accentPrimary} cursor-pointer shrink-0`}
                    >
                      Spark
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Collapsible "More details" toggle for secondary bio/appearance/hitbox info */}
            <button
              type="button"
              onClick={() => setShowMoreDetails((v) => !v)}
              aria-expanded={showMoreDetails}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} text-[11px] font-extrabold cursor-pointer transition-colors`}
            >
              <span>{showMoreDetails ? 'Hide details' : 'More details'}</span>
              {showMoreDetails ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {showMoreDetails && (
              <div className={`rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} p-2.5 space-y-2 text-[11px]`}>
                <div className="flex items-center justify-between gap-2 flex-wrap font-bold">
                  <span className="inline-flex items-center gap-1">
                    <Cake className="w-3 h-3 shrink-0" />
                    Born {npc.birthday} ({npc.age})
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Shirt className="w-3 h-3 shrink-0" />
                    {FASHION_LABELS[npc.appearance.fashionStyle]}
                  </span>
                </div>
                <div className={`flex items-center justify-between gap-2 flex-wrap font-bold ${themeTokens.inkMuted}`}>
                  <span>
                    {npc.gender} · {npc.orientation}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="w-3 h-3 shrink-0" />
                    {npc.roleNo}
                  </span>
                </div>
                <div className="pt-1.5 border-t border-current/10">
                  <div className="text-[11px] font-extrabold text-emerald-700">Life Goal</div>
                  <p className="text-xs font-bold mt-0.5">{npc.lifeGoalNo}</p>
                  <p className={`text-[11px] font-semibold ${themeTokens.inkMuted} italic`}>
                    {npc.lifeGoalEn}
                  </p>
                </div>
                <div className={`text-[10px] ${themeTokens.inkMuted} font-mono-tabular pt-1 border-t border-current/10 flex items-center justify-between`}>
                  <span>
                    Campus spot ({npc.x.toFixed(1)}, {npc.z.toFixed(1)})
                  </span>
                  <span className="inline-flex items-center gap-0.5">
                    <Move className="w-2.5 h-2.5" /> Hold 0.4s to move
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {npcTab === 'stats' && (
          <div className="space-y-3">
            <div className="space-y-2">
              <div className="text-xs font-extrabold">Needs</div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                <MeterRow label="Caffeine" value={npc.needs.caffeine} color="#E6A23C" themeTokens={themeTokens} />
                <MeterRow label="Social" value={npc.needs.social} color="#D65A6D" themeTokens={themeTokens} />
                <MeterRow label="Study" value={npc.needs.knowledge} color="#3B82F6" themeTokens={themeTokens} />
                <MeterRow label="Nature" value={npc.needs.nature} color="#2C8E99" themeTokens={themeTokens} />
                <MeterRow label="Energy" value={npc.needs.energy} color="#8B5CF6" themeTokens={themeTokens} />
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-current/10">
              <div className="text-xs font-extrabold">Personality</div>
              <div className={`grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-bold ${themeTokens.inkMuted} tabular-nums`}>
                <div>Extraversion: {Math.round(npc.personality.extraversion * 100)}%</div>
                <div>Curiosity: {Math.round(npc.personality.curiosity * 100)}%</div>
                <div>Focus: {Math.round(npc.personality.conscientiousness * 100)}%</div>
                <div>Drama Risk: {Math.round(npc.personality.dramaProneness * 100)}%</div>
              </div>
            </div>
          </div>
        )}

        {npcTab === 'social' && (
          <div className="space-y-2.5">
            {npc.recentChatLog.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-extrabold">Recent Chats</div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {npc.recentChatLog.slice(0, 4).map((entry, idx) => (
                    <div
                      key={idx}
                      className={`text-[11px] ${themeTokens.surfaceAlt} ${themeTokens.border} rounded-xl p-2 space-y-0.5`}
                    >
                      <div className={`flex justify-between ${themeTokens.accentPrimaryText} font-extrabold`}>
                        <span>{entry.speaker}</span>
                        <span className={`font-mono-tabular ${themeTokens.inkMuted}`}>{entry.timeLabel}</span>
                      </div>
                      <div className="font-bold">{entry.no}</div>
                      <div className={`${themeTokens.inkMuted} italic`}>{entry.en}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5 pt-1 border-t border-current/10">
              <div className="text-xs font-extrabold">Relationships</div>
              {relList.length === 0 ? (
                <p className={`text-xs font-semibold ${themeTokens.inkMuted}`}>
                  No campus acquaintances recorded yet.
                </p>
              ) : (
                <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                  {relList.slice(0, 10).map((rel) => (
                    <button
                      key={rel.targetId}
                      type="button"
                      onClick={() => onSelectEntity({ type: 'npc', id: rel.targetId })}
                      className={`w-full flex items-center justify-between text-left px-2.5 py-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.surfaceHover} ${themeTokens.border} text-xs cursor-pointer transition-colors`}
                    >
                      <span className="font-bold truncate">{rel.targetName}</span>
                      <span className={`text-[11px] font-bold ${themeTokens.inkMuted} shrink-0 ml-2`}>
                        {rel.label} · {rel.affinity > 0 ? `+${rel.affinity}` : rel.affinity}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </aside>
    );
  }

  if (selectedRef.type === 'bus') {
    const bus = sim.buses.find((b) => b.id === selectedRef.id);
    if (!bus) return null;
    const riders = bus.passengerIds
      .map((pid) => sim.npcs.find((n) => n.id === pid))
      .filter((n): n is NonNullable<typeof n> => Boolean(n));

    return (
      <aside
        aria-label={`Bus inspector for ${bus.lineName}`}
        className={`fixed top-16 right-3 z-20 w-[320px] max-w-[92vw] max-h-[calc(100vh-170px)] overflow-y-auto rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} p-4 space-y-3 pointer-events-auto`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bus className={`w-5 h-5 ${themeTokens.accentSecondaryText} shrink-0`} />
            <div>
              <h2 className="font-display text-base font-bold">{bus.lineName}</h2>
              <p className={`text-xs font-bold ${themeTokens.inkMuted}`}>
                {bus.doorsOpen ? 'Boarding at Stop' : 'Cruising Loop'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {deletable && (
              <button
                type="button"
                onClick={() => onDeleteEntity(selectedRef)}
                aria-label={`Delete ${bus.lineName}`}
                title="Delete from campus"
                className={`p-1.5 rounded-xl ${themeTokens.accentDanger} cursor-pointer`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleMinimize}
              aria-label="Hide card while following"
              className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close bus inspector"
              className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-1.5 border-y border-current/10 py-2 flex-wrap">
          <span className="text-xs font-mono-tabular font-extrabold">
            Seats: {riders.length} / {bus.capacity}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleFollow}
              className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold cursor-pointer whitespace-nowrap ${
                followSelected
                  ? themeTokens.accentPrimary
                  : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
              }`}
            >
              <Compass className="w-3 h-3" />
              <span>{followSelected ? 'Following' : 'Follow'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleFirstPerson}
              aria-pressed={firstPersonMode}
              className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold cursor-pointer whitespace-nowrap ${
                firstPersonMode
                  ? themeTokens.accentSecondary
                  : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
              }`}
            >
              <Video className="w-3 h-3" />
              <span>{firstPersonMode ? 'Exit 1st' : '1st POV'}</span>
            </button>
          </div>
        </div>

        <MeterRow
          label="30-Seat Cabin"
          value={(riders.length / bus.capacity) * 100}
          color="#2C8E99"
          themeTokens={themeTokens}
        />

        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-extrabold">
            <Users className={`w-3.5 h-3.5 ${themeTokens.accentPrimaryText}`} />
            <span>Passengers ({riders.length})</span>
          </div>
          {riders.length === 0 ? (
            <p className={`text-xs font-semibold ${themeTokens.inkMuted}`}>
              No passengers aboard right now.
            </p>
          ) : (
            <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
              {riders.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectEntity({ type: 'npc', id: r.id })}
                  className={`w-full flex items-center justify-between text-left px-2.5 py-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.surfaceHover} ${themeTokens.border} text-xs cursor-pointer`}
                >
                  <span className="font-bold truncate">{r.name}</span>
                  <span className={`text-[11px] font-bold ${themeTokens.inkMuted} shrink-0 ml-2`}>
                    Seat {r.busSeatIndex + 1}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={`text-[10px] ${themeTokens.inkMuted} font-mono-tabular pt-1 border-t border-current/10`}>
          12.0m Campus Shuttle · Right-Lane Yield
        </div>
      </aside>
    );
  }

  if (selectedRef.type === 'car') {
    const car = sim.cars.find((c) => c.id === selectedRef.id);
    if (!car) return null;
    const driver = car.driverId ? sim.npcs.find((n) => n.id === car.driverId) : null;

    return (
      <aside
        aria-label="Campus car inspector"
        className={`fixed top-16 right-3 z-20 w-[310px] max-w-[92vw] rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} p-4 space-y-3 pointer-events-auto`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Car className={`w-5 h-5 ${themeTokens.accentPrimaryText} shrink-0`} />
            <div>
              <h2 className="font-display text-base font-bold">
                {car.loopType === 'coastal' ? 'Borgundvegen Car' : 'Campus Loop Car'}
              </h2>
              <p className={`text-xs font-bold ${themeTokens.inkMuted}`}>
                Speed {(car.speed * 3.6).toFixed(0)} km/h
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {deletable && (
              <button
                type="button"
                onClick={() => onDeleteEntity(selectedRef)}
                aria-label="Delete car"
                title="Delete from campus"
                className={`p-1.5 rounded-xl ${themeTokens.accentDanger} cursor-pointer`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleMinimize}
              aria-label="Hide card while following"
              className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close car inspector"
              className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 border-y border-current/10 py-2">
          <button
            type="button"
            onClick={onToggleFollow}
            className={`flex-1 flex items-center justify-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold cursor-pointer ${
              followSelected
                ? themeTokens.accentPrimary
                : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{followSelected ? 'Following' : 'Follow Car'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleFirstPerson}
            aria-pressed={firstPersonMode}
            className={`flex-1 flex items-center justify-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold cursor-pointer ${
              firstPersonMode
                ? themeTokens.accentSecondary
                : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>{firstPersonMode ? 'Exit 1st' : '1st POV'}</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-extrabold">Driver</div>
          {driver ? (
            <button
              type="button"
              onClick={() => onSelectEntity({ type: 'npc', id: driver.id })}
              className={`w-full text-left px-3 py-2 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.surfaceHover} ${themeTokens.border} text-xs cursor-pointer`}
            >
              <div className="font-extrabold">{driver.name}</div>
              <div className={`text-[11px] font-semibold ${themeTokens.inkMuted}`}>
                {driver.role} · Click to inspect driver
              </div>
            </button>
          ) : (
            <p className={`text-xs font-semibold ${themeTokens.inkMuted}`}>
              Passing Ålesund commuter vehicle.
            </p>
          )}
        </div>
      </aside>
    );
  }

  if (selectedRef.type === 'bike') {
    const bike = sim.bikes.find((b) => b.id === selectedRef.id);
    if (!bike) return null;
    const rider = bike.riderId ? sim.npcs.find((n) => n.id === bike.riderId) : null;

    return (
      <aside
        aria-label="Campus bicycle inspector"
        className={`fixed top-16 right-3 z-20 w-[310px] max-w-[92vw] rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} p-4 space-y-3 pointer-events-auto`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bike className={`w-5 h-5 ${themeTokens.accentSecondaryText} shrink-0`} />
            <div>
              <h2 className="font-display text-base font-bold">Campus Bicycle</h2>
              <p className={`text-xs font-bold ${themeTokens.inkMuted}`}>
                Speed {(bike.speed * 3.6).toFixed(0)} km/h · Walkway Loop
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {deletable && (
              <button
                type="button"
                onClick={() => onDeleteEntity(selectedRef)}
                aria-label="Delete bicycle"
                title="Delete from campus"
                className={`p-1.5 rounded-xl ${themeTokens.accentDanger} cursor-pointer`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleMinimize}
              aria-label="Hide card while following"
              className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close bicycle inspector"
              className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 border-y border-current/10 py-2">
          <button
            type="button"
            onClick={onToggleFollow}
            className={`flex-1 flex items-center justify-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold cursor-pointer ${
              followSelected
                ? themeTokens.accentPrimary
                : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{followSelected ? 'Following' : 'Follow Bike'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleFirstPerson}
            aria-pressed={firstPersonMode}
            className={`flex-1 flex items-center justify-center gap-1 px-2.5 py-1 rounded-xl text-xs font-extrabold cursor-pointer ${
              firstPersonMode
                ? themeTokens.accentSecondary
                : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>{firstPersonMode ? 'Exit 1st' : '1st POV'}</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-extrabold">Cyclist</div>
          {rider ? (
            <button
              type="button"
              onClick={() => onSelectEntity({ type: 'npc', id: rider.id })}
              className={`w-full text-left px-3 py-2 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.surfaceHover} ${themeTokens.border} text-xs cursor-pointer`}
            >
              <div className="font-extrabold">{rider.name}</div>
              <div className={`text-[11px] font-semibold ${themeTokens.inkMuted}`}>
                {rider.role} · Click to inspect rider
              </div>
            </button>
          ) : (
            <p className={`text-xs font-semibold ${themeTokens.inkMuted}`}>Parked campus bike.</p>
          )}
        </div>
      </aside>
    );
  }

  // Static / World Hitbox Entity
  const hb = sim.hitboxes.find((h) => h.id === selectedRef.id);
  if (!hb) return null;

  const insideNpcs = sim.npcs.filter(
    (n) => n.state === 'inside_building' && n.insideBuildingId === hb.id,
  );
  const nearbyNpcs = sim.npcs.filter(
    (n) =>
      n.state !== 'inside_building' &&
      n.state !== 'driving_car' &&
      n.state !== 'riding_bus' &&
      (n.targetEntityId === hb.id || Math.hypot(n.x - hb.x, n.z - hb.z) < hb.radius + 5.5),
  );

  return (
    <aside
      aria-label={`Landmark inspector for ${hb.label}`}
      className={`fixed top-16 right-3 z-20 w-[316px] max-w-[92vw] max-h-[calc(100vh-170px)] overflow-y-auto rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} p-4 space-y-3 pointer-events-auto`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <MapPin className={`w-4 h-4 ${themeTokens.accentPrimaryText} mt-1 shrink-0`} />
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold leading-snug truncate">{hb.label}</h2>
            <p className={`text-xs font-extrabold ${themeTokens.accentPrimaryText}`}>{hb.labelNo}</p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {deletable && (
            <button
              type="button"
              onClick={() => onDeleteEntity(selectedRef)}
              aria-label={`Delete ${hb.label}`}
              title="Delete from campus"
              className={`p-1.5 rounded-xl ${themeTokens.accentDanger} cursor-pointer hover:brightness-105`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMinimize}
            aria-label="Hide card"
            className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close landmark inspector"
            className={`p-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <p className={`text-xs font-semibold ${themeTokens.inkMuted} leading-relaxed`}>
        {hb.description}
      </p>

      <div className={`text-[11px] font-mono-tabular font-bold ${themeTokens.inkMuted} ${themeTokens.surfaceAlt} ${themeTokens.border} rounded-xl p-2.5 space-y-0.5`}>
        <div className="flex items-center justify-between">
          <span className="capitalize">
            {hb.kind.replace('_', ' ')} · {hb.solidForWalkers ? 'Campus Landmark' : 'Open Grounds'}
          </span>
          <span className="text-[10px] font-sans font-extrabold">
            {movable ? '✋ Hold 0.4s to move' : '🏛️ Fixed'}
          </span>
        </div>
        <div>
          {hb.shape === 'obb'
            ? `Footprint ${(hb.halfW * 2).toFixed(1)}m × ${(hb.halfD * 2).toFixed(1)}m`
            : `Campus area · ${(hb.radius * 2).toFixed(1)}m span`}
        </div>
        {hb.entrances && hb.entrances.length > 0 && (
          <div className="text-[10px] font-sans font-bold text-emerald-700">
            🚪 {hb.entrances.length} active entrance{hb.entrances.length > 1 ? 's' : ''}
          </div>
        )}
      </div>

      {(hb.kind === 'building' || hb.kind === 'house' || hb.kind === 'boathouse') && (
        <div className="space-y-1.5 pt-1 border-t border-current/10">
          <div className="flex items-center gap-1.5 text-xs font-extrabold">
            <Building2 className={`w-3.5 h-3.5 ${themeTokens.accentSecondaryText}`} />
            <span>Inside Building ({insideNpcs.length})</span>
          </div>
          {insideNpcs.length === 0 ? (
            <p className={`text-xs font-semibold ${themeTokens.inkMuted}`}>
              Everyone from this hall is out on campus right now.
            </p>
          ) : (
            <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
              {insideNpcs.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onSelectEntity({ type: 'npc', id: n.id })}
                  className={`w-full text-left px-2.5 py-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.surfaceHover} ${themeTokens.border} text-xs cursor-pointer`}
                >
                  <div className="font-bold">{n.name}</div>
                  <div className={`text-[11px] font-semibold ${themeTokens.inkMuted} truncate`}>
                    {n.currentWillEn}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="space-y-1.5 pt-1 border-t border-current/10">
        <div className="text-xs font-extrabold">Nearby Outside ({nearbyNpcs.length})</div>
        {nearbyNpcs.length === 0 ? (
          <p className={`text-xs font-semibold ${themeTokens.inkMuted}`}>
            No citizens right beside this spot yet.
          </p>
        ) : (
          <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
            {nearbyNpcs.slice(0, 8).map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelectEntity({ type: 'npc', id: n.id })}
                className={`w-full text-left px-2.5 py-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.surfaceHover} ${themeTokens.border} text-xs cursor-pointer`}
              >
                <div className="font-bold">{n.name}</div>
                <div className={`text-[11px] font-semibold ${themeTokens.inkMuted} truncate`}>
                  {n.currentWillEn}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
