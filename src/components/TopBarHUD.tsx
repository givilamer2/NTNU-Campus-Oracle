import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  Eye,
  EyeOff,
  Gamepad2,
  Globe,
  LogIn,
  LogOut,
  Palette,
  Pause,
  Play,
  Radio,
  Search,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import type { HumanPlayerState, WeatherType } from '../sim/types';
import type { CampusThemeTokens, ThemeId } from '../theme';

interface TopBarHUDProps {
  simTimeLabel: string;
  dayCount: number;
  weather: WeatherType;
  onSelectWeather: (w: WeatherType) => void;
  alesundLiveWeather?: boolean;
  onToggleAlesundLive?: () => void;
  alesundTempC?: number | null;
  alesundCondition?: string | null;
  timeScale: number;
  onChangeTimeScale: (scale: number) => void;
  playModeActive: boolean;
  localPlayer: HumanPlayerState | null;
  onClickPortrait: () => void;
  storiesOpen: boolean;
  onToggleStories: () => void;
  searchOpen: boolean;
  onToggleSearch: () => void;
  zenMode: boolean;
  onToggleZen: () => void;
  firebaseConnected: boolean;
  userDisplayName: string | null;
  onSignInGoogle: () => void;
  onSignInApple: () => void;
  onSignOut: () => void;
  themeId: ThemeId;
  themeTokens: CampusThemeTokens;
  onToggleTheme: () => void;
}

const WEATHERS: { id: WeatherType; label: string; emoji: string }[] = [
  { id: 'sun', label: 'Sunny', emoji: '☀️' },
  { id: 'breeze', label: 'Breeze', emoji: '🍃' },
  { id: 'overcast', label: 'Mist', emoji: '☁️' },
  { id: 'golden', label: 'Golden', emoji: '🌅' },
  { id: 'rain', label: 'Rain', emoji: '🌧️' },
  { id: 'snow', label: 'Snow', emoji: '❄️' },
  { id: 'aurora', label: 'Aurora', emoji: '🌌' },
];

