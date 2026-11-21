import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { BottomDock } from './components/BottomDock';
import { EntityInspector } from './components/EntityInspector';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PeopleSearch } from './components/PeopleSearch';
import { PlayerSetupModal } from './components/PlayerSetupModal';
import { PlayModeControls } from './components/PlayModeControls';
import { SocialFriendsModal } from './components/SocialFriendsModal';
import { StoriesDrawer } from './components/StoriesDrawer';
import { TitleScreen } from './components/TitleScreen';
import { TopBarHUD } from './components/TopBarHUD';
import { WardrobeTentModal } from './components/WardrobeTentModal';
import { useCampusFirebaseSync } from './hooks/useCampusFirebaseSync';
import { fetchAlesundWeather } from './services/weatherService';
import {
  createInitialSimulation,
  deleteWorldEntity,
  executePlayerInteraction,
  findNearestPlayerInteractable,
  formatSimTime,
  moveWorldEntity,
  placeBuiltItem,
  removeBuiltItem,
  sendPlayerChat,
  setCampusWeather,
  setPlayerHumanControl,
  sparkNpcThought,
  spawnHumanPlayer,
  triggerCampusEvent,
  updateHumanPlayerProfile,
  type PlayerControlInput,
} from './sim/campusEngine';
import {
  applyOutfitToAppearance,
  type WardrobeOutfitPreset,
} from './sim/wardrobeCatalog';
import type {
  BuiltItemType,
  CampusEventType,
  HumanPlayerProfile,
  HumanPlayerState,
  MoodType,
  SelectedEntityRef,
  WeatherType,
} from './sim/types';
import { CAMPUS_THEMES, type ThemeId } from './theme';
import { CampusViewport } from './three/CampusViewport';

