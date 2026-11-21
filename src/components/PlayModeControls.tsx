import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Coffee,
  Compass,
  Hand,
  LogOut,
  MessageCircle,
  Mic,
  Pencil,
  Send,
  Shirt,
  Sparkles,
  Square,
  Users,
  Utensils,
  Video,
  Volume2,
  Zap,
} from 'lucide-react';
import { DEFAULT_PLAYER_NEEDS, type PlayerInteractableInfo } from '../sim/campusEngine';
import type {
  HumanChatEntry,
  HumanPlayerState,
  PlayerActivityState,
} from '../sim/types';
import type { CampusThemeTokens } from '../theme';

interface PlayModeControlsProps {
  player: HumanPlayerState;
  firstPersonMode: boolean;
  onToggleFirstPerson: () => void;
  onExitPlayMode: () => void;
  onEditCharacter: () => void;
  onOpenWardrobe: () => void;
  onOpenFriends: () => void;
  socialBadgeCount: number;
  nearestInteractable: PlayerInteractableInfo | null;
  onInteract: () => void;
  onJump: () => void;
  sprintActive: boolean;
  onToggleSprint: () => void;
  onJoystickMove: (moveX: number, moveZ: number) => void;
  chats: HumanChatEntry[];
  onSendChat: (msg: string, audioDataUrl?: string | null, audioDurationMs?: number) => void;
  feedbackBanner: string | null;
  themeTokens: CampusThemeTokens;
}

function describePlayerActivity(activity: PlayerActivityState): string {
  switch (activity) {
    case 'arriving_car':
      return '🚗 Arriving at Ankeret Plaza...';
    case 'driving_car':
      return '🚘 Driving Campus Car';
    case 'riding_bus':
      return '🚌 Riding 30-Seat Bus';
    case 'riding_bike':
      return '🚲 Cycling Campus Loop';
    case 'inside_building':
      return '🏛️ Exploring Indoors';
    case 'using_vending':
      return '🍫 Using Vending Machine';
    case 'drinking_coffee':
      return '☕ Coffee & Kanelbolle';
    case 'sitting':
      return '🪑 Relaxing on Campus';
    case 'playing_ping_pong':
      return '🏓 Playing Ping-Pong';
    default:
      return '✨ Exploring Campus';
  }
}

const QUICK_EMOTES = ['Hei hei! 👋', 'Kaffe? ☕', 'Bli med! ✨'];