export const TopBarHUD: React.FC<TopBarHUDProps> = ({
  simTimeLabel,
  dayCount,
  weather,
  onSelectWeather,
  alesundLiveWeather = false,
  onToggleAlesundLive,
  alesundTempC = null,
  alesundCondition = null,
  timeScale,
  onChangeTimeScale,
  playModeActive,
  localPlayer,
  onClickPortrait,
  storiesOpen,
  onToggleStories,
  searchOpen,
  onToggleSearch,
  zenMode,
  onToggleZen,
  firebaseConnected,
  userDisplayName,
  onSignInGoogle,
  onSignInApple,
  onSignOut,
  themeId,
  themeTokens,
  onToggleTheme,
}) => {
  const [weatherMenuOpen, setWeatherMenuOpen] = useState(false);
  const [loginMenuOpen, setLoginMenuOpen] = useState(false);
  const weatherRef = useRef<HTMLDivElement | null>(null);
  const loginRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (weatherMenuOpen && weatherRef.current && target && !weatherRef.current.contains(target)) {
        setWeatherMenuOpen(false);
      }
      if (loginMenuOpen && loginRef.current && target && !loginRef.current.contains(target)) {
        setLoginMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [weatherMenuOpen, loginMenuOpen]);

  if (zenMode) {
    return (
      <div className="fixed top-3 right-3 z-20 pointer-events-auto">
        <button
          type="button"
          onClick={onToggleZen}
          aria-label="Show game interface"
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.ink} ${themeTokens.shadow} ${themeTokens.surfaceHover} text-xs font-extrabold active:translate-y-[1px] transition-all cursor-pointer whitespace-nowrap`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>UI [H]</span>
        </button>
      </div>
    );
  }

  const currentWeather = WEATHERS.find((w) => w.id === weather) || WEATHERS[0];
  const playerFirstName = localPlayer ? localPlayer.name.split(' ')[0] : '';

  return (
    <div className="fixed top-3 left-3 right-3 z-20 pointer-events-none grid grid-cols-[1fr_auto] sm:flex sm:items-start sm:justify-between gap-1.5 sm:gap-2">
      {/* TOP-LEFT STACK on sm+; Row 1 bar + Row 2 col-1 Portrait on mobile */}
      <div className="contents sm:flex sm:flex-col sm:items-start sm:gap-1.5 sm:pointer-events-none sm:max-w-full">
        <div
          ref={weatherRef}
          className={`col-span-2 justify-self-start relative pointer-events-auto flex items-center gap-1.5 flex-wrap rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} px-2 py-1`}
        >
          <span
            title={firebaseConnected ? 'Synced globally to Firebase' : 'Connecting to Firebase'}
            className={`inline-flex items-center gap-1 px-1 text-[11px] font-extrabold ${themeTokens.accentSecondaryText} whitespace-nowrap`}
          >
            <Globe className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{firebaseConnected ? 'Live' : 'Local'}</span>
          </span>

          <div className={`h-4 w-px ${themeTokens.divider}`} aria-hidden="true" />

          {/* Condensed Weather Dropdown */}
          <button
            type="button"
            onClick={() => {
              setWeatherMenuOpen((o) => !o);
              setLoginMenuOpen(false);
            }}
            aria-label={`Weather: ${currentWeather.label}. Click to change weather`}
            aria-expanded={weatherMenuOpen}
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
              weatherMenuOpen
                ? themeTokens.accentSecondary
                : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
            }`}
          >
            <span>{currentWeather.emoji}</span>
            <span>{currentWeather.label}</span>
            {alesundLiveWeather && alesundTempC !== null && (
              <span className="font-mono-tabular text-[10px] opacity-85">
                {Math.round(alesundTempC)}°C
              </span>
            )}
            <ChevronDown className="w-3 h-3 opacity-75" />
          </button>

          <div className={`h-4 w-px ${themeTokens.divider}`} aria-hidden="true" />

          {/* Merged Time & Speed Controls */}
          <div role="group" aria-label="Time controls" className="flex items-center gap-1.5">
            <span className={`font-mono-tabular text-[11px] font-extrabold ${themeTokens.accentPrimaryText} whitespace-nowrap`}>
              D{dayCount} · {simTimeLabel}
            </span>

            <div className={`flex items-center gap-0.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} p-0.5`}>
              <button
                type="button"
                onClick={() => onChangeTimeScale(timeScale === 0 ? 1 : 0)}
                aria-label={timeScale === 0 ? 'Resume simulation' : 'Pause simulation'}
                className={`p-1 rounded-lg transition-colors cursor-pointer ${
                  timeScale === 0 ? themeTokens.accentDanger : themeTokens.surfaceHover
                }`}
              >
                {timeScale === 0 ? (
                  <Play className="w-3 h-3 fill-current" />
                ) : (
                  <Pause className="w-3 h-3" />
                )}
              </button>
              {[1, 2, 4].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onChangeTimeScale(spd)}
                  aria-label={`Set simulation speed ${spd}x`}
                  className={`px-1.5 py-0.5 rounded-lg text-[11px] font-mono-tabular font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    timeScale === spd
                      ? themeTokens.accentPrimary
                      : `border border-transparent ${themeTokens.surfaceHover}`
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>
          </div>

          {weatherMenuOpen && (
            <div
              role="menu"
              aria-label="Choose campus weather"
              className={`absolute left-0 top-full mt-1.5 w-48 rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} p-1.5 space-y-0.5 z-30`}
            >
              {onToggleAlesundLive && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleAlesundLive();
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold transition-colors cursor-pointer mb-1 ${
                    alesundLiveWeather
                      ? themeTokens.accentPrimary
                      : `${themeTokens.surfaceAlt} ${themeTokens.border}`
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Radio className="w-3 h-3" />
                    <span>Live Ålesund</span>
                  </span>
                  {alesundTempC !== null ? (
                    <span className="font-mono-tabular">{Math.round(alesundTempC)}°C</span>
                  ) : (
                    <span className="text-[10px]">{alesundLiveWeather ? 'ON' : 'OFF'}</span>
                  )}
                </button>
              )}
              {alesundLiveWeather && alesundCondition && (
                <div className={`px-2 pb-1 text-[10px] font-bold ${themeTokens.inkMuted}`}>
                  Ålesund now: {alesundCondition}
                </div>
              )}

              {WEATHERS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={weather === w.id}
                  onClick={() => {
                    onSelectWeather(w.id);
                    setWeatherMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    weather === w.id
                      ? themeTokens.accentSecondary
                      : `border border-transparent ${themeTokens.surfaceHover}`
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span>{w.emoji}</span>
                    <span>{w.label}</span>
                  </span>
                  {weather === w.id && <span className="text-[10px]">●</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Play Mode Portrait Button directly below Weather at Top-Left */}
        <button
          type="button"
          onClick={onClickPortrait}
          aria-label={
            !localPlayer
              ? 'Enter Play Mode and create your character'
              : playModeActive
                ? `Playing as ${localPlayer.name} — click to return to Creator Mode`
                : `Resume Play Mode as ${localPlayer.name}`
          }
          className={`col-start-1 row-start-2 justify-self-start pointer-events-auto flex items-center gap-2 rounded-2xl px-2.5 py-1 sm:py-1.5 text-left transition-all cursor-pointer active:translate-y-[1px] ${
            playModeActive
              ? `${themeTokens.surface} border-2 border-cyan-500 ring-2 ring-amber-400/40 ${themeTokens.shadow} ${themeTokens.ink}`
              : `${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} ${themeTokens.surfaceHover}`
          }`}
        >
          {localPlayer ? (
            <span
              className="w-7 h-7 rounded-xl border border-black/20 flex items-center justify-center shrink-0 relative overflow-hidden"
              style={{ backgroundColor: localPlayer.appearance.jacketColor }}
              aria-hidden="true"
            >
              <span
                className="w-4 h-4 rounded-full border border-black/15"
                style={{ backgroundColor: localPlayer.appearance.skinColor }}
              />
              <span
                className="absolute top-0 inset-x-0 h-2"
                style={{
                  backgroundColor: localPlayer.appearance.hasBeanie
                    ? localPlayer.appearance.accentColor
                    : localPlayer.appearance.hairColor,
                }}
              />
            </span>
          ) : (
            <span
              className={`w-7 h-7 rounded-xl ${themeTokens.accentSecondary} flex items-center justify-center shrink-0`}
              aria-hidden="true"
            >
              <Gamepad2 className="w-4 h-4" />
            </span>
          )}

          <div className="leading-tight pr-0.5">
            {!localPlayer ? (
              <>
                <div className="text-[11px] font-extrabold">Play Mode</div>
                <div className={`text-[10px] font-bold ${themeTokens.inkMuted}`}>Join Campus</div>
              </>
            ) : playModeActive ? (
              <>
                <div className="text-[11px] font-extrabold text-cyan-700 flex items-center gap-1">
                  <span>★ {playerFirstName}</span>
                </div>
                <div className={`text-[10px] font-bold ${themeTokens.inkMuted}`}>Playing · Click to Exit</div>
              </>
            ) : (
              <>
                <div className="text-[11px] font-extrabold">Play as {playerFirstName}</div>
                <div className={`text-[10px] font-bold ${themeTokens.accentPrimaryText}`}>AI Roaming · Resume</div>
              </>
            )}
          </div>
        </button>
      </div>

      {/* TOP-RIGHT: Clean Utilities (Search / Journal / Theme / Google & Apple Sign In / Hide UI) */}
      <div className="col-start-2 row-start-2 justify-self-end sm:ml-auto pointer-events-auto flex items-center gap-1.5 flex-wrap justify-end">
        <div
          role="group"
          aria-label="Campus tools"
          className={`flex items-center gap-1 rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} p-1`}
        >
          {!playModeActive && (
            <button
              type="button"
              onClick={onToggleSearch}
              aria-label="Search people"
              aria-pressed={searchOpen}
              className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                searchOpen
                  ? themeTokens.accentPrimary
                  : `border border-transparent ${themeTokens.surfaceHover}`
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleStories}
            aria-label="Toggle campus journal and guestbook"
            aria-pressed={storiesOpen}
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              storiesOpen
                ? themeTokens.accentPrimary
                : `border border-transparent ${themeTokens.surfaceHover}`
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Journal</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={`Switch UI theme (current: ${themeTokens.label})`}
            title={`Theme: ${themeTokens.label} — Click to toggle`}
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} transition-colors cursor-pointer whitespace-nowrap shrink-0`}
          >
            <Palette className="w-3 h-3" />
            <span>{themeTokens.emoji}</span>
            <span className="hidden lg:inline">{themeId === 'fjord' ? 'Oat' : 'Mint'}</span>
          </button>

          <PWAInstallButton themeTokens={themeTokens} />

          {userDisplayName ? (
            <button
              type="button"
              onClick={onSignOut}
              aria-label={`Signed in as ${userDisplayName}, click to sign out`}
              className={`flex items-center gap-1 px-2 py-1 rounded-xl ${themeTokens.accentSecondary} text-[11px] font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0`}
            >
              <LogOut className="w-3 h-3" />
              <span className="max-w-[74px] truncate">{userDisplayName}</span>
            </button>
          ) : (
            <div ref={loginRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setLoginMenuOpen((o) => !o);
                  setWeatherMenuOpen(false);
                }}
                aria-label="Sign in with Google or Apple"
                aria-expanded={loginMenuOpen}
                className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold ${themeTokens.accentSecondaryText} border border-transparent ${themeTokens.surfaceHover} transition-colors cursor-pointer whitespace-nowrap shrink-0`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Sign In</span>
              </button>

              {loginMenuOpen && (
                <div
                  role="menu"
                  aria-label="Choose sign-in provider"
                  className={`absolute right-0 top-full mt-1.5 w-48 rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} p-1.5 space-y-1 z-30`}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLoginMenuOpen(false);
                      onSignInGoogle();
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-bold ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
                  >
                    <span className="w-4 h-4 rounded-full bg-white text-[#4285F4] font-black text-[11px] flex items-center justify-center border border-black/10">
                      G
                    </span>
                    <span>Continue with Google</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setLoginMenuOpen(false);
                      onSignInApple();
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-bold ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
                  >
                    <span className="w-4 h-4 rounded-full bg-black text-white font-bold text-[11px] flex items-center justify-center">
                      
                    </span>
                    <span>Continue with Apple</span>
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onToggleZen}
            aria-label="Hide HUD"
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold ${themeTokens.inkMuted} border border-transparent ${themeTokens.surfaceHover} transition-colors cursor-pointer whitespace-nowrap shrink-0`}
          >
            <EyeOff className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
