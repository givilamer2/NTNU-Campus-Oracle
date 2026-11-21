import { useCallback, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import {
  appleProvider,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from '../firebase';
import { VALID_BUILT_ITEM_TYPES } from '../sim/buildCatalog';
import {
  applyRemoteWorldSummary,
  DEFAULT_PLAYER_NEEDS,
  formatSimTime,
  mergeRemotePlayers,
  serializeWorldSummary,
  stepSimulation,
  syncBuiltItemsFromRemote,
} from '../sim/campusEngine';
import type {
  BuiltItemType,
  CampusEventType,
  CampusNoteItem,
  CampusStoryItem,
  FriendEntry,
  HumanChatEntry,
  HumanPlayerState,
  InboxMessage,
  PlacedBuildItem,
  SimulationState,
  WeatherType,
} from '../sim/types';

export interface OnlineFriendAlert {
  uid: string;
  name: string;
  playerId: string;
  atMs: number;
}

export interface FirebaseSyncStatus {
  connected: boolean;
  isLeader: boolean;
  user: User | null;
  authReady: boolean;
  hostName: string | null;
  lastSyncedAt: string | null;
  remoteStories: CampusStoryItem[];
  remoteBuilds: PlacedBuildItem[];
  notes: CampusNoteItem[];
  remotePlayers: HumanPlayerState[];
  chats: HumanChatEntry[];
  friendships: FriendEntry[];
  inbox: InboxMessage[];
  onlineFriendAlert: OnlineFriendAlert | null;
  syncError: string | null;
}

const WORLD_DOC_ID = 'alesund_main';

function createClientSessionId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `tab_${Date.now().toString(36)}_${rand}`;
}

export function buildFriendshipId(uid1: string, uid2: string): string {
  const [a, b] = uid1 < uid2 ? [uid1, uid2] : [uid2, uid1];
  return `fr_${a}_${b}`.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
}

export function useCampusFirebaseSync(
  simRef: React.MutableRefObject<SimulationState>,
  isPlaying: boolean,
  playModeActive: boolean,
  timeScale: number,
  localPlayerId: string | null,
  onRemoteTimeScale?: (nextScale: number) => void,
  onRemoteUpdate?: () => void,
  onAccountPlayerLoaded?: (player: HumanPlayerState) => void,
  onSessionTakenOver?: (playerName: string) => void,
) {
  const [status, setStatus] = useState<FirebaseSyncStatus>({
    connected: false,
    isLeader: false,
    user: null,
    authReady: false,
    hostName: null,
    lastSyncedAt: null,
    remoteStories: [],
    remoteBuilds: [],
    notes: [],
    remotePlayers: [],
    chats: [],
    friendships: [],
    inbox: [],
    onlineFriendAlert: null,
    syncError: null,
  });

  const clientIdRef = useRef<string>(createClientSessionId());
  const worldExistsRef = useRef(false);
  const remoteLeaderIdRef = useRef<string | null>(null);
  const lastRemoteSnapAtRef = useRef<number>(0);
  const lastBroadcastMsRef = useRef<number>(0);
  const hydratedInitialWorldRef = useRef(false);
  const writeInFlightRef = useRef(false);
  const publishedStoryIdsRef = useRef<Set<string>>(new Set());
  const createdPlayerIdsRef = useRef<Set<string>>(new Set());
  const playerWriteInFlightRef = useRef<Set<string>>(new Set());
  const pendingPlayerWriteRef = useRef<
    Map<string, { player: HumanPlayerState; includeProfileFields: boolean }>
  >(new Map());
  const lastPlayerSyncMsRef = useRef<number>(0);
  const localPlayerIdRef = useRef<string | null>(localPlayerId);
  const playModeActiveRef = useRef(playModeActive);
  const remotePlayersRef = useRef<HumanPlayerState[]>([]);
  const prevFriendOnlineRef = useRef<Map<string, boolean>>(new Map());
  const hydratedAccountUidRef = useRef<string | null>(null);

  const isPlayingRef = useRef(isPlaying);
  const timeScaleRef = useRef(timeScale);
  const onRemoteTimeScaleRef = useRef(onRemoteTimeScale);
  const onRemoteUpdateRef = useRef(onRemoteUpdate);
  const onAccountPlayerLoadedRef = useRef(onAccountPlayerLoaded);
  const onSessionTakenOverRef = useRef(onSessionTakenOver);

  useEffect(() => {
    localPlayerIdRef.current = localPlayerId;
  }, [localPlayerId]);

  useEffect(() => {
    playModeActiveRef.current = playModeActive;
  }, [playModeActive]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    timeScaleRef.current = timeScale;
  }, [timeScale]);

  useEffect(() => {
    onRemoteTimeScaleRef.current = onRemoteTimeScale;
  }, [onRemoteTimeScale]);

  useEffect(() => {
    onRemoteUpdateRef.current = onRemoteUpdate;
  }, [onRemoteUpdate]);

  useEffect(() => {
    onAccountPlayerLoadedRef.current = onAccountPlayerLoaded;
  }, [onAccountPlayerLoaded]);

  useEffect(() => {
    onSessionTakenOverRef.current = onSessionTakenOver;
  }, [onSessionTakenOver]);

  // 1. Test connection + subscribe to Auth
  useEffect(() => {
    void testFirestoreConnection().then((ok) => {
      setStatus((prev) => ({ ...prev, connected: ok }));
    });

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (!user) {
        hydratedAccountUidRef.current = null;
      }
      setStatus((prev) => ({ ...prev, user, authReady: true }));
    });
    return () => unsubAuth();
  }, []);

  // Reconcile friend online status + trigger friend online notifications
  const rebuildFriendshipsWithOnline = useCallback(
    (
      rawDocs: Map<string, Record<string, unknown>>,
      players: HumanPlayerState[],
      myUid: string,
    ): FriendEntry[] => {
      const now = Date.now();
      const entries: FriendEntry[] = [];
      let alertCandidate: OnlineFriendAlert | null = null;

      rawDocs.forEach((raw, docId) => {
        const userAUid = String(raw.userAUid || '');
        const userBUid = String(raw.userBUid || '');
        if (!userAUid || !userBUid) return;
        const amA = userAUid === myUid;
        const otherUid = amA ? userBUid : userAUid;
        const otherName = amA ? String(raw.userBName || 'Friend') : String(raw.userAName || 'Friend');
        const otherPlayerId = amA
          ? String(raw.userBPlayerId || '')
          : String(raw.userAPlayerId || '');
        const frStatus = (raw.status as 'pending' | 'accepted') || 'pending';
        const requesterUid = String(raw.requesterUid || userAUid);

        const matchPlayer = players.find(
          (p) => p.ownerUid === otherUid || (otherPlayerId && p.playerId === otherPlayerId),
        );
        const isOnline = Boolean(
          matchPlayer &&
            matchPlayer.isHumanControlled &&
            now - matchPlayer.updatedMs < 30000,
        );

        if (frStatus === 'accepted') {
          const prevOnline = prevFriendOnlineRef.current.get(otherUid);
          if (prevOnline === false && isOnline) {
            alertCandidate = {
              uid: otherUid,
              name: matchPlayer?.name || otherName,
              playerId: matchPlayer?.playerId || otherPlayerId,
              atMs: now,
            };
          }
          prevFriendOnlineRef.current.set(otherUid, isOnline);
        }

        entries.push({
          friendshipId: String(raw.friendshipId || docId),
          otherUid,
          otherName: matchPlayer?.name || otherName,
          otherPlayerId: matchPlayer?.playerId || otherPlayerId,
          status: frStatus,
          requesterUid,
          online: isOnline,
          lastSeenMs: matchPlayer?.updatedMs ?? 0,
        });
      });

      if (alertCandidate) {
        const alert: OnlineFriendAlert = alertCandidate;
        setStatus((prev) => ({ ...prev, onlineFriendAlert: alert }));
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          window.Notification.permission === 'granted'
        ) {
          try {
            new window.Notification('NTNU Ålesund — Friend Online', {
              body: `${alert.name} just hopped into Play Mode on campus!`,
              icon: '/pwa-192x192.png',
            });
          } catch {
            // ignore Notification errors on restricted contexts
          }
        }
      }

      return entries.sort((a, b) => {
        if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
        if (a.online !== b.online) return a.online ? -1 : 1;
        return a.otherName.localeCompare(b.otherName);
      });
    },
    [],
  );

  // 2. Real-time MMORPG World & Collection Listeners (public, login-free)
  useEffect(() => {
    const worldPath = `campus_worlds/${WORLD_DOC_ID}`;
    const unsubWorld = onSnapshot(
      doc(db, 'campus_worlds', WORLD_DOC_ID),
      (snap) => {
        setStatus((prev) => ({ ...prev, connected: true, syncError: null }));
        if (!snap.exists()) {
          worldExistsRef.current = false;
          remoteLeaderIdRef.current = null;
          return;
        }
        worldExistsRef.current = true;
        const data = snap.data() as {
          simMinuteOfDay?: number;
          dayCount?: number;
          timeScale?: number;
          weather?: WeatherType;
          activeEvent?: CampusEventType;
          hostUid?: string;
          hostName?: string;
          leaderId?: string;
          npcSummary?: string;
          updatedAt?: Timestamp;
        };

        const incomingLeader = data.leaderId || null;
        remoteLeaderIdRef.current = incomingLeader;
        lastRemoteSnapAtRef.current = Date.now();
        const isMeLeader = incomingLeader === clientIdRef.current;

        if (!hydratedInitialWorldRef.current || !isMeLeader) {
          const isFirstJoin = !hydratedInitialWorldRef.current;
          hydratedInitialWorldRef.current = true;
          applyRemoteWorldSummary(simRef.current, data, !isFirstJoin);

          if (typeof data.timeScale === 'number' && data.timeScale !== timeScaleRef.current) {
            onRemoteTimeScaleRef.current?.(data.timeScale);
          }

          if (isFirstJoin && data.updatedAt?.toMillis && (data.timeScale ?? 1) > 0) {
            const lagSec = Math.min(3.0, Math.max(0, (Date.now() - data.updatedAt.toMillis()) / 1000));
            const steps = Math.floor(lagSec / 0.05);
            for (let k = 0; k < steps; k++) {
              stepSimulation(simRef.current, 0.05, data.timeScale ?? 1);
            }
          }

          onRemoteUpdateRef.current?.();
        }

        setStatus((prev) => ({
          ...prev,
          isLeader: isMeLeader,
          hostName: data.hostName ?? null,
          lastSyncedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        }));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, worldPath);
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'Sync paused',
          }));
        }
      },
    );

    const buildsQuery = query(
      collection(db, 'campus_builds'),
      where('isPublic', '==', true),
      limit(80),
    );
    const unsubBuilds = onSnapshot(
      buildsQuery,
      (snap) => {
        const list: PlacedBuildItem[] = snap.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            const ts = raw.createdAt as Timestamp | undefined;
            const rawType = String(raw.itemType || 'bench');
            const itemType: BuiltItemType = VALID_BUILT_ITEM_TYPES.has(rawType)
              ? (rawType as BuiltItemType)
              : 'bench';
            return {
              id: String(raw.buildId || d.id),
              itemType,
              x: Number(raw.worldX ?? 0),
              z: Number(raw.worldZ ?? 0),
              rotation: Number(raw.rotation ?? 0),
              builderName: String(raw.builderName || 'Campus Guest'),
              createdMs: ts?.toMillis ? ts.toMillis() : Date.now(),
            };
          })
          .sort((a, b) => a.createdMs - b.createdMs);

        syncBuiltItemsFromRemote(simRef.current, list);
        onRemoteUpdateRef.current?.();
        setStatus((prev) => ({ ...prev, remoteBuilds: list }));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'campus_builds');
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'Builds listener error',
          }));
        }
      },
    );

    const storiesQuery = query(
      collection(db, 'campus_stories'),
      where('isPublic', '==', true),
      limit(30),
    );
    const unsubStories = onSnapshot(
      storiesQuery,
      (snap) => {
        const list: CampusStoryItem[] = snap.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            const ts = raw.createdAt as Timestamp | undefined;
            return {
              id: String(raw.storyId || d.id),
              category: (raw.category as CampusStoryItem['category']) || 'study',
              npcIds: [],
              npcNames: String(raw.npcNames || 'Campus'),
              textNo: String(raw.textNo || ''),
              textEn: String(raw.textEn || ''),
              simTimeLabel: String(raw.simTimeLabel || '10:00'),
              worldX: Number(raw.worldX ?? 0),
              worldZ: Number(raw.worldZ ?? 0),
              createdMs: ts?.toMillis ? ts.toMillis() : Date.now(),
            };
          })
          .sort((a, b) => b.createdMs - a.createdMs)
          .slice(0, 24);
        setStatus((prev) => ({ ...prev, remoteStories: list }));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'campus_stories');
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'Stories listener error',
          }));
        }
      },
    );

    const notesQuery = query(
      collection(db, 'campus_notes'),
      where('isPublic', '==', true),
      limit(20),
    );
    const unsubNotes = onSnapshot(
      notesQuery,
      (snap) => {
        const list: CampusNoteItem[] = snap.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            const ts = raw.createdAt as Timestamp | undefined;
            return {
              noteId: String(raw.noteId || d.id),
              authorUid: String(raw.authorUid || ''),
              authorName: String(raw.authorName || 'Campus Guest'),
              targetLandmark: String(raw.targetLandmark || 'Campus'),
              message: String(raw.message || ''),
              createdAtLabel: ts?.toDate
                ? ts.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : 'Just now',
              _ms: ts?.toMillis ? ts.toMillis() : Date.now(),
            };
          })
          .sort((a, b) => b._ms - a._ms)
          .map(({ _ms: _, ...rest }) => rest);
        setStatus((prev) => ({ ...prev, notes: list }));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'campus_notes');
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'Notes listener error',
          }));
        }
      },
    );

    const playersQuery = query(
      collection(db, 'campus_players'),
      where('isPublic', '==', true),
      limit(40),
    );
    const unsubPlayers = onSnapshot(
      playersQuery,
      (snap) => {
        const list: HumanPlayerState[] = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          const ts = raw.updatedAt as Timestamp | undefined;
          const pid = String(raw.playerId || d.id);
          createdPlayerIdsRef.current.add(pid);
          return {
            playerId: pid,
            name: String(raw.name || 'Campus Player'),
            gender: (raw.gender as HumanPlayerState['gender']) || 'Non-binary',
            age: Number(raw.age ?? 22),
            birthday: String(raw.birthday || 'May 17, 2004'),
            orientation: (raw.orientation as HumanPlayerState['orientation']) || 'Straight',
            role: String(raw.role || 'Campus Student'),
            roleNo: String(raw.roleNo || 'NTNU-student'),
            lifeGoalEn: String(raw.lifeGoalEn || 'Explore NTNU Ålesund'),
            lifeGoalNo: String(raw.lifeGoalNo || 'Utforske NTNU Ålesund'),
            personality: {
              extraversion: Number(raw.extraversion ?? 0.6),
              conscientiousness: Number(raw.conscientiousness ?? 0.6),
              curiosity: Number(raw.curiosity ?? 0.7),
              spontaneity: Number(raw.spontaneity ?? 0.5),
              dramaProneness: Number(raw.dramaProneness ?? 0.3),
            },
            appearance: {
              jacketColor: String(raw.jacketColor || '#2c8e99'),
              pantsColor: String(raw.pantsColor || '#1e293b'),
              hairColor: String(raw.hairColor || '#4a3525'),
              skinColor: String(raw.skinColor || '#f2c9ac'),
              accentColor: String(raw.accentColor || '#f59e0b'),
              fashionStyle: (raw.fashionStyle as HumanPlayerState['appearance']['fashionStyle']) || 'nordic_chic',
              hairStyle: (raw.hairStyle as HumanPlayerState['appearance']['hairStyle']) || 'short',
              hasBackpack: Boolean(raw.hasBackpack),
              hasBeanie: Boolean(raw.hasBeanie),
              hasScarf: Boolean(raw.hasScarf),
              hasSkirt: Boolean(raw.hasSkirt),
              heightScale: Number(raw.heightScale ?? 1.0),
            },
            outfitId: raw.outfitId ? String(raw.outfitId) : undefined,
            isHumanControlled: Boolean(raw.isHumanControlled),
            ownerUid: String(raw.ownerUid || 'guest'),
            activeSessionId: raw.activeSessionId ? String(raw.activeSessionId) : undefined,
            x: Number(raw.x ?? 4),
            z: Number(raw.z ?? 34),
            vx: 0,
            vz: 0,
            facing: Number(raw.facing ?? 0),
            jumpY: 0,
            jumpVy: 0,
            walkDist: 0,
            activity: (raw.activity as HumanPlayerState['activity']) || 'walking',
            activityTargetId: raw.activityTargetId ? String(raw.activityTargetId) : null,
            activityTimer: 0,
            carSpeed: 0,
            needs: {
              hunger: Number(raw.hunger ?? DEFAULT_PLAYER_NEEDS.hunger),
              energy: Number(raw.energy ?? DEFAULT_PLAYER_NEEDS.energy),
              caffeine: Number(raw.caffeine ?? DEFAULT_PLAYER_NEEDS.caffeine),
              social: Number(raw.social ?? DEFAULT_PLAYER_NEEDS.social),
              fun: Number(raw.fun ?? DEFAULT_PLAYER_NEEDS.fun),
            },
            chatMessage: raw.chatMessage ? String(raw.chatMessage) : null,
            chatSentAtMs: Number(raw.chatSentAtMs ?? 0),
            arrivalProgress: Number(raw.arrivalProgress ?? 1),
            arrivalCarX: Number(raw.x ?? 4),
            arrivalCarZ: Number(raw.z ?? 34),
            arrivalCarAngle: 0,
            thoughtNo: 'Utforsker campus!',
            thoughtEn: 'Exploring campus!',
            targetX: Number(raw.x ?? 4),
            targetZ: Number(raw.z ?? 34),
            waypoints: [],
            stateTimer: 2,
            updatedMs: ts?.toMillis ? ts.toMillis() : Date.now(),
          };
        });

        remotePlayersRef.current = list;

        // Check Single-Session Lockout if another device took control of our character
        const currentUid = auth.currentUser?.uid || null;
        const activePid = localPlayerIdRef.current;
        if (currentUid && activePid && playModeActiveRef.current) {
          const mineRemote = list.find(
            (p) => p.playerId === activePid && p.ownerUid === currentUid,
          );
          if (
            mineRemote &&
            mineRemote.isHumanControlled &&
            mineRemote.activeSessionId &&
            mineRemote.activeSessionId !== clientIdRef.current
          ) {
            onSessionTakenOverRef.current?.(mineRemote.name);
          }
        }

        // Auto-load account-wide character when signed in across devices
        if (
          currentUid &&
          !auth.currentUser?.isAnonymous &&
          !activePid &&
          hydratedAccountUidRef.current !== currentUid
        ) {
          const accountChar = list.find((p) => p.ownerUid === currentUid);
          if (accountChar) {
            hydratedAccountUidRef.current = currentUid;
            onAccountPlayerLoadedRef.current?.(accountChar);
          }
        }

        mergeRemotePlayers(simRef.current, list, localPlayerIdRef.current);
        onRemoteUpdateRef.current?.();
        setStatus((prev) => ({ ...prev, remotePlayers: list }));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'campus_players');
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'Players listener error',
          }));
        }
      },
    );

    const chatsQuery = query(
      collection(db, 'campus_chats'),
      where('isPublic', '==', true),
      limit(35),
    );
    const unsubChats = onSnapshot(
      chatsQuery,
      (snap) => {
        const list: HumanChatEntry[] = snap.docs
          .map((d) => {
            const raw = d.data() as Record<string, unknown>;
            const ts = raw.createdAt as Timestamp | undefined;
            return {
              chatId: String(raw.chatId || d.id),
              playerId: String(raw.playerId || ''),
              senderName: String(raw.senderName || 'Player'),
              message: String(raw.message || ''),
              audioDataUrl: typeof raw.audioData === 'string' ? raw.audioData : null,
              audioDurationMs: typeof raw.audioDurationMs === 'number' ? raw.audioDurationMs : undefined,
              worldX: Number(raw.worldX ?? 0),
              worldZ: Number(raw.worldZ ?? 0),
              createdMs: ts?.toMillis ? ts.toMillis() : Date.now(),
            };
          })
          .sort((a, b) => b.createdMs - a.createdMs)
          .slice(0, 25);
        setStatus((prev) => ({ ...prev, chats: list }));
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'campus_chats');
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'Chats listener error',
          }));
        }
      },
    );

    return () => {
      unsubWorld();
      unsubBuilds();
      unsubStories();
      unsubNotes();
      unsubPlayers();
      unsubChats();
    };
  }, [simRef]);

  // 3. Account-wide auto-hydration when user signs in AFTER initial players snapshot
  useEffect(() => {
    const uid = status.user && !status.user.isAnonymous ? status.user.uid : null;
    if (!uid || localPlayerId || hydratedAccountUidRef.current === uid) return;
    const found = status.remotePlayers.find((p) => p.ownerUid === uid);
    if (found) {
      hydratedAccountUidRef.current = uid;
      onAccountPlayerLoadedRef.current?.(found);
    }
  }, [localPlayerId, status.remotePlayers, status.user]);

  // 4. Signed-in Friendships & Direct Inbox Listeners
  useEffect(() => {
    const uid = status.user && !status.user.isAnonymous ? status.user.uid : null;
    if (!uid) {
      prevFriendOnlineRef.current.clear();
      setStatus((prev) => ({ ...prev, friendships: [], inbox: [], onlineFriendAlert: null }));
      return;
    }

    const frMapA = new Map<string, Record<string, unknown>>();
    const frMapB = new Map<string, Record<string, unknown>>();
    const syncFriendsState = () => {
      const merged = new Map<string, Record<string, unknown>>([...frMapA, ...frMapB]);
      const list = rebuildFriendshipsWithOnline(merged, remotePlayersRef.current, uid);
      setStatus((prev) => ({ ...prev, friendships: list }));
    };

    const unsubFrA = onSnapshot(
      query(collection(db, 'campus_friendships'), where('userAUid', '==', uid), limit(40)),
      (snap) => {
        frMapA.clear();
        snap.docs.forEach((d) => frMapA.set(d.id, d.data() as Record<string, unknown>));
        syncFriendsState();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'campus_friendships');
        } catch {
          // non-fatal
        }
      },
    );

    const unsubFrB = onSnapshot(
      query(collection(db, 'campus_friendships'), where('userBUid', '==', uid), limit(40)),
      (snap) => {
        frMapB.clear();
        snap.docs.forEach((d) => frMapB.set(d.id, d.data() as Record<string, unknown>));
        syncFriendsState();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'campus_friendships');
        } catch {
          // non-fatal
        }
      },
    );

    const inboxRecMap = new Map<string, InboxMessage>();
    const inboxSentMap = new Map<string, InboxMessage>();
    const parseInboxDoc = (d: { id: string; data: () => Record<string, unknown> }): InboxMessage => {
      const raw = d.data();
      const ts = raw.createdAt as Timestamp | undefined;
      return {
        messageId: String(raw.messageId || d.id),
        senderUid: String(raw.senderUid || ''),
        senderName: String(raw.senderName || 'Player'),
        recipientUid: String(raw.recipientUid || ''),
        message: String(raw.message || ''),
        read: Boolean(raw.read),
        createdAtLabel: ts?.toDate
          ? ts.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : 'Just now',
        createdMs: ts?.toMillis ? ts.toMillis() : Date.now(),
      };
    };
    const syncInboxState = () => {
      const merged = new Map<string, InboxMessage>([...inboxSentMap, ...inboxRecMap]);
      const list = Array.from(merged.values()).sort((a, b) => b.createdMs - a.createdMs);
      setStatus((prev) => ({ ...prev, inbox: list }));
    };

    const unsubInboxRec = onSnapshot(
      query(collection(db, 'campus_inbox'), where('recipientUid', '==', uid), limit(40)),
      (snap) => {
        inboxRecMap.clear();
        snap.docs.forEach((d) =>
          inboxRecMap.set(d.id, parseInboxDoc(d as { id: string; data: () => Record<string, unknown> })),
        );
        syncInboxState();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'campus_inbox');
        } catch {
          // non-fatal
        }
      },
    );

    const unsubInboxSent = onSnapshot(
      query(collection(db, 'campus_inbox'), where('senderUid', '==', uid), limit(30)),
      (snap) => {
        inboxSentMap.clear();
        snap.docs.forEach((d) =>
          inboxSentMap.set(d.id, parseInboxDoc(d as { id: string; data: () => Record<string, unknown> })),
        );
        syncInboxState();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'campus_inbox');
        } catch {
          // non-fatal
        }
      },
    );

    return () => {
      unsubFrA();
      unsubFrB();
      unsubInboxRec();
      unsubInboxSent();
    };
  }, [rebuildFriendshipsWithOnline, status.user]);

  // Also refresh online badges on friendships whenever remotePlayers ticks
  useEffect(() => {
    const uid = status.user && !status.user.isAnonymous ? status.user.uid : null;
    if (!uid || status.friendships.length === 0) return;
    const now = Date.now();
    let changed = false;
    let alertCandidate: OnlineFriendAlert | null = null;
    const nextList = status.friendships.map((f) => {
      const matchPlayer = status.remotePlayers.find(
        (p) => p.ownerUid === f.otherUid || (f.otherPlayerId && p.playerId === f.otherPlayerId),
      );
      const nextOnline = Boolean(
        matchPlayer && matchPlayer.isHumanControlled && now - matchPlayer.updatedMs < 30000,
      );
      if (nextOnline !== f.online) changed = true;
      if (f.status === 'accepted') {
        const prevOnline = prevFriendOnlineRef.current.get(f.otherUid);
        if (prevOnline === false && nextOnline) {
          alertCandidate = {
            uid: f.otherUid,
            name: matchPlayer?.name || f.otherName,
            playerId: matchPlayer?.playerId || f.otherPlayerId,
            atMs: now,
          };
        }
        prevFriendOnlineRef.current.set(f.otherUid, nextOnline);
      }
      return {
        ...f,
        otherName: matchPlayer?.name || f.otherName,
        otherPlayerId: matchPlayer?.playerId || f.otherPlayerId,
        online: nextOnline,
        lastSeenMs: matchPlayer?.updatedMs ?? f.lastSeenMs,
      };
    });

    if (changed || alertCandidate) {
      if (
        alertCandidate &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted'
      ) {
        const al: OnlineFriendAlert = alertCandidate;
        try {
          new window.Notification('NTNU Ålesund — Friend Online', {
            body: `${al.name} is now in Play Mode!`,
            icon: '/pwa-192x192.png',
          });
        } catch {
          // ignore
        }
      }
      setStatus((prev) => ({
        ...prev,
        friendships: nextList,
        onlineFriendAlert: alertCandidate || prev.onlineFriendAlert,
      }));
    }
  }, [status.friendships, status.remotePlayers, status.user]);

  const signInHost = useCallback(async () => {
    setStatus((prev) => ({ ...prev, syncError: null }));
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setStatus((prev) => ({
        ...prev,
        syncError: err instanceof Error ? err.message : 'Google sign-in cancelled',
      }));
    }
  }, []);

  const signInApple = useCallback(async () => {
    setStatus((prev) => ({ ...prev, syncError: null }));
    try {
      await signInWithPopup(auth, appleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const msg =
        code === 'auth/operation-not-allowed'
          ? 'Apple Sign-In needs to be enabled in Firebase Console (Authentication → Sign-in method → Apple).'
          : err instanceof Error
            ? err.message
            : 'Apple sign-in cancelled';
      setStatus((prev) => ({
        ...prev,
        syncError: msg,
      }));
    }
  }, []);

  const signOutHost = useCallback(async () => {
    await signOut(auth);
  }, []);

  const clearSyncError = useCallback(() => {
    setStatus((prev) => ({ ...prev, syncError: null }));
  }, []);

  const dismissFriendAlert = useCallback(() => {
    setStatus((prev) => ({ ...prev, onlineFriendAlert: null }));
  }, []);

  const getActor = () => {
    const user = auth.currentUser;
    return {
      uid: user ? user.uid : 'guest',
      name: (user?.displayName || 'Campus Guest').slice(0, 48),
    };
  };

  // Broadcast complete MMORPG world state
  const broadcastWorldSnapshot = useCallback(
    async (force = false, overrideTimeScale?: number) => {
      const now = Date.now();
      const myId = clientIdRef.current;
      const leaderIsFree =
        !worldExistsRef.current ||
        !remoteLeaderIdRef.current ||
        remoteLeaderIdRef.current === myId ||
        now - lastRemoteSnapAtRef.current > 4500;

      if (!force && !leaderIsFree) return;
      if (!force && writeInFlightRef.current) return;

      const minGap = timeScaleRef.current === 0 ? 4000 : 1400;
      if (!force && now - lastBroadcastMsRef.current < minGap) return;

      lastBroadcastMsRef.current = now;
      writeInFlightRef.current = true;
      remoteLeaderIdRef.current = myId;

      const sim = simRef.current;
      const busOccupancyTotal = Math.max(
        0,
        Math.min(120, sim.buses.reduce((acc, b) => acc + b.passengerIds.length, 0)),
      );
      const populationCount = Math.max(1, Math.min(200, sim.npcs.length || 1));
      const simMinute = Number.isFinite(sim.simMinuteOfDay)
        ? Math.max(0, Math.min(1440, Math.round(sim.simMinuteOfDay * 10) / 10))
        : 600;
      const dayCount = Number.isFinite(sim.dayCount)
        ? Math.max(1, Math.min(1000000, Math.round(sim.dayCount)))
        : 1;
      const actor = getActor();
      const npcSummary = serializeWorldSummary(sim);
      const effectiveScale = Math.max(
        0,
        Math.min(4, overrideTimeScale !== undefined ? overrideTimeScale : timeScaleRef.current),
      );
      const worldPath = `campus_worlds/${WORLD_DOC_ID}`;
      const worldDocRef = doc(db, 'campus_worlds', WORLD_DOC_ID);
      let attemptedCreate = false;

      try {
        if (!worldExistsRef.current) {
          const snap = await getDoc(worldDocRef);
          if (snap.exists()) {
            worldExistsRef.current = true;
          }
        }

        if (!worldExistsRef.current) {
          attemptedCreate = true;
          await setDoc(worldDocRef, {
            worldId: WORLD_DOC_ID,
            isPublic: true,
            simMinuteOfDay: simMinute,
            dayCount,
            timeScale: effectiveScale,
            weather: sim.weather,
            activeEvent: sim.activeEvent,
            populationCount,
            busOccupancyTotal,
            hostUid: actor.uid,
            hostName: actor.name,
            leaderId: myId,
            npcSummary,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          worldExistsRef.current = true;
        } else {
          await updateDoc(worldDocRef, {
            simMinuteOfDay: simMinute,
            dayCount,
            timeScale: effectiveScale,
            weather: sim.weather,
            activeEvent: sim.activeEvent,
            populationCount,
            busOccupancyTotal,
            hostUid: actor.uid,
            hostName: actor.name,
            leaderId: myId,
            npcSummary,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        try {
          handleFirestoreError(
            err,
            attemptedCreate ? OperationType.CREATE : OperationType.UPDATE,
            worldPath,
          );
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'World sync failed',
          }));
        }
      } finally {
        writeInFlightRef.current = false;
      }
    },
    [simRef],
  );

  const publishBuildItem = useCallback(async (item: PlacedBuildItem) => {
    const safeId = item.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80);
    const path = `campus_builds/${safeId}`;
    const actor = getActor();
    try {
      await setDoc(doc(db, 'campus_builds', safeId), {
        buildId: safeId,
        isPublic: true,
        itemType: item.itemType,
        worldX: Math.max(-125, Math.min(125, item.x)),
        worldZ: Math.max(-125, Math.min(125, item.z)),
        rotation: Math.max(-6.3, Math.min(6.3, item.rotation)),
        builderUid: actor.uid,
        builderName: actor.name,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, path);
      } catch (wrapped) {
        setStatus((prev) => ({
          ...prev,
          syncError: wrapped instanceof Error ? wrapped.message : 'Build sync failed',
        }));
      }
    }
  }, []);

  const updateBuildItemPosition = useCallback(
    async (buildId: string, x: number, z: number, rotation = 0) => {
      const safeId = buildId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80);
      const path = `campus_builds/${safeId}`;
      try {
        await updateDoc(doc(db, 'campus_builds', safeId), {
          worldX: Math.max(-125, Math.min(125, x)),
          worldZ: Math.max(-125, Math.min(125, z)),
          rotation: Math.max(-6.3, Math.min(6.3, rotation)),
        });
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.UPDATE, path);
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'Move build sync failed',
          }));
        }
      }
    },
    [],
  );

  const deleteBuildItem = useCallback(async (buildId: string) => {
    const safeId = buildId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80);
    const path = `campus_builds/${safeId}`;
    try {
      await deleteDoc(doc(db, 'campus_builds', safeId));
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, path);
      } catch (wrapped) {
        setStatus((prev) => ({
          ...prev,
          syncError: wrapped instanceof Error ? wrapped.message : 'Build delete failed',
        }));
      }
    }
  }, []);

  const publishStory = useCallback(async (story: CampusStoryItem) => {
    const safeId = story.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80);
    if (publishedStoryIdsRef.current.has(safeId)) return;
    publishedStoryIdsRef.current.add(safeId);

    const path = `campus_stories/${safeId}`;
    const actor = getActor();
    try {
      const storyRef = doc(db, 'campus_stories', safeId);
      const existingSnap = await getDoc(storyRef);
      if (existingSnap.exists()) return;

      await setDoc(storyRef, {
        storyId: safeId,
        isPublic: true,
        authorUid: actor.uid,
        authorName: actor.name,
        category: story.category,
        npcNames: story.npcNames.slice(0, 100),
        textNo: story.textNo.slice(0, 220),
        textEn: story.textEn.slice(0, 220),
        simTimeLabel: story.simTimeLabel.slice(0, 20),
        worldX: Math.max(-250, Math.min(250, story.worldX)),
        worldZ: Math.max(-250, Math.min(250, story.worldZ)),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, path);
      } catch (wrapped) {
        setStatus((prev) => ({
          ...prev,
          syncError: wrapped instanceof Error ? wrapped.message : 'Story sync failed',
        }));
      }
    }
  }, []);

  const postLandmarkNote = useCallback(async (targetLandmark: string, message: string) => {
    const trimmed = message.trim();
    if (!trimmed) return false;

    const noteId = `note_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const path = `campus_notes/${noteId}`;
    const actor = getActor();
    try {
      await setDoc(doc(db, 'campus_notes', noteId), {
        noteId,
        isPublic: true,
        authorUid: actor.uid,
        authorName: actor.name,
        targetLandmark: targetLandmark.slice(0, 60),
        message: trimmed.slice(0, 240),
        createdAt: serverTimestamp(),
      });
      return true;
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, path);
      } catch (wrapped) {
        setStatus((prev) => ({
          ...prev,
          syncError: wrapped instanceof Error ? wrapped.message : 'Note failed',
        }));
      }
      return false;
    }
  }, []);

  const publishOrUpdatePlayer = useCallback(
    async (player: HumanPlayerState, includeProfileFields = false) => {
      const safeId = player.playerId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80);
      if (playerWriteInFlightRef.current.has(safeId)) {
        const prevPending = pendingPlayerWriteRef.current.get(safeId);
        pendingPlayerWriteRef.current.set(safeId, {
          player,
          includeProfileFields: includeProfileFields || Boolean(prevPending?.includeProfileFields),
        });
        return;
      }

      playerWriteInFlightRef.current.add(safeId);
      const path = `campus_players/${safeId}`;
      const actor = getActor();
      const docRef = doc(db, 'campus_players', safeId);

      const clampCoord = (n: number) =>
        Number.isFinite(n) ? Math.round(Math.max(-130, Math.min(130, n)) * 100) / 100 : 0;
      const clampUnit = (n: number) =>
        Number.isFinite(n) ? Math.round(Math.max(0, Math.min(1, n)) * 100) / 100 : 0.5;
      const clampNeed = (n: number | undefined, fallback: number) => {
        const val = n ?? fallback;
        return Number.isFinite(val) ? Math.round(Math.max(0, Math.min(100, val)) * 10) / 10 : fallback;
      };
      const safeFacing = Number.isFinite(player.facing)
        ? Math.max(-7, Math.min(7, Math.round(player.facing * 100) / 100))
        : 0;
      const sessionId = player.isHumanControlled
        ? clientIdRef.current
        : (player.activeSessionId || '').slice(0, 64);

      if (player.isHumanControlled) {
        player.activeSessionId = clientIdRef.current;
      }

      const needs = player.needs || DEFAULT_PLAYER_NEEDS;

      const profileFields = {
        name: (player.name.trim() || 'Campus Player').slice(0, 48),
        gender: player.gender,
        age: Number.isFinite(player.age) ? Math.max(18, Math.min(99, Math.round(player.age))) : 22,
        birthday: (player.birthday.trim() || 'May 17, 2004').slice(0, 32),
        orientation: player.orientation,
        role: (player.role.trim() || 'Campus Student').slice(0, 60),
        roleNo: (player.roleNo.trim() || 'NTNU-student').slice(0, 60),
        lifeGoalEn: (player.lifeGoalEn.trim() || 'Explore NTNU Ålesund').slice(0, 120),
        lifeGoalNo: (player.lifeGoalNo.trim() || 'Utforske NTNU Ålesund').slice(0, 120),
        jacketColor: (player.appearance.jacketColor || '#2c8e99').slice(0, 16),
        pantsColor: (player.appearance.pantsColor || '#1e293b').slice(0, 16),
        hairColor: (player.appearance.hairColor || '#4a3525').slice(0, 16),
        skinColor: (player.appearance.skinColor || '#f2c9ac').slice(0, 16),
        accentColor: (player.appearance.accentColor || '#f59e0b').slice(0, 16),
        fashionStyle: player.appearance.fashionStyle,
        hairStyle: player.appearance.hairStyle,
        hasBackpack: Boolean(player.appearance.hasBackpack),
        hasBeanie: Boolean(player.appearance.hasBeanie),
        hasScarf: Boolean(player.appearance.hasScarf),
        hasSkirt: Boolean(player.appearance.hasSkirt),
        heightScale: Number.isFinite(player.appearance.heightScale)
          ? Math.max(0.8, Math.min(1.25, player.appearance.heightScale))
          : 1.0,
        extraversion: clampUnit(player.personality.extraversion),
        conscientiousness: clampUnit(player.personality.conscientiousness),
        curiosity: clampUnit(player.personality.curiosity),
        spontaneity: clampUnit(player.personality.spontaneity),
        dramaProneness: clampUnit(player.personality.dramaProneness),
      };

      let attemptedCreate = false;
      try {
        let exists = createdPlayerIdsRef.current.has(safeId);
        if (!exists) {
          const snap = await getDoc(docRef);
          exists = snap.exists();
          if (exists) createdPlayerIdsRef.current.add(safeId);
        }

        if (!exists) {
          attemptedCreate = true;
          await setDoc(docRef, {
            playerId: safeId,
            isPublic: true,
            ownerUid: actor.uid,
            isHumanControlled: player.isHumanControlled,
            ...profileFields,
            outfitId: (player.outfitId || '').slice(0, 48),
            activeSessionId: sessionId,
            hunger: clampNeed(needs.hunger, 85),
            energy: clampNeed(needs.energy, 85),
            caffeine: clampNeed(needs.caffeine, 70),
            social: clampNeed(needs.social, 75),
            fun: clampNeed(needs.fun, 80),
            x: clampCoord(player.x),
            z: clampCoord(player.z),
            facing: safeFacing,
            activity: player.activity,
            activityTargetId: (player.activityTargetId || '').slice(0, 80),
            chatMessage: (player.chatMessage || '').slice(0, 160),
            chatSentAtMs: Number.isFinite(player.chatSentAtMs) ? Math.max(0, player.chatSentAtMs) : 0,
            arrivalProgress: clampUnit(player.arrivalProgress),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          createdPlayerIdsRef.current.add(safeId);
        } else {
          await updateDoc(docRef, {
            isHumanControlled: player.isHumanControlled,
            ...(includeProfileFields ? profileFields : {}),
            outfitId: (player.outfitId || '').slice(0, 48),
            activeSessionId: sessionId,
            hunger: clampNeed(needs.hunger, 85),
            energy: clampNeed(needs.energy, 85),
            caffeine: clampNeed(needs.caffeine, 70),
            social: clampNeed(needs.social, 75),
            fun: clampNeed(needs.fun, 80),
            x: clampCoord(player.x),
            z: clampCoord(player.z),
            facing: safeFacing,
            activity: player.activity,
            activityTargetId: (player.activityTargetId || '').slice(0, 80),
            chatMessage: (player.chatMessage || '').slice(0, 160),
            chatSentAtMs: Number.isFinite(player.chatSentAtMs) ? Math.max(0, player.chatSentAtMs) : 0,
            arrivalProgress: clampUnit(player.arrivalProgress),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        try {
          handleFirestoreError(
            err,
            attemptedCreate ? OperationType.CREATE : OperationType.UPDATE,
            path,
          );
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'Player sync failed',
          }));
        }
      } finally {
        playerWriteInFlightRef.current.delete(safeId);
        const queued = pendingPlayerWriteRef.current.get(safeId);
        if (queued) {
          pendingPlayerWriteRef.current.delete(safeId);
          void publishOrUpdatePlayer(queued.player, queued.includeProfileFields);
        }
      }
    },
    [],
  );

  const syncLocalPlayerThrottle = useCallback(() => {
    const pid = localPlayerIdRef.current;
    if (!pid) return;
    const now = Date.now();
    if (now - lastPlayerSyncMsRef.current < 480) return;
    const localPlayer = simRef.current.players.find((p) => p.playerId === pid);
    if (!localPlayer) return;
    lastPlayerSyncMsRef.current = now;
    void publishOrUpdatePlayer(localPlayer);
  }, [publishOrUpdatePlayer, simRef]);

  const sendCampusChat = useCallback(
    async (
      player: HumanPlayerState,
      message: string,
      audioDataUrl?: string | null,
      audioDurationMs?: number,
    ) => {
      const cleanMsg = (message.trim() || 'Voice note 🎤').slice(0, 160);
      const safePid = player.playerId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80);
      const chatId = `chat_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const path = `campus_chats/${chatId}`;
      const actor = getActor();
      const validAudio =
        typeof audioDataUrl === 'string' &&
        audioDataUrl.startsWith('data:audio/') &&
        audioDataUrl.length <= 65000;

      try {
        await setDoc(doc(db, 'campus_chats', chatId), {
          chatId,
          isPublic: true,
          playerId: safePid,
          authorUid: actor.uid,
          senderName: player.name.slice(0, 48),
          message: cleanMsg,
          worldX: Math.round(Math.max(-130, Math.min(130, player.x)) * 10) / 10,
          worldZ: Math.round(Math.max(-130, Math.min(130, player.z)) * 10) / 10,
          ...(validAudio ? { audioData: audioDataUrl } : {}),
          ...(validAudio && typeof audioDurationMs === 'number'
            ? { audioDurationMs: Math.max(0, Math.min(6500, Math.round(audioDurationMs))) }
            : {}),
          createdAt: serverTimestamp(),
        });
        void publishOrUpdatePlayer(player);
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.CREATE, path);
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'Chat send failed',
          }));
        }
        return false;
      }
    },
    [publishOrUpdatePlayer],
  );

  // Friendship & Inbox actions (Signed-in Play Mode)
  const sendFriendRequest = useCallback(
    async (target: HumanPlayerState, myPlayer: HumanPlayerState) => {
      const user = auth.currentUser;
      if (!user || user.isAnonymous) {
        setStatus((prev) => ({ ...prev, syncError: 'Sign in with Google or Apple to add friends.' }));
        return false;
      }
      if (!target.ownerUid || target.ownerUid === 'guest' || target.ownerUid === user.uid) {
        setStatus((prev) => ({ ...prev, syncError: 'Only signed-in players can receive friend requests.' }));
        return false;
      }

      const friendshipId = buildFriendshipId(user.uid, target.ownerUid);
      const path = `campus_friendships/${friendshipId}`;
      const amFirst = user.uid < target.ownerUid;
      try {
        const ref = doc(db, 'campus_friendships', friendshipId);
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) return true;

        await setDoc(ref, {
          friendshipId,
          userAUid: amFirst ? user.uid : target.ownerUid,
          userBUid: amFirst ? target.ownerUid : user.uid,
          userAName: (amFirst ? myPlayer.name : target.name).slice(0, 60),
          userBName: (amFirst ? target.name : myPlayer.name).slice(0, 60),
          userAPlayerId: (amFirst ? myPlayer.playerId : target.playerId).slice(0, 80),
          userBPlayerId: (amFirst ? target.playerId : myPlayer.playerId).slice(0, 80),
          requesterUid: user.uid,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.CREATE, path);
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'Friend request failed',
          }));
        }
        return false;
      }
    },
    [],
  );

  const respondFriendRequest = useCallback(async (friendshipId: string, accept: boolean) => {
    const safeId = friendshipId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
    const path = `campus_friendships/${safeId}`;
    try {
      if (accept) {
        await updateDoc(doc(db, 'campus_friendships', safeId), {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        });
      } else {
        await deleteDoc(doc(db, 'campus_friendships', safeId));
      }
      return true;
    } catch (err) {
      try {
        handleFirestoreError(err, accept ? OperationType.UPDATE : OperationType.DELETE, path);
      } catch (wrapped) {
        setStatus((prev) => ({
          ...prev,
          syncError: wrapped instanceof Error ? wrapped.message : 'Friend response failed',
        }));
      }
      return false;
    }
  }, []);

  const removeFriend = useCallback(async (friendshipId: string) => {
    const safeId = friendshipId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
    const path = `campus_friendships/${safeId}`;
    try {
      await deleteDoc(doc(db, 'campus_friendships', safeId));
      return true;
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, path);
      } catch (wrapped) {
        setStatus((prev) => ({
          ...prev,
          syncError: wrapped instanceof Error ? wrapped.message : 'Remove friend failed',
        }));
      }
      return false;
    }
  }, []);

  const sendInboxMessage = useCallback(
    async (recipientUid: string, senderName: string, rawMessage: string) => {
      const user = auth.currentUser;
      const trimmed = rawMessage.trim().slice(0, 300);
      if (!user || user.isAnonymous || !trimmed || !recipientUid || recipientUid === 'guest') {
        return false;
      }
      const messageId = `msg_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const path = `campus_inbox/${messageId}`;
      try {
        await setDoc(doc(db, 'campus_inbox', messageId), {
          messageId,
          senderUid: user.uid,
          senderName: senderName.slice(0, 60),
          recipientUid: recipientUid.slice(0, 128),
          message: trimmed,
          read: false,
          createdAt: serverTimestamp(),
        });
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.CREATE, path);
        } catch (wrapped) {
          setStatus((prev) => ({
            ...prev,
            syncError: wrapped instanceof Error ? wrapped.message : 'Inbox send failed',
          }));
        }
        return false;
      }
    },
    [],
  );

  const markInboxRead = useCallback(async (messageId: string) => {
    const safeId = messageId.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 80);
    const path = `campus_inbox/${safeId}`;
    try {
      await updateDoc(doc(db, 'campus_inbox', safeId), { read: true });
    } catch {
      // non-fatal if message already deleted or not recipient
      void path;
    }
  }, []);

  // Fast MMORPG tick sync loop while playing
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!isPlayingRef.current || !hydratedInitialWorldRef.current) return;
      void broadcastWorldSnapshot(false);
    }, 1500);
    return () => window.clearInterval(interval);
  }, [broadcastWorldSnapshot]);

  const syncLatestStory = useCallback(() => {
    const top = simRef.current.stories[0];
    if (top && !status.remoteStories.some((r) => r.id === top.id)) {
      void publishStory({
        ...top,
        simTimeLabel: top.simTimeLabel || formatSimTime(simRef.current.simMinuteOfDay),
      });
    }
  }, [publishStory, simRef, status.remoteStories]);

  return {
    status,
    sessionId: clientIdRef.current,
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
  };
}