export const PlayModeControls: React.FC<PlayModeControlsProps> = ({
  player,
  firstPersonMode,
  onToggleFirstPerson,
  onExitPlayMode,
  onEditCharacter,
  onOpenWardrobe,
  onOpenFriends,
  socialBadgeCount,
  nearestInteractable,
  onInteract,
  onJump,
  sprintActive,
  onToggleSprint,
  onJoystickMove,
  chats,
  onSendChat,
  feedbackBanner,
  themeTokens,
}) => {
  const [chatText, setChatText] = useState('');
  const [chatLogOpen, setChatLogOpen] = useState(true);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const [recording, setRecording] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);

  const padRef = useRef<HTMLDivElement | null>(null);
  const activePointerRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const recStartMsRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (recTimerRef.current !== null) window.clearTimeout(recTimerRef.current);
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        recorderRef.current.stop();
      }
    };
  }, []);

  const updateStickFromPointer = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.36;

    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const scale = dist > maxR && dist > 0 ? maxR / dist : 1;
    const clampedX = dx * scale;
    const clampedY = dy * scale;

    setKnobOffset({ x: clampedX, y: clampedY });
    const normX = Math.max(-1, Math.min(1, clampedX / maxR));
    const normZ = Math.max(-1, Math.min(1, -clampedY / maxR));
    onJoystickMove(normX, normZ);
  };

  const resetStick = () => {
    activePointerRef.current = null;
    setKnobOffset({ x: 0, y: 0 });
    onJoystickMove(0, 0);
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setChatText('');
  };

  const stopRecording = () => {
    if (recTimerRef.current !== null) {
      window.clearTimeout(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const toggleVoiceRecord = async () => {
    setRecError(null);
    if (recording) {
      stopRecording();
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setRecError('Mic unavailable in this browser');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((m) =>
        MediaRecorder.isTypeSupported(m),
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 20000 })
        : new MediaRecorder(stream);

      const chunks: Blob[] = [];
      recStartMsRef.current = Date.now();
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const durationMs = Math.min(5500, Math.max(400, Date.now() - recStartMsRef.current));
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (!dataUrl.startsWith('data:audio/') || dataUrl.length > 64000) {
            setRecError('Clip too long (keep under 4s)');
            return;
          }
          onSendChat('🎤 Voice note', dataUrl, durationMs);
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setRecording(true);
      recTimerRef.current = window.setTimeout(() => {
        stopRecording();
      }, 4500);
    } catch {
      setRecError('Mic permission denied');
      setRecording(false);
    }
  };

  const playVoiceClip = (chatId: string, url: string) => {
    try {
      const audio = new Audio(url);
      setPlayingAudioId(chatId);
      audio.onended = () => setPlayingAudioId(null);
      audio.onerror = () => setPlayingAudioId(null);
      void audio.play();
    } catch {
      setPlayingAudioId(null);
    }
  };

  const recentChats = chats.slice(0, 3).reverse();
  const hasVisibleChatLog = chatLogOpen && recentChats.length > 0;
  const mobileBottomControlsPos = hasVisibleChatLog
    ? 'bottom-[164px] sm:bottom-[116px]'
    : 'bottom-[98px] sm:bottom-[116px]';
  const needs = player.needs || DEFAULT_PLAYER_NEEDS;
  const needMeters = [
    { key: 'hunger', label: 'Hunger', val: needs.hunger, color: '#f97316', icon: Utensils },
    { key: 'energy', label: 'Energy', val: needs.energy, color: '#22c55e', icon: Zap },
    { key: 'caffeine', label: 'Coffee', val: needs.caffeine, color: '#eab308', icon: Coffee },
    { key: 'social', label: 'Social', val: needs.social, color: '#ec4899', icon: Users },
    { key: 'fun', label: 'Fun', val: needs.fun, color: '#3b82f6', icon: Sparkles },
  ];

  return (
    <>
      {/* TOP-RIGHT / PLAY MODE BAR + SIMS NEEDS HUD */}
      <div className="fixed top-[106px] sm:top-16 right-2.5 sm:right-3 z-20 pointer-events-auto flex flex-col items-end gap-1.5 max-w-[94vw]">
        <div
          className={`flex items-center gap-1 rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} px-2 py-1 flex-wrap justify-end`}
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold whitespace-nowrap px-1">
            <span className="w-2 h-2 rounded-full bg-cyan-500 animate-pulse" aria-hidden="true" />
            <span>{describePlayerActivity(player.activity)}</span>
          </span>

          <div className={`h-4 w-px ${themeTokens.divider}`} aria-hidden="true" />

          <button
            type="button"
            onClick={onEditCharacter}
            aria-label="Edit character"
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer whitespace-nowrap`}
          >
            <Pencil className="w-3 h-3" />
            <span className="hidden sm:inline">Edit</span>
          </button>

          <button
            type="button"
            onClick={onOpenWardrobe}
            aria-label="Open campus outfits"
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer whitespace-nowrap`}
          >
            <Shirt className="w-3 h-3" />
            <span className="hidden sm:inline">Outfits</span>
          </button>

          <button
            type="button"
            onClick={onOpenFriends}
            aria-label="Open campus friends and inbox"
            className={`relative flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer whitespace-nowrap`}
          >
            <Users className="w-3 h-3" />
            <span className="hidden sm:inline">Friends</span>
            {socialBadgeCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center">
                {socialBadgeCount > 9 ? '9+' : socialBadgeCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleFirstPerson}
            aria-pressed={firstPersonMode}
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold cursor-pointer whitespace-nowrap transition-colors ${
              firstPersonMode
                ? themeTokens.accentSecondary
                : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
            }`}
          >
            {firstPersonMode ? <Compass className="w-3 h-3" /> : <Video className="w-3 h-3" />}
            <span>{firstPersonMode ? '3rd POV' : '1st POV'}</span>
          </button>

          <button
            type="button"
            onClick={onExitPlayMode}
            aria-label="Exit Play Mode back to Creator Mode"
            className={`flex items-center gap-1 px-2 py-1 rounded-xl text-[11px] font-extrabold ${themeTokens.accentDanger} cursor-pointer whitespace-nowrap hover:brightness-105`}
          >
            <LogOut className="w-3 h-3" />
            <span>Creator</span>
          </button>
        </div>

        {/* Sims-Style Needs HUD */}
        <div
          aria-label="Character needs"
          className={`flex items-center gap-2 rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} px-2.5 py-1.5 flex-wrap justify-end`}
        >
          {needMeters.map((m) => {
            const Icon = m.icon;
            const low = m.val < 28;
            return (
              <div key={m.key} className="flex items-center gap-1" title={`${m.label}: ${Math.round(m.val)}%`}>
                <Icon className={`w-3 h-3 ${low ? 'text-rose-600 animate-pulse' : themeTokens.inkMuted}`} />
                <div className="w-10 sm:w-12 h-2 rounded-full bg-black/10 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(4, Math.min(100, Math.round(m.val)))}%`,
                      backgroundColor: low ? '#ef4444' : m.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {(feedbackBanner || recError) && (
          <div
            role="status"
            className={`rounded-xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} px-3 py-1 text-[11px] font-extrabold`}
          >
            {recError || feedbackBanner}
          </div>
        )}
      </div>

      {/* BOTTOM-LEFT (ABOVE FLUSH CHATBOX): Mobile FPS / Minecraft Joystick + Sprint */}
      <div className={`fixed ${mobileBottomControlsPos} left-2.5 sm:left-3 z-20 pointer-events-auto flex items-end gap-1.5 sm:gap-2 transition-all`}>
        <div
          ref={padRef}
          role="application"
          aria-label="Virtual movement joystick"
          onPointerDown={(e) => {
            e.stopPropagation();
            activePointerRef.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            updateStickFromPointer(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (activePointerRef.current !== e.pointerId) return;
            updateStickFromPointer(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (activePointerRef.current !== e.pointerId) return;
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
            resetStick();
          }}
          onPointerCancel={resetStick}
          className={`relative w-20 h-20 sm:w-24 sm:h-24 rounded-full ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} touch-none flex items-center justify-center cursor-grab active:cursor-grabbing`}
        >
          <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-full border border-dashed border-current/20 pointer-events-none" />
          <div
            className={`absolute w-8 h-8 sm:w-9 sm:h-9 rounded-full ${themeTokens.accentSecondary} shadow-md pointer-events-none transition-transform duration-75`}
            style={{
              transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
            }}
          />
        </div>

        <button
          type="button"
          onClick={onToggleSprint}
          aria-pressed={sprintActive}
          aria-label="Toggle sprint speed"
          className={`flex items-center gap-1 px-2 py-1.5 sm:px-2.5 sm:py-2 rounded-2xl text-[11px] font-extrabold cursor-pointer transition-all whitespace-nowrap ${
            sprintActive
              ? themeTokens.accentPrimary
              : `${themeTokens.surface} ${themeTokens.border} ${themeTokens.ink} ${themeTokens.shadow} ${themeTokens.surfaceHover}`
          }`}
        >
          <Zap className="w-3.5 h-3.5" />
          <span>Sprint</span>
        </button>
      </div>

      {/* BOTTOM-RIGHT (ABOVE FLUSH CHATBOX): Mobile-FPS Jump + Contextual Interact */}
      <div className={`fixed ${mobileBottomControlsPos} right-2.5 sm:right-3 z-20 pointer-events-auto flex flex-col items-end gap-1.5 sm:flex-row sm:items-end sm:gap-2 max-w-[46vw] sm:max-w-[54vw] transition-all`}>
        {nearestInteractable && (
          <button
            type="button"
            onClick={onInteract}
            aria-label={nearestInteractable.actionLabel}
            className={`flex items-center gap-1.5 px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-2xl ${themeTokens.accentPrimary} ${themeTokens.shadow} text-[11px] sm:text-xs font-extrabold cursor-pointer hover:brightness-105 active:translate-y-[1px] transition-all max-w-full`}
          >
            <Hand className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate max-w-[140px] sm:max-w-[155px]">{nearestInteractable.actionLabel}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onJump}
          aria-label="Jump"
          className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} ${themeTokens.surfaceHover} flex flex-col items-center justify-center cursor-pointer active:scale-95 transition-transform shrink-0`}
        >
          <ArrowUp className="w-4 h-4 sm:w-5 sm:h-5" />
          <span className="text-[9px] font-extrabold leading-none">Jump</span>
        </button>
      </div>

      {/* FLUSH BOTTOM-CENTER: Club-Penguin Style Chatbox + Voice Notes */}
      <div className="fixed bottom-1.5 left-1/2 -translate-x-1/2 z-20 pointer-events-auto w-[calc(100vw-16px)] sm:w-[400px] max-w-[96vw] flex flex-col gap-1">
        {chatLogOpen && recentChats.length > 0 && (
          <div
            aria-label="Recent campus player chat"
            className={`rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} px-2.5 py-1 sm:py-1.5 space-y-0.5 sm:space-y-1 max-h-14 sm:max-h-24 overflow-y-auto`}
          >
            {recentChats.map((c) => (
              <div key={c.chatId} className="flex items-center justify-between gap-2 text-[11px] leading-snug">
                <div className="min-w-0 truncate">
                  <span className="font-extrabold text-cyan-800">{c.senderName.split(' ')[0]}: </span>
                  <span className="font-semibold">{c.message}</span>
                </div>
                {c.audioDataUrl && (
                  <button
                    type="button"
                    onClick={() => playVoiceClip(c.chatId, c.audioDataUrl!)}
                    className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold shrink-0 cursor-pointer ${
                      playingAudioId === c.chatId
                        ? themeTokens.accentPrimary
                        : `${themeTokens.surfaceAlt} ${themeTokens.border}`
                    }`}
                  >
                    <Volume2 className="w-3 h-3" />
                    <span>
                      {c.audioDurationMs ? `${(c.audioDurationMs / 1000).toFixed(1)}s` : 'Play'}
                    </span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <form
          onSubmit={handleChatSubmit}
          className={`rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} p-1.5 space-y-1`}
        >
          <div className="flex items-center gap-1 flex-wrap px-0.5">
            <button
              type="button"
              onClick={() => setChatLogOpen((v) => !v)}
              aria-label={chatLogOpen ? 'Hide chat history' : 'Show chat history'}
              className={`p-1 rounded-lg ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer`}
            >
              <MessageCircle className="w-3 h-3" />
            </button>
            {QUICK_EMOTES.map((emote) => (
              <button
                key={emote}
                type="button"
                onClick={() => onSendChat(emote)}
                className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover} cursor-pointer whitespace-nowrap`}
              >
                {emote}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              maxLength={140}
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Chat with players & students nearby..."
              aria-label="Say something to campus"
              className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-xl ${themeTokens.surfaceAlt} ${themeTokens.border} text-xs font-bold focus:outline-none focus:ring-2 focus:ring-cyan-500/40`}
            />
            <button
              type="button"
              onClick={() => void toggleVoiceRecord()}
              aria-label={recording ? 'Stop and send voice clip' : 'Record short voice message'}
              title={recording ? 'Tap to stop & send' : 'Record 4s voice message'}
              className={`p-2 rounded-xl cursor-pointer shrink-0 transition-all ${
                recording
                  ? 'bg-rose-500 text-white animate-pulse'
                  : `${themeTokens.surfaceAlt} ${themeTokens.border} ${themeTokens.surfaceHover}`
              }`}
            >
              {recording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-3.5 h-3.5" />}
            </button>
            <button
              type="submit"
              aria-label="Send chat message"
              className={`p-2 rounded-xl ${themeTokens.accentSecondary} cursor-pointer hover:brightness-105 shrink-0`}
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>
      </div>
    </>
  );
};