function CampusSimulatorApp() {
  const autostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const simRef = useRef(createInitialSimulation(20261119));
  const [isPlaying, setIsPlaying] = useState(autostart);
  const [themeId, setThemeId] = useState<ThemeId>('fjord');
  const [timeScale, setTimeScale] = useState(1);
  const [zenMode, setZenMode] = useState(false);
  const [storiesOpen, setStoriesOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedRef, setSelectedRef] = useState<SelectedEntityRef>(null);
  const [followSelected, setFollowSelected] = useState(true);
  const [inspectorMinimized, setInspectorMinimized] = useState(false);
  const [firstPersonMode, setFirstPersonMode] = useState(false);
  const [cameraJumpTarget, setCameraJumpTarget] = useState<{
    x: number;
    z: number;
    nonce: number;
  } | null>(null);

  // Real Ålesund live weather sync state
  const [alesundLiveWeather, setAlesundLiveWeather] = useState(true);
  const [alesundTempC, setAlesundTempC] = useState<number | null>(null);
  const [alesundCondition, setAlesundCondition] = useState<string | null>(null);

  // 3D Build & Move Mode state (Creator Mode)
  const [selectedBuildType, setSelectedBuildType] = useState<BuiltItemType | null>(null);
  const [demolishMode, setDemolishMode] = useState(false);
  const [moveMode, setMoveMode] = useState(false);
  const [buildRotationDeg, setBuildRotationDeg] = useState(0);

  // Play Mode ("Club Penguin" style) state
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [playModeActive, setPlayModeActive] = useState(false);
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [setupModalMode, setSetupModalMode] = useState<'create' | 'edit'>('create');
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [sprintToggle, setSprintToggle] = useState(false);
  const [playFeedback, setPlayFeedback] = useState<string | null>(null);

  const playerInputRef = useRef<PlayerControlInput>({
    moveX: 0,
    moveZ: 0,
    sprint: false,
    jump: false,
  });
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const joystickVecRef = useRef<{ moveX: number; moveZ: number }>({ moveX: 0, moveZ: 0 });
  const feedbackTimerRef = useRef<number | null>(null);
  const jumpPulseTimerRef = useRef<number | null>(null);

  const [, setHudVersion] = useState(0);
  const themeTokens = CAMPUS_THEMES[themeId];

  const handleHudTick = useCallback(() => {
    setHudVersion((v) => (v + 1) % 100000);
  }, []);

  const handleRemoteTimeScale = useCallback((nextScale: number) => {
    setTimeScale(nextScale);
  }, []);

  const showFeedback = useCallback((msg: string) => {
    setPlayFeedback(msg);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setPlayFeedback(null);
      feedbackTimerRef.current = null;
    }, 4000);
  }, []);

  const handleAccountPlayerLoaded = useCallback(
    (accountPlayer: HumanPlayerState) => {
      setLocalPlayerId(accountPlayer.playerId);
      showFeedback(`Synced your character: ${accountPlayer.name}`);
      handleHudTick();
    },
    [handleHudTick, showFeedback],
  );

  // Single-session lockout: another tab/device took control -> drop locally without overwriting remote owner session
  const handleRemoteSessionTakeover = useCallback(
    (playerName: string) => {
      pressedKeysRef.current.clear();
      joystickVecRef.current = { moveX: 0, moveZ: 0 };
      playerInputRef.current = { moveX: 0, moveZ: 0, sprint: false, jump: false };
      setSprintToggle(false);
      setPlayModeActive(false);
      setFirstPersonMode(false);
      setWardrobeOpen(false);
      setFriendsOpen(false);
      showFeedback(`${playerName} was opened on another device — switched to Creator Mode`);
      handleHudTick();
    },
    [handleHudTick, showFeedback],
  );

  const {
    status: fbStatus,
    signInHost,
    signInApple,
    signOutHost,
    clearSyncError,
    dismissFriendAlert,
    broadcastWorldSnapshot,
    publishBuildItem,
    updateBuildItemPosition,
    deleteBuildItem,
    postLandmarkNote,
    syncLatestStory,
    publishOrUpdatePlayer,
    syncLocalPlayerThrottle,
    sendCampusChat,
    sendFriendRequest,
    respondFriendRequest,
    removeFriend,
    sendInboxMessage,
    markInboxRead,
  } = useCampusFirebaseSync(
    simRef,
    isPlaying,
    playModeActive,
    timeScale,
    localPlayerId,
    handleRemoteTimeScale,
    handleHudTick,
    handleAccountPlayerLoaded,
    handleRemoteSessionTakeover,
  );

  // Fetch & sync live Ålesund weather from Open-Meteo every 10 min when enabled
  useEffect(() => {
    if (!alesundLiveWeather) return;
    let cancelled = false;
    const controller = new AbortController();

    const refresh = async () => {
      try {
        const live = await fetchAlesundWeather(controller.signal);
        if (cancelled) return;
        setAlesundTempC(live.tempC);
        setAlesundCondition(live.conditionLabel);
        if (simRef.current.weather !== live.weather) {
          setCampusWeather(simRef.current, live.weather);
          handleHudTick();
          if (isPlaying) {
            void broadcastWorldSnapshot(true);
          }
        }
      } catch {
        // Keep current campus weather gracefully if network/API is offline
      }
    };

    void refresh();
    const interval = window.setInterval(() => void refresh(), 10 * 60 * 1000);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(interval);
    };
  }, [alesundLiveWeather, broadcastWorldSnapshot, handleHudTick, isPlaying]);

  // Auto-dismiss friend online toast after 6s
  useEffect(() => {
    if (!fbStatus.onlineFriendAlert) return;
    const t = window.setTimeout(() => {
      dismissFriendAlert();
    }, 6000);
    return () => window.clearTimeout(t);
  }, [dismissFriendAlert, fbStatus.onlineFriendAlert]);

  const recomputePlayerInput = useCallback(
    (sprintOverride?: boolean) => {
      const keys = pressedKeysRef.current;
      let kx = 0;
      let kz = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) kx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) kx += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) kz += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) kz -= 1;

      const jx = joystickVecRef.current.moveX;
      const jz = joystickVecRef.current.moveZ;
      const moveX = Math.max(-1, Math.min(1, kx + jx));
      const moveZ = Math.max(-1, Math.min(1, kz + jz));
      const keySprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const useSprint = sprintOverride !== undefined ? sprintOverride : sprintToggle;

      playerInputRef.current = {
        moveX,
        moveZ,
        sprint: keySprint || useSprint,
        jump: keys.has('Space'),
      };
    },
    [sprintToggle],
  );

  const handlePlayerJump = useCallback(() => {
    playerInputRef.current = { ...playerInputRef.current, jump: true };
    if (jumpPulseTimerRef.current !== null) {
      window.clearTimeout(jumpPulseTimerRef.current);
    }
    jumpPulseTimerRef.current = window.setTimeout(() => {
      recomputePlayerInput();
      jumpPulseTimerRef.current = null;
    }, 140);
  }, [recomputePlayerInput]);

  useEffect(() => {
    document.body.dataset.state = isPlaying ? 'playing' : 'title';
  }, [isPlaying]);

  const handleStart = useCallback(() => {
    setIsPlaying(true);
    document.body.dataset.state = 'playing';
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, []);

  const handleSelectEntity = useCallback((ref: SelectedEntityRef) => {
    setSelectedRef(ref);
    if (!ref) {
      setFirstPersonMode(false);
      setInspectorMinimized(false);
      setFollowSelected(false);
      return;
    }
    setFollowSelected(true);
    setInspectorMinimized(false);
    if (ref.type === 'hitbox') {
      setFirstPersonMode(false);
    }
  }, []);

  const handleExitPlayMode = useCallback(() => {
    if (localPlayerId) {
      const updated = setPlayerHumanControl(simRef.current, localPlayerId, false);
      if (updated) void publishOrUpdatePlayer(updated);
    }
    pressedKeysRef.current.clear();
    joystickVecRef.current = { moveX: 0, moveZ: 0 };
    playerInputRef.current = { moveX: 0, moveZ: 0, sprint: false, jump: false };
    setSprintToggle(false);
    setPlayModeActive(false);
    setFirstPersonMode(false);
    setWardrobeOpen(false);
    setFriendsOpen(false);
    handleHudTick();
  }, [handleHudTick, localPlayerId, publishOrUpdatePlayer]);

  const handleClickPortrait = useCallback(() => {
    if (!localPlayerId) {
      setSetupModalMode('create');
      setSetupModalOpen(true);
      return;
    }
    if (playModeActive) {
      handleExitPlayMode();
      return;
    }
    const updated = setPlayerHumanControl(simRef.current, localPlayerId, true);
    if (updated) {
      setPlayModeActive(true);
      setSelectedRef(null);
      setFollowSelected(false);
      setFirstPersonMode(false);
      setMoveMode(false);
      setSelectedBuildType(null);
      setDemolishMode(false);
      setSearchOpen(false);
      void publishOrUpdatePlayer(updated);
      handleHudTick();
    }
  }, [handleExitPlayMode, handleHudTick, localPlayerId, playModeActive, publishOrUpdatePlayer]);

  const handleConfirmPlayerSetup = useCallback(
    (profile: HumanPlayerProfile) => {
      if (setupModalMode === 'edit') {
        const updated = updateHumanPlayerProfile(simRef.current, profile.playerId, profile);
        setSetupModalOpen(false);
        if (updated) {
          showFeedback(`Updated ${updated.name}!`);
          void publishOrUpdatePlayer(updated, true);
          handleHudTick();
        }
        return;
      }

      const ownerUid = fbStatus.user?.uid || 'guest';
      const spawned = spawnHumanPlayer(simRef.current, profile, ownerUid, false);
      setLocalPlayerId(profile.playerId);
      setSetupModalOpen(false);
      setPlayModeActive(true);
      setSelectedRef(null);
      setFollowSelected(false);
      setFirstPersonMode(false);
      setMoveMode(false);
      setSelectedBuildType(null);
      setDemolishMode(false);
      setSearchOpen(false);
      showFeedback('Arriving at Ankeret Plaza by car!');
      void publishOrUpdatePlayer(spawned, true);
      syncLatestStory();
      handleHudTick();
    },
    [fbStatus.user, handleHudTick, publishOrUpdatePlayer, setupModalMode, showFeedback, syncLatestStory],
  );

  const handleSelectWardrobeOutfit = useCallback(
    (preset: WardrobeOutfitPreset) => {
      if (!localPlayerId) return;
      const player = simRef.current.players.find((p) => p.playerId === localPlayerId);
      if (!player) return;
      const nextAppearance = applyOutfitToAppearance(player.appearance, preset);
      const updated = updateHumanPlayerProfile(simRef.current, localPlayerId, {
        appearance: nextAppearance,
        outfitId: preset.id,
      });
      if (updated) {
        showFeedback(`Equipped ${preset.name}!`);
        void publishOrUpdatePlayer(updated, true);
        handleHudTick();
      }
    },
    [handleHudTick, localPlayerId, publishOrUpdatePlayer, showFeedback],
  );

  const handlePlayerInteract = useCallback(() => {
    if (!localPlayerId) return;
    const player = simRef.current.players.find((p) => p.playerId === localPlayerId);
    if (!player) return;
    const res = executePlayerInteraction(simRef.current, player);
    if (!res.performed) return;
    if (res.action === 'open_wardrobe') {
      setWardrobeOpen(true);
    }
    if (res.message) showFeedback(res.message);
    void publishOrUpdatePlayer(player);
    void broadcastWorldSnapshot(true);
    handleHudTick();
  }, [broadcastWorldSnapshot, handleHudTick, localPlayerId, publishOrUpdatePlayer, showFeedback]);

  const handleSendChat = useCallback(
    (msg: string, audioDataUrl?: string | null, audioDurationMs?: number) => {
      if (!localPlayerId) return;
      const player = simRef.current.players.find((p) => p.playerId === localPlayerId);
      if (!player) return;
      const clean = sendPlayerChat(simRef.current, player.playerId, msg);
      if (!clean) return;
      void sendCampusChat(player, clean, audioDataUrl, audioDurationMs);
      handleHudTick();
    },
    [handleHudTick, localPlayerId, sendCampusChat],
  );

  // Keyboard shortcuts & Play Mode WASD/Arrows/Space(Jump)/E(Interact)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');
      if (isTyping) return;

      if (!isPlaying && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        handleStart();
        return;
      }

      if (isPlaying && (e.key === 'h' || e.key === 'H')) {
        setZenMode((z) => !z);
        return;
      }

      if (isPlaying && playModeActive && !setupModalOpen && !wardrobeOpen && !friendsOpen) {
        if (
          e.code === 'KeyW' ||
          e.code === 'KeyA' ||
          e.code === 'KeyS' ||
          e.code === 'KeyD' ||
          e.code === 'ArrowUp' ||
          e.code === 'ArrowDown' ||
          e.code === 'ArrowLeft' ||
          e.code === 'ArrowRight' ||
          e.code === 'ShiftLeft' ||
          e.code === 'ShiftRight' ||
          e.code === 'Space'
        ) {
          if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
          pressedKeysRef.current.add(e.code);
          recomputePlayerInput();
          return;
        }
        if (e.code === 'KeyE') {
          e.preventDefault();
          handlePlayerInteract();
          return;
        }
        if (e.key === 'Escape') {
          if (firstPersonMode) setFirstPersonMode(false);
          else handleExitPlayMode();
          return;
        }
      }

      if (isPlaying && !playModeActive && !setupModalOpen) {
        if (e.key === 'm' || e.key === 'M') {
          setMoveMode((m) => !m);
          setSelectedBuildType(null);
          setDemolishMode(false);
        } else if ((e.key === 'r' || e.key === 'R') && selectedBuildType) {
          setBuildRotationDeg((deg) => (deg + 45) % 360);
        } else if (e.key === 'Escape') {
          if (firstPersonMode) setFirstPersonMode(false);
          else if (moveMode) setMoveMode(false);
          else if (selectedBuildType) setSelectedBuildType(null);
          else if (demolishMode) setDemolishMode(false);
          else if (selectedRef) handleSelectEntity(null);
          else if (searchOpen) setSearchOpen(false);
          else if (storiesOpen) setStoriesOpen(false);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (pressedKeysRef.current.has(e.code)) {
        pressedKeysRef.current.delete(e.code);
        recomputePlayerInput();
      }
    };

    const onBlur = () => {
      if (pressedKeysRef.current.size > 0) {
        pressedKeysRef.current.clear();
        recomputePlayerInput();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    isPlaying,
    playModeActive,
    setupModalOpen,
    wardrobeOpen,
    friendsOpen,
    handleStart,
    handlePlayerInteract,
    handleExitPlayMode,
    recomputePlayerInput,
    firstPersonMode,
    moveMode,
    selectedBuildType,
    demolishMode,
    selectedRef,
    searchOpen,
    storiesOpen,
    handleSelectEntity,
  ]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      syncLatestStory();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [isPlaying, syncLatestStory]);

  const sim = simRef.current;

  const combinedStories = useMemo(() => {
    const seen = new Set<string>();
    const merged = [...sim.stories, ...fbStatus.remoteStories].filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
    merged.sort((a, b) => b.createdMs - a.createdMs);
    return merged.slice(0, 30);
  }, [sim.stories, fbStatus.remoteStories]);

  const localPlayer = localPlayerId
    ? sim.players.find((p) => p.playerId === localPlayerId) || null
    : null;
  const nearestInteractable =
    playModeActive && localPlayer ? findNearestPlayerInteractable(sim, localPlayer) : null;

  const myUid = fbStatus.user && !fbStatus.user.isAnonymous ? fbStatus.user.uid : null;
  const pendingIncomingCount = fbStatus.friendships.filter(
    (f) => f.status === 'pending' && f.requesterUid !== myUid,
  ).length;
  const unreadInboxCount = fbStatus.inbox.filter(
    (m) => m.recipientUid === myUid && !m.read,
  ).length;
  const socialBadgeCount = pendingIncomingCount + unreadInboxCount;

  const handleSelectWeather = useCallback(
    (w: WeatherType) => {
      setAlesundLiveWeather(false);
      setCampusWeather(simRef.current, w);
      handleHudTick();
      void broadcastWorldSnapshot(true);
    },
    [broadcastWorldSnapshot, handleHudTick],
  );

  const handleChangeTimeScale = useCallback(
    (nextScale: number) => {
      setTimeScale(nextScale);
      void broadcastWorldSnapshot(true, nextScale);
    },
    [broadcastWorldSnapshot],
  );

  const handleTriggerEvent = useCallback(
    (ev: CampusEventType) => {
      triggerCampusEvent(simRef.current, ev);
      handleHudTick();
      void broadcastWorldSnapshot(true);
      syncLatestStory();
    },
    [broadcastWorldSnapshot, handleHudTick, syncLatestStory],
  );

  const handlePlaceBuildItem = useCallback(
    (itemType: BuiltItemType, x: number, z: number, rotation: number) => {
      const builderName = fbStatus.user?.displayName || 'Campus Guest';
      const placed = placeBuiltItem(simRef.current, itemType, x, z, rotation, builderName);
      if (placed) {
        handleHudTick();
        void publishBuildItem(placed);
      }
    },
    [fbStatus.user, handleHudTick, publishBuildItem],
  );

  const handleRemoveBuildItem = useCallback(
    (buildId: string) => {
      const removed = removeBuiltItem(simRef.current, buildId);
      if (removed) {
        if (selectedRef?.type === 'hitbox' && selectedRef.id === buildId) {
          handleSelectEntity(null);
        }
        handleHudTick();
        void deleteBuildItem(buildId);
      }
    },
    [deleteBuildItem, handleHudTick, handleSelectEntity, selectedRef],
  );

  const handleDeleteEntity = useCallback(
    (ref: SelectedEntityRef) => {
      if (!ref) return;
      if (ref.type === 'hitbox' && ref.id.startsWith('build_')) {
        handleRemoveBuildItem(ref.id);
        return;
      }
      const deleted = deleteWorldEntity(simRef.current, ref);
      if (deleted) {
        handleSelectEntity(null);
        handleHudTick();
        void broadcastWorldSnapshot(true);
      }
    },
    [broadcastWorldSnapshot, handleHudTick, handleRemoveBuildItem, handleSelectEntity],
  );

  const handleSparkThought = useCallback(
    (npcId: string, textNo: string, textEn: string, mood?: MoodType) => {
      const sparked = sparkNpcThought(simRef.current, npcId, textNo, textEn, mood);
      if (sparked) {
        handleHudTick();
        void broadcastWorldSnapshot(true);
        syncLatestStory();
      }
    },
    [broadcastWorldSnapshot, handleHudTick, syncLatestStory],
  );

  const handleMoveEntity = useCallback(
    (ref: SelectedEntityRef, x: number, z: number) => {
      if (!ref) return;
      const moved = moveWorldEntity(simRef.current, ref, x, z);
      if (!moved) return;
      handleHudTick();
      if (ref.type === 'hitbox' && ref.id.startsWith('build_')) {
        const built = simRef.current.builtItems.find((b) => b.id === ref.id);
        if (built) {
          void updateBuildItemPosition(built.id, built.x, built.z, built.rotation);
        }
      } else {
        void broadcastWorldSnapshot(true);
      }
    },
    [broadcastWorldSnapshot, handleHudTick, updateBuildItemPosition],
  );

  const handleJumpToLocation = useCallback(
    (x: number, z: number) => {
      if (playModeActive) return;
      handleSelectEntity(null);
      setCameraJumpTarget({ x, z, nonce: Date.now() });
    },
    [handleSelectEntity, playModeActive],
  );

  const handleToggleTheme = useCallback(() => {
    setThemeId((t) => (t === 'fjord' ? 'meadow' : 'fjord'));
  }, []);

  const handleToggleFpv = useCallback(() => {
    setFirstPersonMode((prev) => {
      const next = !prev;
      if (next && !playModeActive) setFollowSelected(true);
      return next;
    });
  }, [playModeActive]);

  const handleJoystickMove = useCallback(
    (mx: number, mz: number) => {
      joystickVecRef.current = { moveX: mx, moveZ: mz };
      recomputePlayerInput();
    },
    [recomputePlayerInput],
  );

  const handleToggleSprint = useCallback(() => {
    setSprintToggle((prev) => {
      const next = !prev;
      recomputePlayerInput(next);
      return next;
    });
  }, [recomputePlayerInput]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#7DC4EA] select-none">
      <CampusViewport
        simRef={simRef}
        isPlaying={isPlaying}
        timeScale={timeScale}
        selectedRef={selectedRef}
        followSelected={followSelected}
        firstPersonMode={firstPersonMode}
        playModeActive={playModeActive}
        localPlayerId={localPlayerId}
        playerInputRef={playerInputRef}
        themeTokens={themeTokens}
        cameraJumpTarget={cameraJumpTarget}
        buildTool={playModeActive ? null : selectedBuildType}
        demolishMode={playModeActive ? false : demolishMode}
        moveMode={playModeActive ? false : moveMode}
        buildRotation={(buildRotationDeg * Math.PI) / 180}
        onPlaceBuildItem={handlePlaceBuildItem}
        onRemoveBuildItem={handleRemoveBuildItem}
        onMoveEntity={handleMoveEntity}
        onSelectEntity={handleSelectEntity}
        onHudTick={handleHudTick}
        onPlayerSyncTick={syncLocalPlayerThrottle}
      />

      {!isPlaying ? (
        <TitleScreen
          onStart={handleStart}
          themeTokens={themeTokens}
          onToggleTheme={handleToggleTheme}
        />
      ) : (
        <>
          <OfflineIndicator themeTokens={themeTokens} />

          <TopBarHUD
            simTimeLabel={formatSimTime(sim.simMinuteOfDay)}
            dayCount={sim.dayCount}
            weather={sim.weather}
            onSelectWeather={handleSelectWeather}
            alesundLiveWeather={alesundLiveWeather}
            onToggleAlesundLive={() => setAlesundLiveWeather((v) => !v)}
            alesundTempC={alesundTempC}
            alesundCondition={alesundCondition}
            timeScale={timeScale}
            onChangeTimeScale={handleChangeTimeScale}
            playModeActive={playModeActive}
            localPlayer={localPlayer}
            onClickPortrait={handleClickPortrait}
            storiesOpen={storiesOpen}
            onToggleStories={() => {
              setStoriesOpen((s) => {
                if (!s) setSearchOpen(false);
                return !s;
              });
            }}
            searchOpen={searchOpen}
            onToggleSearch={() => {
              setSearchOpen((s) => {
                if (!s) setStoriesOpen(false);
                return !s;
              });
            }}
            zenMode={zenMode}
            onToggleZen={() => setZenMode((z) => !z)}
            firebaseConnected={fbStatus.connected}
            userDisplayName={fbStatus.user?.displayName ?? null}
            onSignInGoogle={() => void signInHost()}
            onSignInApple={() => void signInApple()}
            onSignOut={() => void signOutHost()}
            themeId={themeId}
            themeTokens={themeTokens}
            onToggleTheme={handleToggleTheme}
          />

          {fbStatus.onlineFriendAlert && !zenMode && (
            <div
              role="status"
              className={`fixed top-16 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-2xl ${themeTokens.surface} border-2 border-emerald-500 ${themeTokens.shadow} ${themeTokens.ink} px-3 py-1.5 text-xs font-extrabold max-w-[92vw]`}
            >
              <Bell className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{fbStatus.onlineFriendAlert.name} is online on campus!</span>
              <button
                type="button"
                onClick={dismissFriendAlert}
                aria-label="Dismiss friend alert"
                className={`p-0.5 rounded-lg ${themeTokens.surfaceAlt} cursor-pointer`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {fbStatus.syncError && !zenMode && (
            <div
              role="alert"
              className={`fixed top-16 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} px-3 py-1.5 text-xs font-bold max-w-[90vw]`}
            >
              <span>{fbStatus.syncError}</span>
              <button
                type="button"
                onClick={clearSyncError}
                aria-label="Dismiss notice"
                className={`p-0.5 rounded-lg ${themeTokens.surfaceAlt} ${themeTokens.surfaceHover} cursor-pointer`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {playFeedback && !playModeActive && !zenMode && (
            <div
              role="status"
              className={`fixed top-28 left-1/2 -translate-x-1/2 z-30 rounded-2xl ${themeTokens.surface} ${themeTokens.border} ${themeTokens.shadow} ${themeTokens.ink} px-3 py-1.5 text-xs font-extrabold max-w-[90vw]`}
            >
              {playFeedback}
            </div>
          )}

          {!zenMode && (
            <>
              {playModeActive && localPlayer ? (
                <PlayModeControls
                  player={localPlayer}
                  firstPersonMode={firstPersonMode}
                  onToggleFirstPerson={handleToggleFpv}
                  onExitPlayMode={handleExitPlayMode}
                  onEditCharacter={() => {
                    setSetupModalMode('edit');
                    setSetupModalOpen(true);
                  }}
                  onOpenWardrobe={() => setWardrobeOpen(true)}
                  onOpenFriends={() => setFriendsOpen(true)}
                  socialBadgeCount={socialBadgeCount}
                  nearestInteractable={nearestInteractable}
                  onInteract={handlePlayerInteract}
                  onJump={handlePlayerJump}
                  sprintActive={sprintToggle}
                  onToggleSprint={handleToggleSprint}
                  onJoystickMove={handleJoystickMove}
                  chats={fbStatus.chats}
                  onSendChat={handleSendChat}
                  feedbackBanner={playFeedback}
                  themeTokens={themeTokens}
                />
              ) : (
                <>
                  <BottomDock
                    activeEvent={sim.activeEvent}
                    onTriggerEvent={handleTriggerEvent}
                    selectedBuildType={selectedBuildType}
                    onSelectBuildType={(type) => {
                      setSelectedBuildType(type);
                      if (type) {
                        setMoveMode(false);
                        handleSelectEntity(null);
                      }
                    }}
                    demolishMode={demolishMode}
                    onToggleDemolish={() => {
                      setDemolishMode((d) => !d);
                      setSelectedBuildType(null);
                      setMoveMode(false);
                    }}
                    moveMode={moveMode}
                    onToggleMove={() => {
                      setMoveMode((m) => !m);
                      setSelectedBuildType(null);
                      setDemolishMode(false);
                    }}
                    buildRotationDeg={buildRotationDeg}
                    onRotateBuild={() => setBuildRotationDeg((deg) => (deg + 45) % 360)}
                    builtCount={sim.builtItems.length}
                    themeTokens={themeTokens}
                  />

                  <EntityInspector
                    sim={sim}
                    selectedRef={selectedRef}
                    followSelected={followSelected}
                    onToggleFollow={() => setFollowSelected((f) => !f)}
                    firstPersonMode={firstPersonMode}
                    onToggleFirstPerson={handleToggleFpv}
                    minimized={inspectorMinimized}
                    onToggleMinimize={() => setInspectorMinimized((m) => !m)}
                    onSelectEntity={handleSelectEntity}
                    onDeleteEntity={handleDeleteEntity}
                    onSparkThought={handleSparkThought}
                    onClose={() => handleSelectEntity(null)}
                    themeTokens={themeTokens}
                  />

                  <PeopleSearch
                    open={searchOpen}
                    onClose={() => setSearchOpen(false)}
                    npcs={sim.npcs}
                    selectedNpcId={selectedRef?.type === 'npc' ? selectedRef.id : null}
                    themeTokens={themeTokens}
                    onSelectNpc={(id) => {
                      handleSelectEntity({ type: 'npc', id });
                      setSearchOpen(false);
                    }}
                  />
                </>
              )}

              <StoriesDrawer
                open={storiesOpen}
                onClose={() => setStoriesOpen(false)}
                stories={combinedStories}
                notes={fbStatus.notes}
                isSignedIn={Boolean(fbStatus.user && !fbStatus.user.isAnonymous)}
                onSignIn={() => void signInHost()}
                onJumpToLocation={handleJumpToLocation}
                onPostNote={postLandmarkNote}
                themeTokens={themeTokens}
              />
            </>
          )}

          <PlayerSetupModal
            open={setupModalOpen}
            mode={setupModalMode}
            initialProfile={setupModalMode === 'edit' ? localPlayer : null}
            userDisplayName={fbStatus.user?.displayName ?? null}
            themeTokens={themeTokens}
            onCancel={() => setSetupModalOpen(false)}
            onConfirm={handleConfirmPlayerSetup}
          />

          {localPlayer && (
            <>
              <WardrobeTentModal
                open={wardrobeOpen}
                player={localPlayer}
                themeTokens={themeTokens}
                onSelectOutfit={handleSelectWardrobeOutfit}
                onClose={() => setWardrobeOpen(false)}
              />

              <SocialFriendsModal
                open={friendsOpen}
                myPlayer={localPlayer}
                myUid={myUid}
                remotePlayers={fbStatus.remotePlayers}
                friendships={fbStatus.friendships}
                inbox={fbStatus.inbox}
                themeTokens={themeTokens}
                onSignInGoogle={() => void signInHost()}
                onAddFriend={(target) => sendFriendRequest(target, localPlayer)}
                onRespondFriend={respondFriendRequest}
                onRemoveFriend={removeFriend}
                onSendInboxMessage={(recipientUid, msg) =>
                  sendInboxMessage(recipientUid, localPlayer.name, msg)
                }
                onMarkInboxRead={(id) => void markInboxRead(id)}
                onClose={() => setFriendsOpen(false)}
              />
            </>
          )}
        </>
      )}
    </main>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CampusSimulatorApp />
    </ErrorBoundary>
  );
}
