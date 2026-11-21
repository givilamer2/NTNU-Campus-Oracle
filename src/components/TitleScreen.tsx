import React from 'react';
import { Palette, Play } from 'lucide-react';
import type { CampusThemeTokens } from '../theme';

interface TitleScreenProps {
  onStart: () => void;
  themeTokens: CampusThemeTokens;
  onToggleTheme: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  onStart,
  themeTokens,
  onToggleTheme,
}) => {
  return (
    <div className="fixed inset-0 z-30 pointer-events-none flex flex-col justify-between p-6 md:p-9">
      {/* Top-Left Cozy Game Title Plaque */}
      <div
        className={`pointer-events-auto max-w-sm rounded-3xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} p-5 space-y-3.5`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            {/* Custom SVG Nordic Fjord & Rotunda Game Emblem */}
            <svg
              width="46"
              height="46"
              viewBox="0 0 46 46"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect
                x="2"
                y="2"
                width="42"
                height="42"
                rx="13"
                fill={themeTokens.id === 'fjord' ? '#2C8E99' : '#D65C7A'}
                stroke={themeTokens.bubbleBorder}
                strokeWidth="1.5"
              />
              <path
                d="M9 30C13 27 17 27 21 30C25 33 29 33 37 29"
                stroke="#F5EFE4"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d="M14 25V18L23 11.5L32 18V25"
                stroke="#F5EFE4"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="23" cy="18.5" r="3.4" fill="#E8AF48" stroke={themeTokens.bubbleBorder} strokeWidth="1.2" />
            </svg>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight leading-none">
                NTNU Ålesund
              </h1>
              <p className={`text-xs font-extrabold ${themeTokens.accentSecondaryText} mt-1`}>
                Campus Liv · Borgundfjorden
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={`Switch UI theme (current: ${themeTokens.label})`}
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer shrink-0`}
          >
            <Palette className="w-3 h-3" />
            <span>{themeTokens.emoji}</span>
          </button>
        </div>

        <p className={`text-xs font-semibold ${themeTokens.inkMuted} leading-relaxed`}>
          Watch students, researchers, cyclists, and 30-seat buses live out their days around
          Ankeret, NMK, and the fjord boathouses.
        </p>

        <div className="flex items-center gap-3 pt-0.5">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className={`inline-flex items-center gap-2 px-5 py-2 rounded-2xl ${themeTokens.accentPrimary} ${themeTokens.shadow} text-sm font-extrabold active:translate-y-[1px] transition-all whitespace-nowrap shrink-0 cursor-pointer`}
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Play Campus</span>
          </button>
          <span className={`text-xs font-bold ${themeTokens.inkMuted}`}>Press Enter</span>
        </div>
      </div>

      {/* Bottom Game Control Strip */}
      <div
        className={`self-center text-xs font-extrabold ${themeTokens.ink} ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} px-4 py-1.5 rounded-2xl whitespace-nowrap max-w-[92vw] truncate`}
      >
        Drag to Orbit · Right-Drag / Touch-Drag to Pan · Scroll to Zoom · Click Anyone or Anything · H Hide UI
      </div>
    </div>
  );
};
