import {
  ARRIVAL_DROP_OFF_ROUTE,
  BIKE_ROUTE_POINTS,
  BUS_LANE_POINTS,
  CAR_EAST_LANE_POINTS,
  buildCampusHitboxes,
  findCampusPath,
} from './campusData';
import {
  computeAvoidanceSteer,
  isBusClearToMove,
  isVehicleClearAhead,
  isWaterPoint,
  resolveCarCollisions,
  resolveCircleVsOBB,
  resolveNpcCollisions,
  resolveWalkerAtPoint,
} from './collision';
import {
  LIFE_GOALS,
  ROLES,
  generateConversation,
  generateGroupChimeIn,
  generatePlayerNpcReply,
  pickRoutineAwareThought,
  pickThoughtForNpc,
  reactionForEntity,
} from './bilingualBrain';
import {
  buildHitboxForPlacedItem,
  isValidBuildSpot,
} from './buildCatalog';
import type {
  AmbientCar,
  BuiltItemType,
  BusVehicle,
  CampusBike,
  CampusEventType,
  CampusStoryItem,
  EntityHitbox,
  FashionStyle,
  GenderIdentity,
  HairStyle,
  HumanPlayerProfile,
  HumanPlayerState,
  MoodType,
  NpcActivityState,
  NpcAgent,
  NpcAppearance,
  PersonalityTraits,
  PlacedBuildItem,
  PlayerNeeds,
  RelationshipEntry,
  RelationshipStatus,
  SelectedEntityRef,
  SexualOrientation,
  SimulationState,
  WeatherType,
} from './types';

export const MAX_OUTSIDE_WALKERS = 20;

export const DEFAULT_PLAYER_NEEDS: PlayerNeeds = {
  hunger: 78,
  energy: 84,
  caffeine: 68,
  social: 74,
  fun: 80,
};

export interface PlayerControlInput {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  jump?: boolean;
}

export interface PlayerInteractableInfo {
  id: string;
  kind: string;
  label: string;
  actionLabel: string;
  dist: number;
  x: number;
  z: number;
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

interface CitizenSeed {
  name: string;
  gender: GenderIdentity;
  orientation: SexualOrientation;
  birthday: string;
  age: number;
  roleIdx: number;
}

const CITIZEN_SEEDS: CitizenSeed[] = [
  { name: 'Astrid Marie Solberg', gender: 'Woman', orientation: 'Straight', birthday: 'May 14, 2003', age: 23, roleIdx: 0 },
  { name: 'Mikkel Johan Haugen', gender: 'Man', orientation: 'Straight', birthday: 'Aug 03, 2002', age: 24, roleIdx: 2 },
  { name: 'Ingrid Sofie Nystrøm', gender: 'Woman', orientation: 'Bisexual', birthday: 'Feb 19, 2004', age: 22, roleIdx: 1 },
  { name: 'Sander Olav Bakke', gender: 'Man', orientation: 'Gay', birthday: 'Nov 22, 2001', age: 25, roleIdx: 4 },
  { name: 'Frida Eide', gender: 'Woman', orientation: 'Lesbian', birthday: 'Jul 09, 2003', age: 23, roleIdx: 5 },
  { name: 'Tobias Emil Moen', gender: 'Man', orientation: 'Straight', birthday: 'Jan 27, 2000', age: 26, roleIdx: 6 },
  { name: 'Nora Linnea Kvalø', gender: 'Woman', orientation: 'Straight', birthday: 'Sep 11, 2004', age: 22, roleIdx: 3 },
  { name: 'Henrik Aas', gender: 'Man', orientation: 'Bisexual', birthday: 'Apr 04, 2002', age: 24, roleIdx: 0 },
  { name: 'Maja Kristin Brekke', gender: 'Woman', orientation: 'Lesbian', birthday: 'Oct 18, 2003', age: 23, roleIdx: 7 },
  { name: 'Kasper Larsen', gender: 'Man', orientation: 'Straight', birthday: 'Dec 06, 2001', age: 25, roleIdx: 2 },
  { name: 'Signe Elise Røed', gender: 'Woman', orientation: 'Pansexual', birthday: 'Mar 29, 2005', age: 21, roleIdx: 1 },
  { name: 'Oskar Henrik Sæther', gender: 'Man', orientation: 'Gay', birthday: 'Jun 15, 2001', age: 25, roleIdx: 3 },
  { name: 'Tuva Halvorsen', gender: 'Woman', orientation: 'Straight', birthday: 'Jan 12, 2003', age: 23, roleIdx: 0 },
  { name: 'Emil Aleksander Vik', gender: 'Man', orientation: 'Straight', birthday: 'Jul 24, 2002', age: 24, roleIdx: 4 },
  { name: 'Linnea Johansen', gender: 'Woman', orientation: 'Asexual', birthday: 'Sep 02, 2004', age: 22, roleIdx: 5 },
  { name: 'Jonas Fredrik Dahl', gender: 'Man', orientation: 'Straight', birthday: 'May 28, 1995', age: 31, roleIdx: 6 },
  { name: 'Hedda Camilla Strand', gender: 'Woman', orientation: 'Straight', birthday: 'Feb 07, 1996', age: 30, roleIdx: 1 },
  { name: 'Filip Johannes Nygaard', gender: 'Man', orientation: 'Bisexual', birthday: 'Nov 03, 2003', age: 23, roleIdx: 2 },
  { name: 'Sofie Karlsen', gender: 'Woman', orientation: 'Straight', birthday: 'Aug 17, 2005', age: 21, roleIdx: 3 },
  { name: 'Lukas Martin Ellingsen', gender: 'Man', orientation: 'Straight', birthday: 'Mar 14, 2004', age: 22, roleIdx: 0 },
  { name: 'Vilde Amalie Olsen', gender: 'Woman', orientation: 'Bisexual', birthday: 'Oct 29, 2002', age: 24, roleIdx: 7 },
  { name: 'Noah Kristiansen', gender: 'Man', orientation: 'Straight', birthday: 'Apr 21, 2005', age: 21, roleIdx: 4 },
  { name: 'Eline Victoria Berg', gender: 'Woman', orientation: 'Straight', birthday: 'Dec 15, 2003', age: 23, roleIdx: 5 },
  { name: 'Mathias Lunde', gender: 'Man', orientation: 'Pansexual', birthday: 'Jun 08, 2001', age: 25, roleIdx: 2 },
  { name: 'Amalie Hauge', gender: 'Woman', orientation: 'Straight', birthday: 'Jul 30, 1989', age: 37, roleIdx: 6 },
  { name: 'Jakob Nilsen', gender: 'Man', orientation: 'Straight', birthday: 'Feb 25, 1987', age: 39, roleIdx: 6 },
  { name: 'Aurora Birkeland', gender: 'Non-binary', orientation: 'Pansexual', birthday: 'Sep 23, 2003', age: 23, roleIdx: 2 },
  { name: 'Isak Pedersen', gender: 'Man', orientation: 'Straight', birthday: 'Jan 05, 2004', age: 22, roleIdx: 0 },
  { name: 'Klara Ødegård', gender: 'Woman', orientation: 'Straight', birthday: 'May 09, 2002', age: 24, roleIdx: 1 },
  { name: 'William Myklebust', gender: 'Man', orientation: 'Asexual', birthday: 'Aug 12, 2000', age: 26, roleIdx: 4 },
  { name: 'Selma Henriksen', gender: 'Woman', orientation: 'Straight', birthday: 'Nov 11, 2005', age: 21, roleIdx: 3 },
  { name: 'Olav Andersen', gender: 'Man', orientation: 'Straight', birthday: 'Mar 03, 1980', age: 46, roleIdx: 6 },
  { name: 'Martine Syversen', gender: 'Woman', orientation: 'Bisexual', birthday: 'Apr 16, 2004', age: 22, roleIdx: 5 },
  { name: 'Eirik Fosse', gender: 'Non-binary', orientation: 'Bisexual', birthday: 'Oct 07, 2002', age: 24, roleIdx: 7 },
  { name: 'Jenny Tvedt', gender: 'Woman', orientation: 'Straight', birthday: 'Jun 27, 2003', age: 23, roleIdx: 1 },
  { name: 'Håkon Pettersen', gender: 'Non-binary', orientation: 'Asexual', birthday: 'Dec 21, 2001', age: 25, roleIdx: 3 },
];

const JACKET_COLORS = [
  '#c84b31',
  '#2d6a8e',
  '#d49b35',
  '#3e7a5e',
  '#6a4c93',
  '#374151',
  '#b85c38',
  '#1d4e89',
  '#8c3b55',
  '#52796f',
  '#e07a5f',
  '#3d405b',
];

const ACCENT_COLORS = ['#fbbf24', '#ec4899', '#38bdf8', '#34d399', '#a78bfa', '#fb7185'];
const PANTS_COLORS = ['#1e293b', '#334155', '#475569', '#292524', '#1f2937'];
const HAIR_COLORS = ['#d4a359', '#5c3a21', '#271911', '#9c4221', '#e2c275', '#18181b'];
const SKIN_COLORS = ['#f3cbb4', '#e8b99d', '#d9a180', '#f7d8c4', '#c58c6c'];

const FASHION_BY_TRAITS: Record<GenderIdentity, FashionStyle[]> = {
  Woman: ['nordic_chic', 'cozy_knit', 'sporty', 'classic_blazer', 'arts_alt'],
  Man: ['streetwear', 'nordic_chic', 'sporty', 'classic_blazer', 'cozy_knit'],
  'Non-binary': ['arts_alt', 'streetwear', 'cozy_knit', 'nordic_chic'],
};

const HAIR_BY_GENDER: Record<GenderIdentity, HairStyle[]> = {
  Woman: ['long', 'bob', 'ponytail', 'curly', 'beanie'],
  Man: ['short', 'curly', 'beanie', 'short'],
  'Non-binary': ['bob', 'curly', 'ponytail', 'beanie', 'short'],
};

export function formatSimTime(minuteOfDay: number): string {
  const wrapped = ((Math.floor(minuteOfDay) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function isOutdoorWalker(npc: NpcAgent): boolean {
  return (
    npc.state !== 'riding_bus' &&
    npc.state !== 'inside_building' &&
    npc.state !== 'driving_car' &&
    npc.state !== 'riding_bike'
  );
}

export function countOutdoorWalkers(npcs: NpcAgent[]): number {
  let count = 0;
  for (let i = 0; i < npcs.length; i++) {
    if (isOutdoorWalker(npcs[i])) count++;
  }
  return count;
}

export function evaluateMood(npc: NpcAgent): MoodType {
  if (npc.needs.caffeine < 26) return 'Kaffetørst';
  if (npc.needs.energy < 24) return 'Stressa';
  if (npc.needs.social < 24 && npc.personality.dramaProneness > 0.6) return 'Grumpy';
  const hasPartnerOrCrush =
    Boolean(npc.partnerId) ||
    Object.values(npc.relationships).some((r) => r.label === 'Crush' && r.affinity > 62);
  if (
    npc.orientation !== 'Asexual' &&
    hasPartnerOrCrush &&
    npc.needs.energy > 46 &&
    npc.needs.social > 54 &&
    npc.personality.spontaneity > 0.65 &&
    npc.personality.extraversion > 0.52
  ) {
    return 'Yr';
  }
  if (hasPartnerOrCrush && npc.needs.social > 42 && npc.personality.spontaneity > 0.35) {
    return 'Forelsket';
  }
  if (npc.needs.knowledge > 65 && npc.personality.curiosity > 0.5) return 'Inspirert';
  if (npc.needs.nature > 66 && npc.needs.energy > 45) return 'Koselig';
  return 'Lykkelig';
}

function isSpotBlocked(x: number, z: number, hitboxes: EntityHitbox[], buffer = 0.9): boolean {
  if (isWaterPoint(x, z)) return true;
  for (let i = 0; i < hitboxes.length; i++) {
    const hb = hitboxes[i];
    if (!hb.solidForWalkers) continue;
    if (hb.shape === 'obb') {
      if (resolveCircleVsOBB(x, z, buffer, hb.x, hb.z, hb.halfW, hb.halfD, hb.angle)) {
        return true;
      }
    } else {
      const dx = x - hb.x;
      const dz = z - hb.z;
      if (dx * dx + dz * dz < (hb.radius + buffer) * (hb.radius + buffer)) {
        return true;
      }
    }
  }
  return false;
}

function getSafeWalkPoint(rng: () => number, hitboxes: EntityHitbox[]): { x: number; z: number } {
  const anchors = [
    { x: 16, z: 42 }, // Ankeret plaza
    { x: -12, z: 36 }, // Boulevard mid
    { x: -30, z: 65 }, // Fogdegården lawn
    { x: -72, z: 22 }, // Fjord path
    { x: -87, z: 20 }, // Fjord pier edge
    { x: -34, z: -22 }, // NMK south apron
    { x: 35, z: 64 }, // South wedge plaza
    { x: 74, z: -86 }, // Terraced hill
    { x: 84, z: -20 }, // East wing plaza
    { x: -18, z: -100 }, // North stop
    { x: -48, z: 86 }, // Near roundabout
  ];
  for (let attempt = 0; attempt < 25; attempt++) {
    const base = anchors[Math.floor(rng() * anchors.length)];
    const x = base.x + (rng() - 0.5) * 10;
    const z = base.z + (rng() - 0.5) * 10;
    if (!isSpotBlocked(x, z, hitboxes, 0.9)) return { x, z };
  }
  return { x: 16, z: 42 };
}

export function createInitialSimulation(seed = 20261119): SimulationState {
  const rng = mulberry32(seed);
  const hitboxes = buildCampusHitboxes();

  const npcs: NpcAgent[] = CITIZEN_SEEDS.map((cSeed, idx) => {
    const role = ROLES[cSeed.roleIdx % ROLES.length];
    const goal = LIFE_GOALS[idx % LIFE_GOALS.length];
    const pos = getSafeWalkPoint(rng, hitboxes);

    const fashionOptions = FASHION_BY_TRAITS[cSeed.gender];
    const fashionStyle = fashionOptions[idx % fashionOptions.length];
    const hairOptions = HAIR_BY_GENDER[cSeed.gender];
    const hairStyle = hairOptions[(idx + 1) % hairOptions.length];
    const hasBeanie = hairStyle === 'beanie' || (idx % 6 === 0 && hairStyle === 'short');
    const hasSkirt =
      (cSeed.gender === 'Woman' && idx % 3 === 0) ||
      (cSeed.gender === 'Non-binary' && idx % 4 === 0);
    const hasScarf =
      fashionStyle === 'cozy_knit' ||
      fashionStyle === 'nordic_chic' ||
      cSeed.orientation === 'Bisexual' ||
      cSeed.orientation === 'Pansexual';

    const npc: NpcAgent = {
      id: `npc_${idx}`,
      name: cSeed.name,
      gender: cSeed.gender,
      orientation: cSeed.orientation,
      birthday: cSeed.birthday,
      age: cSeed.age,
      relationshipStatus: 'Single',
      partnerId: null,
      partnerName: null,
      role: role.en,
      roleNo: role.no,
      appearance: {
        jacketColor: JACKET_COLORS[idx % JACKET_COLORS.length],
        pantsColor: PANTS_COLORS[idx % PANTS_COLORS.length],
        hairColor: HAIR_COLORS[(idx * 3) % HAIR_COLORS.length],
        skinColor: SKIN_COLORS[(idx * 2) % SKIN_COLORS.length],
        accentColor: ACCENT_COLORS[idx % ACCENT_COLORS.length],
        hasBackpack: cSeed.roleIdx !== 6 && idx % 5 !== 0,
        hasBeanie,
        hasScarf,
        hasSkirt,
        fashionStyle,
        hairStyle,
        heightScale: 0.94 + rng() * 0.12,
      },
      x: pos.x,
      z: pos.z,
      vx: 0,
      vz: 0,
      facing: rng() * Math.PI * 2,
      radius: 0.36,
      speed: 1.65 + rng() * 0.55,
      state: 'walking',
      stateTimer: 1 + rng() * 4,
      targetEntityId: null,
      targetX: pos.x,
      targetZ: pos.z,
      waypoints: [],
      stuckTimer: 0,
      lastCheckX: pos.x,
      lastCheckZ: pos.z,
      ridingBusId: null,
      busSeatIndex: -1,
      insideBuildingId: null,
      drivingCarId: null,
      ridingBikeId: null,
      personality: {
        extraversion: 0.2 + rng() * 0.78,
        conscientiousness: 0.2 + rng() * 0.78,
        curiosity: 0.2 + rng() * 0.78,
        spontaneity: 0.2 + rng() * 0.78,
        dramaProneness: 0.15 + rng() * 0.75,
      },
      needs: {
        energy: 45 + rng() * 50,
        hunger: 40 + rng() * 55,
        social: 35 + rng() * 55,
        knowledge: 30 + rng() * 60,
        nature: 40 + rng() * 55,
        caffeine: 20 + rng() * 75,
      },
      mood: 'Lykkelig',
      lifeGoalNo: goal.no,
      lifeGoalEn: goal.en,
      currentWillNo: 'Utforsker campus i Ålesund',
      currentWillEn: 'Exploring the Ålesund campus',
      thoughtNo: 'Fin dag!',
      thoughtEn: 'Nice day!',
      thoughtTimer: 8 + rng() * 12,
      speechNo: null,
      speechEn: null,
      speechPartnerId: null,
      speechTimer: 0,
      walkDist: 0,
      relationships: {},
      recentChatLog: [],
    };
    npc.mood = evaluateMood(npc);
    const th = pickThoughtForNpc(npc, idx);
    npc.thoughtNo = th.no;
    npc.thoughtEn = th.en;
    return npc;
  });

  // Seed mutual committed romantic partnerships for >= 35% of citizens (8 couples = 16 / 36 = 44.4%!)
  const couplePairs: [number, number, RelationshipStatus][] = [
    [0, 1, 'In a Relationship'], // Astrid (Woman, Het) & Mikkel (Man, Het)
    [3, 11, 'Dating'], // Sander (Man, Gay) & Oskar (Man, Gay)
    [4, 8, 'In a Relationship'], // Frida (Woman, Lesbian) & Maja (Woman, Lesbian)
    [6, 9, 'Dating'], // Nora (Woman, Het) & Kasper (Man, Het)
    [12, 13, 'In a Relationship'], // Tuva (Woman, Het) & Emil (Man, Het)
    [15, 16, 'Engaged'], // Jonas (Man, Het) & Hedda (Woman, Het)
    [17, 26, 'Dating'], // Filip (Man, Bi) & Aurora (NB, Pan)
    [24, 25, 'Engaged'], // Amalie (Woman, Het) & Jakob (Man, Het)
  ];

  for (const [ia, ib, status] of couplePairs) {
    const a = npcs[ia];
    const b = npcs[ib];
    if (!a || !b) continue;
    a.relationshipStatus = status;
    b.relationshipStatus = status;
    a.partnerId = b.id;
    a.partnerName = b.name;
    b.partnerId = a.id;
    b.partnerName = a.name;

    a.relationships[b.id] = {
      targetId: b.id,
      targetName: b.name,
      affinity: 88,
      trust: 92,
      label: 'Partner',
    };
    b.relationships[a.id] = {
      targetId: a.id,
      targetName: a.name,
      affinity: 88,
      trust: 92,
      label: 'Partner',
    };
  }

  // Seed additional friendships, study buddies, crushes & rivalries
  for (let i = 0; i < npcs.length; i++) {
    const a = npcs[i];
    for (let k = 1; k <= 3; k++) {
      const b = npcs[(i + k * 5) % npcs.length];
      if (a.id === b.id || a.relationships[b.id]) continue;
      const roll = rng();
      let affinity = 25 + Math.floor(rng() * 50);
      let label: RelationshipEntry['label'] = 'Friend';
      if (roll < 0.14) {
        affinity = -35 - Math.floor(rng() * 35);
        label = 'Rival';
      } else if (roll < 0.25 && a.relationshipStatus === 'Single') {
        affinity = 66 + Math.floor(rng() * 20);
        label = 'Crush';
      } else if (roll < 0.58) {
        label = 'Study Buddy';
      }
      a.relationships[b.id] = {
        targetId: b.id,
        targetName: b.name,
        affinity,
        trust: Math.max(10, Math.min(95, 50 + Math.floor(affinity * 0.4))),
        label,
      };
    }
  }

  // 3 Full-Size 12m Buses (capacity = 30 passengers each, strictly in Norwegian right-hand lane!)
  const buses: BusVehicle[] = [
    {
      id: 'bus_fram_1',
      lineName: 'Fram Linje 1 · Sentrum–NTNU',
      color: '#1b857e',
      x: BUS_LANE_POINTS[0].x,
      z: BUS_LANE_POINTS[0].z,
      angle: 0,
      speed: 7.2,
      length: 12.0,
      width: 2.55,
      capacity: 30,
      passengerIds: [],
      routeIndex: 1,
      stopWaitTimer: 0,
      atStopId: null,
      doorsOpen: false,
    },
    {
      id: 'bus_fram_2',
      lineName: 'Fram Linje 2 · Moa–NMK',
      color: '#2563eb',
      x: BUS_LANE_POINTS[5].x,
      z: BUS_LANE_POINTS[5].z,
      angle: 0,
      speed: 6.8,
      length: 12.0,
      width: 2.55,
      capacity: 30,
      passengerIds: [],
      routeIndex: 6,
      stopWaitTimer: 0,
      atStopId: null,
      doorsOpen: false,
    },
    {
      id: 'bus_ntnu_express',
      lineName: 'NTNU Ekspress · Campus Loop',
      color: '#e5e7eb',
      x: BUS_LANE_POINTS[11].x,
      z: BUS_LANE_POINTS[11].z,
      angle: 0,
      speed: 7.5,
      length: 12.0,
      width: 2.55,
      capacity: 30,
      passengerIds: [],
      routeIndex: 12,
      stopWaitTimer: 0,
      atStopId: null,
      doorsOpen: false,
    },
  ];

  // 8 Moving Cars in separated right-hand lanes (first 2 have live citizen drivers!)
  const carColors = ['#e2e8f0', '#334155', '#991b1b', '#1e40af', '#ca8a04', '#065f46'];
  const cars: AmbientCar[] = Array.from({ length: 8 }, (_, i) => {
    const loopType = i % 2 === 0 ? 'coastal' : 'campus';
    const pts = loopType === 'coastal' ? CAR_EAST_LANE_POINTS : BUS_LANE_POINTS;
    const laneSlot = Math.floor(i / 2);
    const idx = Math.floor(((laneSlot * 2 + 1) * pts.length) / 8) % pts.length;
    const nextPt = pts[(idx + 1) % pts.length];
    const startAngle = Math.atan2(nextPt.z - pts[idx].z, nextPt.x - pts[idx].x);
    return {
      id: `car_live_${i}`,
      color: carColors[i % carColors.length],
      x: pts[idx].x,
      z: pts[idx].z,
      angle: startAngle,
      speed: 8.5 + (i % 3) * 1.1,
      length: 4.3,
      width: 1.85,
      routeIndex: (idx + 1) % pts.length,
      loopType,
      driverId: null,
      drivenByPlayerId: null,
    };
  });

  // 2 Campus Bicycles ridden by 2 citizens!
  const bikes: CampusBike[] = [
    {
      id: 'bike_0',
      color: '#2ec4b6',
      x: BIKE_ROUTE_POINTS[0].x,
      z: BIKE_ROUTE_POINTS[0].z,
      angle: 0,
      speed: 4.6,
      riderId: null,
      routeIndex: 1,
    },
    {
      id: 'bike_1',
      color: '#e07a5f',
      x: BIKE_ROUTE_POINTS[5].x,
      z: BIKE_ROUTE_POINTS[5].z,
      angle: 0,
      speed: 4.9,
      riderId: null,
      routeIndex: 6,
    },
  ];

  // 1) npc_0..npc_5 (6): aboard 30-seat buses
  for (let i = 0; i < 6; i++) {
    const npc = npcs[i];
    const bus = buses[i % buses.length];
    npc.state = 'riding_bus';
    npc.ridingBusId = bus.id;
    npc.busSeatIndex = bus.passengerIds.length;
    npc.x = bus.x;
    npc.z = bus.z;
    npc.stateTimer = 10 + rng() * 14;
    npc.currentWillNo = `Tar ${bus.lineName.split('·')[0].trim()}`;
    npc.currentWillEn = `Riding ${bus.lineName.split('·')[0].trim()}`;
    bus.passengerIds.push(npc.id);
  }

  // 2) npc_6..npc_7 (2): driving cars around campus
  for (let i = 0; i < 2; i++) {
    const npc = npcs[6 + i];
    const car = cars[i];
    car.driverId = npc.id;
    npc.state = 'driving_car';
    npc.drivingCarId = car.id;
    npc.x = car.x;
    npc.z = car.z;
    npc.stateTimer = 16 + rng() * 12;
    npc.currentWillNo = 'Kjører bil rundt campus';
    npc.currentWillEn = 'Driving car around campus';
    npc.thoughtNo = 'Kjører til forelesning!';
    npc.thoughtEn = 'Driving to class!';
  }

  // 3) npc_8..npc_9 (2): riding campus bicycles
  for (let i = 0; i < 2; i++) {
    const npc = npcs[8 + i];
    const bike = bikes[i];
    bike.riderId = npc.id;
    npc.state = 'riding_bike';
    npc.ridingBikeId = bike.id;
    npc.x = bike.x;
    npc.z = bike.z;
    npc.stateTimer = 22 + rng() * 15;
    npc.currentWillNo = 'Sykler langs campusstien';
    npc.currentWillEn = 'Cycling along the campus path';
    npc.thoughtNo = 'Herlig sykkeltur!';
    npc.thoughtEn = 'Lovely bike ride!';
  }

  // 4) npc_10..npc_21 (12): inside buildings/houses (hidden indoors until exiting!)
  const enterableBuildings = hitboxes.filter((h) => h.kind === 'building' || h.kind === 'house');
  for (let i = 10; i < 22; i++) {
    const npc = npcs[i];
    const bldg = enterableBuildings[(i - 10) % enterableBuildings.length];
    npc.state = 'inside_building';
    npc.insideBuildingId = bldg.id;
    npc.x = bldg.x;
    npc.z = bldg.z;
    npc.stateTimer = 7 + rng() * 16;
    npc.currentWillNo = `Inne i ${bldg.labelNo}`;
    npc.currentWillEn = `Inside ${bldg.label}`;
    npc.thoughtNo = 'Inne og jobber litt.';
    npc.thoughtEn = 'Studying indoors.';
  }

  // 5) npc_22..npc_35 (14): Outdoors (strictly <= 20!)
  for (let i = 22; i < npcs.length; i++) {
    chooseNextGoal(npcs[i], hitboxes, npcs, 'normal', rng, i);
  }

  // Place two friends chatting at Ankeret Plaza at start so bubbles shine immediately
  if (npcs[22] && npcs[23]) {
    npcs[22].x = 18.2;
    npcs[22].z = 42.5;
    npcs[22].facing = Math.PI * 0.5;
    npcs[22].state = 'socializing';
    npcs[22].stateTimer = 11;
    npcs[22].speechNo = 'Kaffe på Ankeret?';
    npcs[22].speechEn = 'Coffee at Ankeret?';
    npcs[22].speechPartnerId = npcs[23].id;
    npcs[22].speechTimer = 11;

    npcs[23].x = 20.0;
    npcs[23].z = 42.5;
    npcs[23].facing = -Math.PI * 0.5;
    npcs[23].state = 'socializing';
    npcs[23].stateTimer = 11;
    npcs[23].speechNo = 'Ja, trenger koffein!';
    npcs[23].speechEn = 'Yes, need caffeine!';
    npcs[23].speechPartnerId = npcs[22].id;
    npcs[23].speechTimer = 11;
  }

  const initialStories: CampusStoryItem[] = [
    {
      id: 'story_init_1',
      category: 'coffee',
      npcIds: ['npc_22', 'npc_23'],
      npcNames: `${npcs[22].name} & ${npcs[23].name}`,
      textNo: `${npcs[22].name} møtte ${npcs[23].name} ved Ankeret-torget for morgenkaffe.`,
      textEn: `${npcs[22].name} met ${npcs[23].name} at Ankeret Plaza for morning coffee.`,
      simTimeLabel: '10:15',
      worldX: 19,
      worldZ: 42,
      createdMs: Date.now() - 60000,
    },
    {
      id: 'story_init_2',
      category: 'romance',
      npcIds: ['npc_0', 'npc_1'],
      npcNames: `${npcs[0].name} & ${npcs[1].name}`,
      textNo: `${npcs[0].name} og ${npcs[1].name} planlegger piknik ved Naustene etter forelesning.`,
      textEn: `${npcs[0].name} and ${npcs[1].name} are planning a picnic by the boathouses after lecture.`,
      simTimeLabel: '10:18',
      worldX: -94,
      worldZ: 22,
      createdMs: Date.now() - 30000,
    },
  ];

  return {
    simMinuteOfDay: 620,
    dayCount: 1,
    weather: 'sun',
    activeEvent: 'normal',
    eventTimer: 0,
    tickCount: 0,
    npcs,
    buses,
    cars,
    bikes,
    hitboxes,
    builtItems: [],
    movedEntities: {},
    deletedEntityIds: [],
    stories: initialStories,
    players: [],
  };
}

function pickInteractableByKind(
  hitboxes: EntityHitbox[],
  kinds: EntityHitbox['kind'][],
  rng: () => number,
): EntityHitbox | null {
  const candidates = hitboxes.filter((h) => h.interactable && kinds.includes(h.kind));
  if (candidates.length === 0) return null;
  return candidates[Math.floor(rng() * candidates.length)];
}

function setWalkingTarget(
  npc: NpcAgent,
  tx: number,
  tz: number,
  hitboxes: EntityHitbox[],
): void {
  npc.targetX = tx;
  npc.targetZ = tz;
  npc.waypoints = findCampusPath(npc.x, npc.z, tx, tz, hitboxes);
  npc.stuckTimer = 0;
  npc.lastCheckX = npc.x;
  npc.lastCheckZ = npc.z;
}

export function chooseNextGoal(
  npc: NpcAgent,
  hitboxes: EntityHitbox[],
  allNpcs: NpcAgent[],
  activeEvent: CampusEventType,
  rng: () => number,
  seedHint: number,
  weather: WeatherType = 'sun',
  cars?: AmbientCar[],
  simMinuteOfDay = 620,
): void {
  let coffeeScore = (100 - npc.needs.caffeine) * 1.1 + (100 - npc.needs.hunger) * 0.45;
  let vendingScore = (100 - npc.needs.hunger) * 1.05 + (100 - npc.needs.caffeine) * 0.7;
  let studyScore = (100 - npc.needs.knowledge) * (0.65 + npc.personality.conscientiousness * 0.7);
  let socialScore = (100 - npc.needs.social) * (0.6 + npc.personality.extraversion * 0.8);
  let fjordScore = (100 - npc.needs.nature) * (0.7 + npc.personality.curiosity * 0.5);
  let busScore = npc.personality.spontaneity * 32 + (100 - npc.needs.energy) * 0.4;
  let benchScore = (100 - npc.needs.energy) * 0.8;
  let exploreAnyScore = npc.personality.curiosity * 46;

  // Time-of-day realistic student routines
  const hour = (simMinuteOfDay / 60) % 24;
  if (hour < 10.5) {
    coffeeScore += 34;
    studyScore += 22;
    busScore += 18;
  } else if (hour >= 11.5 && hour <= 13.5) {
    vendingScore += 30;
    coffeeScore += 24;
    socialScore += 22;
  } else if (hour > 13.5 && hour < 17.5) {
    fjordScore += 20;
    studyScore += 18;
    exploreAnyScore += 16;
  } else {
    socialScore += 30;
    benchScore += 26;
    fjordScore += 22;
    studyScore -= 18;
  }

  if (activeEvent === 'coffee_rush') {
    coffeeScore += 55;
    vendingScore += 30;
  }
  if (activeEvent === 'lecture_bell') studyScore += 65;
  if (activeEvent === 'regatta') fjordScore += 65;
  if (activeEvent === 'bus_arrival') busScore += 65;

  // Environmental weather directly shapes NPC decisions
  if (weather === 'rain') {
    studyScore += 42;
    coffeeScore += 28;
    busScore += 24;
    fjordScore -= 30;
    benchScore -= 25;
  } else if (weather === 'snow') {
    studyScore += 36;
    coffeeScore += 34;
    vendingScore += 20;
    benchScore -= 20;
  } else if (weather === 'golden' || weather === 'aurora' || weather === 'breeze') {
    fjordScore += 32;
    socialScore += 22;
    benchScore += 18;
  }

  // Occasionally let a walking citizen hop into an available driverless campus car!
  if (cars && rng() < 0.08) {
    const freeCar = cars.find(
      (c) => !c.driverId && !c.drivenByPlayerId && Math.hypot(c.x - npc.x, c.z - npc.z) < 35,
    );
    if (freeCar) {
      freeCar.driverId = npc.id;
      npc.state = 'driving_car';
      npc.drivingCarId = freeCar.id;
      npc.x = freeCar.x;
      npc.z = freeCar.z;
      npc.stateTimer = 14 + rng() * 14;
      npc.currentWillNo = 'Kjører bil rundt campus';
      npc.currentWillEn = 'Driving car around campus';
      const th = pickThoughtForNpc(npc, seedHint, weather);
      npc.thoughtNo = th.no;
      npc.thoughtEn = th.en;
      return;
    }
  }

  const choices = [
    { key: 'coffee', score: coffeeScore + rng() * 16 },
    { key: 'vending', score: vendingScore + rng() * 18 },
    { key: 'study', score: studyScore + rng() * 18 },
    { key: 'social', score: socialScore + rng() * 16 },
    { key: 'fjord', score: fjordScore + rng() * 16 },
    { key: 'bus', score: busScore + rng() * 14 },
    { key: 'bench', score: benchScore + rng() * 12 },
    { key: 'explore', score: exploreAnyScore + rng() * 18 },
  ];
  choices.sort((a, b) => b.score - a.score);
  const top = choices[0].key;

  let tx = npc.x;
  let tz = npc.z;

  if (top === 'coffee') {
    const plaza = hitboxes.find((h) => h.id === 'plaza_ankeret_coffee') || hitboxes[0];
    npc.targetEntityId = plaza.id;
    tx = plaza.interactionSpotX + (rng() - 0.5) * 3.5;
    tz = plaza.interactionSpotZ + (rng() - 0.5) * 3.5;
    npc.currentWillNo = 'Skaffer kaffe og kanelbolle ved Ankeret';
    npc.currentWillEn = 'Grabbing coffee & cinnamon bun at Ankeret';
  } else if (top === 'vending') {
    const vm = pickInteractableByKind(hitboxes, ['vending'], rng);
    if (vm) {
      npc.targetEntityId = vm.id;
      tx = vm.interactionSpotX;
      tz = vm.interactionSpotZ;
      npc.currentWillNo = `Kjøper snacks fra ${vm.labelNo}`;
      npc.currentWillEn = `Buying snack from ${vm.label}`;
    }
  } else if (top === 'study') {
    const bldg = pickInteractableByKind(hitboxes, ['building', 'house'], rng);
    if (bldg) {
      npc.targetEntityId = bldg.id;
      tx = bldg.interactionSpotX + (rng() - 0.5) * 2.5;
      tz = bldg.interactionSpotZ + (rng() - 0.5) * 2.5;
      npc.currentWillNo = `På vei til ${bldg.labelNo}`;
      npc.currentWillEn = `Heading to ${bldg.label}`;
    }
  } else if (top === 'fjord') {
    const fjordProp = pickInteractableByKind(hitboxes, ['boathouse', 'boat', 'terrace'], rng);
    if (fjordProp) {
      npc.targetEntityId = fjordProp.id;
      tx = fjordProp.interactionSpotX + (rng() - 0.5) * 2.5;
      tz = fjordProp.interactionSpotZ + (rng() - 0.5) * 2.5;
      npc.currentWillNo = `Rusler til ${fjordProp.labelNo}`;
      npc.currentWillEn = `Strolling to ${fjordProp.label}`;
    }
  } else if (top === 'bus') {
    const stop = pickInteractableByKind(hitboxes, ['bus_stop'], rng);
    if (stop) {
      npc.targetEntityId = stop.id;
      tx = stop.interactionSpotX + (rng() - 0.5) * 2.0;
      tz = stop.interactionSpotZ + (rng() - 0.5) * 2.0;
      npc.currentWillNo = `Går til ${stop.labelNo} for å ta bussen`;
      npc.currentWillEn = `Walking to ${stop.label} to catch the bus`;
    }
  } else if (top === 'bench') {
    const bench = pickInteractableByKind(hitboxes, ['bench'], rng);
    if (bench) {
      npc.targetEntityId = bench.id;
      tx = bench.interactionSpotX;
      tz = bench.interactionSpotZ;
      npc.currentWillNo = `Setter seg på ${bench.labelNo}`;
      npc.currentWillEn = `Taking a seat at ${bench.label}`;
    }
  } else if (top === 'social') {
    const candidates = allNpcs.filter(
      (o) =>
        o.id !== npc.id &&
        isOutdoorWalker(o) &&
        o.state !== 'socializing',
    );
    if (candidates.length > 0) {
      let partner = candidates[Math.floor(rng() * candidates.length)];
      if (npc.partnerId) {
        const myPartner = candidates.find((c) => c.id === npc.partnerId);
        if (myPartner && rng() < 0.6) partner = myPartner;
      } else {
        const relIds = Object.keys(npc.relationships);
        if (relIds.length > 0 && rng() < 0.65) {
          const chosenId = relIds[Math.floor(rng() * relIds.length)];
          const found = candidates.find((c) => c.id === chosenId);
          if (found) partner = found;
        }
      }
      npc.targetEntityId = partner.id;
      tx = partner.x;
      tz = partner.z;
      npc.currentWillNo = `Leter opp ${partner.name.split(' ')[0]} for en prat`;
      npc.currentWillEn = `Seeking out ${partner.name.split(' ')[0]} to chat`;
    }
  } else {
    const anyHb = pickInteractableByKind(
      hitboxes,
      ['car', 'tree', 'house', 'boat', 'boathouse', 'bench', 'terrace', 'building', 'build_prop', 'vending'],
      rng,
    );
    if (anyHb) {
      npc.targetEntityId = anyHb.id;
      tx = anyHb.interactionSpotX + (rng() - 0.5) * 1.5;
      tz = anyHb.interactionSpotZ + (rng() - 0.5) * 1.5;
      npc.currentWillNo = `Sjekker ut ${anyHb.labelNo}`;
      npc.currentWillEn = `Checking out ${anyHb.label}`;
    }
  }

  npc.state = 'walking';
  npc.stateTimer = 0;
  setWalkingTarget(npc, tx, tz, hitboxes);
  const th = pickRoutineAwareThought(npc, simMinuteOfDay, seedHint, weather);
  npc.thoughtNo = th.no;
  npc.thoughtEn = th.en;
}

function addStory(state: SimulationState, story: CampusStoryItem): void {
  state.stories.unshift(story);
  if (state.stories.length > 40) {
    state.stories.length = 40;
  }
}

function stepVehicles(state: SimulationState, simDt: number, rng: () => number): void {
  // 1. Update 30-capacity Buses along Norwegian right-hand lanes with anti-overlap yielding
  for (const bus of state.buses) {
    if (bus.stopWaitTimer > 0) {
      bus.stopWaitTimer -= simDt;
      bus.doorsOpen = true;
      if (bus.stopWaitTimer <= 0) {
        bus.doorsOpen = false;
        bus.atStopId = null;
        bus.routeIndex = (bus.routeIndex + 1) % BUS_LANE_POINTS.length;
      }
      for (let p = 0; p < bus.passengerIds.length; p++) {
        const rider = state.npcs.find((n) => n.id === bus.passengerIds[p]);
        if (rider) {
          rider.x = bus.x;
          rider.z = bus.z;
          rider.facing = bus.angle;
        }
      }
      for (const pl of state.players) {
        if (pl.activity === 'riding_bus' && pl.activityTargetId === bus.id) {
          pl.x = bus.x;
          pl.z = bus.z;
          pl.facing = bus.angle;
        }
      }
      continue;
    }

    if (
      !isBusClearToMove(
        bus.x,
        bus.z,
        bus.angle,
        state.npcs,
        state.buses,
        state.cars,
        state.bikes,
        state.players,
        bus.id,
      )
    ) {
      continue;
    }

    const wp = BUS_LANE_POINTS[bus.routeIndex % BUS_LANE_POINTS.length];
    const dx = wp.x - bus.x;
    const dz = wp.z - bus.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 1.8) {
      if (wp.stopId) {
        bus.atStopId = wp.stopId;
        bus.stopWaitTimer = 5.0;
        bus.doorsOpen = true;

        const remainingIds: string[] = [];
        for (const pid of bus.passengerIds) {
          const rider = state.npcs.find((n) => n.id === pid);
          if (!rider) continue;
          const canStepOut = countOutdoorWalkers(state.npcs) < MAX_OUTSIDE_WALKERS;
          if (canStepOut && (rider.stateTimer <= 0 || rng() < 0.45)) {
            rider.state = 'walking';
            rider.ridingBusId = null;
            rider.busSeatIndex = -1;
            const sideNormalX = -Math.sin(bus.angle);
            const sideNormalZ = Math.cos(bus.angle);
            rider.x = bus.x + sideNormalX * 2.4 + (rng() - 0.5) * 1.2;
            rider.z = bus.z + sideNormalZ * 2.4 + (rng() - 0.5) * 1.2;
            rider.thoughtNo = 'Endelig fremme!';
            rider.thoughtEn = 'Finally here!';
            rider.thoughtTimer = 5;
            chooseNextGoal(rider, state.hitboxes, state.npcs, state.activeEvent, rng, state.tickCount, state.weather, state.cars);
          } else {
            remainingIds.push(pid);
          }
        }
        bus.passengerIds = remainingIds;

        // Board waiting NPCs near this bus stop up to capacity === 30!
        for (const npc of state.npcs) {
          if (bus.passengerIds.length >= bus.capacity) break;
          if (npc.state === 'waiting_bus' && npc.targetEntityId === wp.stopId) {
            const dStop = Math.hypot(npc.x - bus.x, npc.z - bus.z);
            if (dStop < 12) {
              npc.state = 'riding_bus';
              npc.ridingBusId = bus.id;
              npc.busSeatIndex = bus.passengerIds.length;
              npc.stateTimer = 14 + rng() * 14;
              npc.x = bus.x;
              npc.z = bus.z;
              npc.currentWillNo = `Sitter på ${bus.lineName.split('·')[0].trim()} (${bus.passengerIds.length + 1}/30)`;
              npc.currentWillEn = `Aboard ${bus.lineName.split('·')[0].trim()} (${bus.passengerIds.length + 1}/30)`;
              const th = pickThoughtForNpc(npc, state.tickCount, state.weather);
              npc.thoughtNo = th.no;
              npc.thoughtEn = th.en;
              bus.passengerIds.push(npc.id);
            }
          }
        }
      } else {
        bus.routeIndex = (bus.routeIndex + 1) % BUS_LANE_POINTS.length;
      }
    } else {
      const targetAngle = Math.atan2(dz, dx);
      let diff = targetAngle - bus.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      bus.angle += diff * Math.min(1, simDt * 5.0);

      const step = Math.min(dist, bus.speed * simDt);
      bus.x += (dx / dist) * step;
      bus.z += (dz / dist) * step;
    }

    for (let p = 0; p < bus.passengerIds.length; p++) {
      const rider = state.npcs.find((n) => n.id === bus.passengerIds[p]);
      if (rider) {
        rider.x = bus.x;
        rider.z = bus.z;
        rider.facing = bus.angle;
        rider.stateTimer = Math.max(0, rider.stateTimer - simDt);
      }
    }
    for (const pl of state.players) {
      if (pl.activity === 'riding_bus' && pl.activityTargetId === bus.id) {
        pl.x = bus.x;
        pl.z = bus.z;
        pl.facing = bus.angle;
      }
    }
  }

  // 2. Update Campus Moving Cars (+ citizen drivers, right-hand lanes + safe following yield!)
  for (const car of state.cars) {
    if (car.drivenByPlayerId) {
      const plDriver = state.players.find(
        (p) => p.playerId === car.drivenByPlayerId && p.activity === 'driving_car' && p.activityTargetId === car.id,
      );
      if (plDriver) continue;
      car.drivenByPlayerId = null;
    }

    // If manually driven/parked by a human earlier without route sync, resume gently only when clear
    const clear = isVehicleClearAhead(
      car.x,
      car.z,
      car.angle,
      car.length * 0.5,
      car.width * 0.5,
      car.id,
      state.buses,
      state.cars,
      state.bikes,
      state.npcs,
      state.players,
    );
    if (clear) {
      const pts = car.loopType === 'coastal' ? CAR_EAST_LANE_POINTS : BUS_LANE_POINTS;
      const wp = pts[car.routeIndex % pts.length];
      const dx = wp.x - car.x;
      const dz = wp.z - car.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1.6) {
        car.routeIndex = (car.routeIndex + 1) % pts.length;
      } else {
        const targetAngle = Math.atan2(dz, dx);
        let diff = targetAngle - car.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        car.angle += diff * Math.min(1, simDt * 6.0);
        const step = Math.min(dist, car.speed * simDt);
        car.x += (dx / dist) * step;
        car.z += (dz / dist) * step;
      }
    }

    if (car.driverId) {
      const driver = state.npcs.find((n) => n.id === car.driverId);
      if (driver && driver.state === 'driving_car') {
        driver.x = car.x;
        driver.z = car.z;
        driver.facing = Math.atan2(Math.cos(car.angle), Math.sin(car.angle));
        driver.stateTimer -= simDt;
        if (driver.stateTimer <= 0 && countOutdoorWalkers(state.npcs) < MAX_OUTSIDE_WALKERS) {
          // Hop out onto nearby curb and walk onto campus
          car.driverId = null;
          driver.drivingCarId = null;
          const curbX = car.x - Math.sin(car.angle) * 2.1;
          const curbZ = car.z + Math.cos(car.angle) * 2.1;
          if (!isSpotBlocked(curbX, curbZ, state.hitboxes, 0.7)) {
            driver.x = curbX;
            driver.z = curbZ;
          } else {
            const safe = getSafeWalkPoint(rng, state.hitboxes);
            driver.x = safe.x;
            driver.z = safe.z;
          }
          chooseNextGoal(driver, state.hitboxes, state.npcs, state.activeEvent, rng, state.tickCount, state.weather, state.cars);
        }
      } else {
        car.driverId = null;
      }
    }
  }

  // 3. Update 1-2 Campus Bicycles (+ citizen or human riders)
  for (const bike of state.bikes) {
    if (bike.riddenByPlayerId) {
      const plRider = state.players.find(
        (p) => p.playerId === bike.riddenByPlayerId && p.activity === 'riding_bike' && p.activityTargetId === bike.id,
      );
      if (plRider) continue;
      bike.riddenByPlayerId = null;
    }

    const wp = BIKE_ROUTE_POINTS[bike.routeIndex % BIKE_ROUTE_POINTS.length];
    const dx = wp.x - bike.x;
    const dz = wp.z - bike.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.5) {
      bike.routeIndex = (bike.routeIndex + 1) % BIKE_ROUTE_POINTS.length;
    } else {
      const targetAngle = Math.atan2(dz, dx);
      let diff = targetAngle - bike.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      bike.angle += diff * Math.min(1, simDt * 7.0);
      const step = Math.min(dist, bike.speed * simDt);
      bike.x += (dx / dist) * step;
      bike.z += (dz / dist) * step;
    }

    if (bike.riderId) {
      const rider = state.npcs.find((n) => n.id === bike.riderId);
      if (rider && rider.state === 'riding_bike') {
        rider.x = bike.x;
        rider.z = bike.z;
        rider.facing = Math.atan2(Math.cos(bike.angle), Math.sin(bike.angle));
        rider.walkDist += bike.speed * simDt;
        rider.needs.nature = Math.min(100, rider.needs.nature + simDt * 2.5);
      }
    }
  }
}

export function stepSimulation(
  state: SimulationState,
  dt: number,
  timeScale = 1,
): void {
  const clampedDt = Math.min(dt, 0.05);
  const simDt = clampedDt * timeScale;
  if (simDt <= 0) return;

  state.tickCount += 1;
  const rng = mulberry32(1337 + state.tickCount * 7919);

  state.simMinuteOfDay += simDt * 0.4;
  if (state.simMinuteOfDay >= 1440) {
    state.simMinuteOfDay -= 1440;
    state.dayCount += 1;
  }

  if (state.eventTimer > 0) {
    state.eventTimer -= simDt;
    if (state.eventTimer <= 0) {
      state.activeEvent = 'normal';
    }
  }

  stepVehicles(state, simDt, rng);

  // Update each NPC
  for (let i = 0; i < state.npcs.length; i++) {
    const npc = state.npcs[i];

    npc.needs.caffeine = Math.max(5, npc.needs.caffeine - simDt * 0.28);
    npc.needs.social = Math.max(5, npc.needs.social - simDt * 0.22);
    npc.needs.energy = Math.max(8, npc.needs.energy - simDt * 0.16);
    npc.needs.knowledge = Math.max(10, npc.needs.knowledge - simDt * 0.14);
    npc.needs.nature = Math.max(10, npc.needs.nature - simDt * 0.15);
    npc.needs.hunger = Math.max(8, npc.needs.hunger - simDt * 0.18);

    if (npc.speechTimer > 0) {
      npc.speechTimer -= simDt;
      if (npc.speechTimer <= 0) {
        npc.speechNo = null;
        npc.speechEn = null;
        npc.speechPartnerId = null;
      }
    }

    npc.thoughtTimer -= simDt;
    if (npc.thoughtTimer <= 0) {
      npc.mood = evaluateMood(npc);
      const th = pickRoutineAwareThought(npc, state.simMinuteOfDay, state.tickCount + i, state.weather);
      npc.thoughtNo = th.no;
      npc.thoughtEn = th.en;
      npc.thoughtTimer = 14 + rng() * 10;
    }

    npc.playerPauseCooldown = Math.max(0, (npc.playerPauseCooldown ?? 0) - simDt);

    if (
      npc.state === 'riding_bus' ||
      npc.state === 'driving_car' ||
      npc.state === 'riding_bike'
    ) {
      continue;
    }

    if (npc.state === 'inside_building') {
      npc.stateTimer -= simDt;
      npc.needs.knowledge = Math.min(100, npc.needs.knowledge + simDt * 4.5);
      npc.needs.energy = Math.min(100, npc.needs.energy + simDt * 4.0);
      if (npc.stateTimer <= 0) {
        if (countOutdoorWalkers(state.npcs) < MAX_OUTSIDE_WALKERS) {
          const bldg = state.hitboxes.find((h) => h.id === npc.insideBuildingId);
          npc.insideBuildingId = null;
          if (bldg && !isSpotBlocked(bldg.interactionSpotX, bldg.interactionSpotZ, state.hitboxes, 0.5)) {
            npc.x = bldg.interactionSpotX + (rng() - 0.5) * 1.5;
            npc.z = bldg.interactionSpotZ + (rng() - 0.5) * 1.5;
          } else {
            const safe = getSafeWalkPoint(rng, state.hitboxes);
            npc.x = safe.x;
            npc.z = safe.z;
          }
          chooseNextGoal(npc, state.hitboxes, state.npcs, state.activeEvent, rng, state.tickCount + i, state.weather, state.cars, state.simMinuteOfDay);
        } else {
          npc.stateTimer = 5 + rng() * 5;
        }
      }
      continue;
    }

    // Pause briefly and face nearby active human players waiting for chat
    if ((npc.pauseForPlayerTimer ?? 0) > 0) {
      npc.pauseForPlayerTimer = (npc.pauseForPlayerTimer ?? 0) - simDt;
      const targetP = state.players.find(
        (p) => p.playerId === npc.pauseTargetPlayerId && p.isHumanControlled,
      );
      if (
        !targetP ||
        Math.hypot(targetP.x - npc.x, targetP.z - npc.z) > 8.5 ||
        npc.pauseForPlayerTimer <= 0
      ) {
        npc.pauseForPlayerTimer = 0;
        npc.pauseTargetPlayerId = null;
        npc.playerPauseCooldown = 14;
      } else {
        npc.vx = 0;
        npc.vz = 0;
        npc.facing = Math.atan2(targetP.x - npc.x, targetP.z - npc.z);
        continue;
      }
    } else if (npc.state === 'walking' && (npc.playerPauseCooldown ?? 0) <= 0) {
      const closeHuman = state.players.find(
        (p) =>
          p.isHumanControlled &&
          p.activity === 'walking' &&
          Math.hypot(p.x - npc.x, p.z - npc.z) < 5.5,
      );
      if (closeHuman) {
        npc.pauseForPlayerTimer = 6.5;
        npc.pauseTargetPlayerId = closeHuman.playerId;
        npc.vx = 0;
        npc.vz = 0;
        npc.facing = Math.atan2(closeHuman.x - npc.x, closeHuman.z - npc.z);
        continue;
      }
    }

    if (npc.state !== 'walking') {
      npc.stateTimer -= simDt;
      if (npc.state === 'coffee') {
        npc.needs.caffeine = Math.min(100, npc.needs.caffeine + simDt * 9);
        npc.needs.hunger = Math.min(100, npc.needs.hunger + simDt * 5);
      }
      if (npc.state === 'using_vending') {
        npc.needs.hunger = Math.min(100, npc.needs.hunger + simDt * 11);
        npc.needs.caffeine = Math.min(100, npc.needs.caffeine + simDt * 7);
      }
      if (npc.state === 'studying') npc.needs.knowledge = Math.min(100, npc.needs.knowledge + simDt * 6);
      if (npc.state === 'socializing') npc.needs.social = Math.min(100, npc.needs.social + simDt * 7);
      if (npc.state === 'admiring_fjord') npc.needs.nature = Math.min(100, npc.needs.nature + simDt * 7);
      if (npc.state === 'resting_bench') npc.needs.energy = Math.min(100, npc.needs.energy + simDt * 7);
      if (npc.state === 'exploring_entity') npc.needs.nature = Math.min(100, npc.needs.nature + simDt * 4);

      if (npc.stateTimer <= 0) {
        chooseNextGoal(npc, state.hitboxes, state.npcs, state.activeEvent, rng, state.tickCount + i, state.weather, state.cars, state.simMinuteOfDay);
      }
      continue;
    }

    // Track moving social partner if chasing an NPC
    if (npc.targetEntityId && npc.targetEntityId.startsWith('npc_')) {
      const partner = state.npcs.find((n) => n.id === npc.targetEntityId);
      if (partner && isOutdoorWalker(partner)) {
        npc.targetX = partner.x;
        npc.targetZ = partner.z;
        if (npc.waypoints.length > 0) {
          npc.waypoints[npc.waypoints.length - 1] = { x: partner.x, z: partner.z };
        }
      } else {
        chooseNextGoal(npc, state.hitboxes, state.npcs, state.activeEvent, rng, state.tickCount + i, state.weather, state.cars);
        continue;
      }
    }

    // Follow waypoint graph smoothly without getting hung on walls
    const activeWp = npc.waypoints.length > 0 ? npc.waypoints[0] : { x: npc.targetX, z: npc.targetZ };
    const dx = activeWp.x - npc.x;
    const dz = activeWp.z - npc.z;
    const dist = Math.hypot(dx, dz);

    if (npc.waypoints.length > 1 && dist < 2.4) {
      npc.waypoints.shift();
      continue;
    }

    if (dist < 2.1) {
      if (npc.targetEntityId && npc.targetEntityId.startsWith('npc_')) {
        const partner = state.npcs.find((n) => n.id === npc.targetEntityId);
        if (partner && isOutdoorWalker(partner) && partner.state !== 'socializing') {
          startSocialInteraction(state, npc, partner, rng);
          continue;
        }
      }

      const hb = state.hitboxes.find((h) => h.id === npc.targetEntityId);
      if (hb) {
        if (hb.kind === 'bus_stop') {
          npc.state = 'waiting_bus';
          npc.stateTimer = 18;
          npc.thoughtNo = 'Venter på bussen...';
          npc.thoughtEn = 'Waiting for bus...';
          npc.thoughtTimer = 12;
        } else if (hb.kind === 'vending') {
          npc.state = 'using_vending';
          npc.stateTimer = 5.5 + rng() * 3;
          const react = reactionForEntity('vending', hb.labelNo, state.tickCount + i);
          npc.thoughtNo = react.no;
          npc.thoughtEn = react.en;
          npc.thoughtTimer = 11;
        } else if (hb.kind === 'plaza') {
          npc.state = 'coffee';
          npc.stateTimer = 7 + rng() * 5;
          const react = reactionForEntity('plaza', hb.labelNo, state.tickCount + i);
          npc.thoughtNo = react.no;
          npc.thoughtEn = react.en;
          npc.thoughtTimer = 12;
        } else if (hb.kind === 'bench') {
          npc.state = 'resting_bench';
          npc.stateTimer = 8 + rng() * 5;
          const react = reactionForEntity('bench', hb.labelNo, state.tickCount + i);
          npc.thoughtNo = react.no;
          npc.thoughtEn = react.en;
          npc.thoughtTimer = 12;
        } else if (hb.kind === 'building' || hb.kind === 'house') {
          // Enter building/house ~55% of the time (disappear indoors!) or study outside
          if (rng() < 0.58) {
            npc.state = 'inside_building';
            npc.insideBuildingId = hb.id;
            npc.x = hb.x;
            npc.z = hb.z;
            npc.stateTimer = 10 + rng() * 14;
            npc.currentWillNo = `Inne i ${hb.labelNo}`;
            npc.currentWillEn = `Inside ${hb.label}`;
            npc.thoughtNo = 'Inne og jobber litt.';
            npc.thoughtEn = 'Studying indoors.';
            npc.thoughtTimer = 12;
          } else {
            npc.state = 'studying';
            npc.stateTimer = 7 + rng() * 5;
            const react = reactionForEntity(hb.kind, hb.labelNo, state.tickCount + i);
            npc.thoughtNo = react.no;
            npc.thoughtEn = react.en;
            npc.thoughtTimer = 12;
          }
        } else if (hb.kind === 'boat' || hb.kind === 'boathouse' || hb.kind === 'terrace') {
          npc.state = 'admiring_fjord';
          npc.stateTimer = 6 + rng() * 5;
          const react = reactionForEntity(hb.kind, hb.labelNo, state.tickCount + i);
          npc.thoughtNo = react.no;
          npc.thoughtEn = react.en;
          npc.thoughtTimer = 12;
        } else {
          npc.state = 'exploring_entity';
          npc.stateTimer = 5 + rng() * 4;
          const react = reactionForEntity(hb.kind, hb.labelNo, state.tickCount + i);
          npc.thoughtNo = react.no;
          npc.thoughtEn = react.en;
          npc.thoughtTimer = 11;
        }
        npc.vx = 0;
        npc.vz = 0;
        continue;
      }

      chooseNextGoal(npc, state.hitboxes, state.npcs, state.activeEvent, rng, state.tickCount + i, state.weather, state.cars);
      continue;
    }

    const dirX = dx / dist;
    const dirZ = dz / dist;
    const steer = computeAvoidanceSteer(npc.x, npc.z, dirX, dirZ, state.hitboxes);

    let moveX = dirX + steer.steerX * 1.15;
    let moveZ = dirZ + steer.steerZ * 1.15;
    const moveLen = Math.hypot(moveX, moveZ) || 1;
    moveX /= moveLen;
    moveZ /= moveLen;

    const weatherSpeedMult =
      state.weather === 'rain' ? 1.24 : state.weather === 'snow' ? 0.94 : 1.0;
    const effSpeed = npc.speed * weatherSpeedMult;
    const step = effSpeed * simDt;
    npc.vx = moveX * effSpeed;
    npc.vz = moveZ * effSpeed;
    npc.x += moveX * step;
    npc.z += moveZ * step;
    npc.walkDist += step;
    npc.facing = Math.atan2(moveX, moveZ);

    const resolved = resolveNpcCollisions(
      npc,
      state.hitboxes,
      state.npcs,
      state.buses,
      state.cars,
      state.bikes,
      state.players,
    );
    npc.x = resolved.x;
    npc.z = resolved.z;

    // Stuck-recovery failsafe: if displacement over 1.8s is tiny, pick a fresh unobstructed route!
    npc.stuckTimer += simDt;
    if (npc.stuckTimer >= 1.8) {
      const movedDist = Math.hypot(npc.x - npc.lastCheckX, npc.z - npc.lastCheckZ);
      npc.lastCheckX = npc.x;
      npc.lastCheckZ = npc.z;
      npc.stuckTimer = 0;
      if (movedDist < 0.55) {
        if (isSpotBlocked(npc.x, npc.z, state.hitboxes, 0.35)) {
          const safe = getSafeWalkPoint(rng, state.hitboxes);
          npc.x = safe.x;
          npc.z = safe.z;
        }
        chooseNextGoal(npc, state.hitboxes, state.npcs, state.activeEvent, rng, state.tickCount + i + 31, state.weather, state.cars);
        continue;
      }
    }

    if (
      resolved.collidedWithId &&
      resolved.collidedWithId.startsWith('npc_') &&
      rng() < 0.04 &&
      npc.speechTimer <= 0
    ) {
      const other = state.npcs.find((n) => n.id === resolved.collidedWithId);
      if (other && other.state === 'walking' && other.speechTimer <= 0) {
        startSocialInteraction(state, npc, other, rng);
      }
    }
  }
}

function startSocialInteraction(
  state: SimulationState,
  a: NpcAgent,
  b: NpcAgent,
  rng: () => number,
): void {
  const existingRel = a.relationships[b.id];
  const affinity = existingRel ? existingRel.affinity : 15;
  const script = generateConversation(a, b, affinity, state.tickCount + Math.floor(rng() * 100));

  a.state = 'socializing';
  b.state = 'socializing';
  a.stateTimer = 8.5;
  b.stateTimer = 8.5;
  a.vx = 0;
  a.vz = 0;
  b.vx = 0;
  b.vz = 0;

  a.facing = Math.atan2(b.x - a.x, b.z - a.z);
  b.facing = Math.atan2(a.x - b.x, a.z - b.z);

  a.speechNo = script.a.no;
  a.speechEn = script.a.en;
  a.speechPartnerId = b.id;
  a.speechTimer = 8.5;

  b.speechNo = script.b.no;
  b.speechEn = script.b.en;
  b.speechPartnerId = a.id;
  b.speechTimer = 8.5;

  const timeLabel = formatSimTime(state.simMinuteOfDay);
  a.recentChatLog.unshift({
    speaker: a.name.split(' ')[0],
    no: script.a.no,
    en: script.a.en,
    timeLabel,
  });
  a.recentChatLog.unshift({
    speaker: b.name.split(' ')[0],
    no: script.b.no,
    en: script.b.en,
    timeLabel,
  });
  if (a.recentChatLog.length > 8) a.recentChatLog.length = 8;

  b.recentChatLog.unshift({
    speaker: a.name.split(' ')[0],
    no: script.a.no,
    en: script.a.en,
    timeLabel,
  });
  b.recentChatLog.unshift({
    speaker: b.name.split(' ')[0],
    no: script.b.no,
    en: script.b.en,
    timeLabel,
  });
  if (b.recentChatLog.length > 8) b.recentChatLog.length = 8;

  const nextAff = Math.max(-100, Math.min(100, affinity + script.deltaAffinity));
  const isPartner = a.partnerId === b.id;
  const nextLabel: RelationshipEntry['label'] = isPartner
    ? 'Partner'
    : nextAff > 65
      ? 'Crush'
      : nextAff < -15
        ? 'Rival'
        : nextAff > 25
          ? 'Friend'
          : 'Acquaintance';

  a.relationships[b.id] = {
    targetId: b.id,
    targetName: b.name,
    affinity: nextAff,
    trust: Math.max(0, Math.min(100, (existingRel?.trust ?? 50) + Math.round(script.deltaAffinity * 0.5))),
    label: nextLabel,
  };
  b.relationships[a.id] = {
    targetId: a.id,
    targetName: a.name,
    affinity: nextAff,
    trust: Math.max(0, Math.min(100, (b.relationships[a.id]?.trust ?? 50) + Math.round(script.deltaAffinity * 0.5))),
    label: nextLabel,
  };

  a.mood = evaluateMood(a);
  b.mood = evaluateMood(b);

  addStory(state, {
    id: `story_${state.tickCount}_${a.id}_${b.id}`,
    category: script.category,
    npcIds: [a.id, b.id],
    npcNames: `${a.name} & ${b.name}`,
    textNo: script.storyNo(a.name.split(' ')[0], b.name.split(' ')[0]),
    textEn: script.storyEn(a.name.split(' ')[0], b.name.split(' ')[0]),
    simTimeLabel: timeLabel,
    worldX: (a.x + b.x) * 0.5,
    worldZ: (a.z + b.z) * 0.5,
    createdMs: Date.now(),
  });
}

export function triggerCampusEvent(state: SimulationState, event: CampusEventType): void {
  state.activeEvent = event;
  state.eventTimer = 28;
  const rng = mulberry32(state.tickCount + 911);
  const timeLabel = formatSimTime(state.simMinuteOfDay);

  if (event === 'coffee_rush') {
    addStory(state, {
      id: `evt_coffee_${state.tickCount}`,
      category: 'coffee',
      npcIds: [],
      npcNames: 'Ankeret Kaffebar',
      textNo: 'Nystekte kanelboller på Ankeret! Studentene strømmer til torget.',
      textEn: 'Fresh cinnamon buns out at Ankeret! Students are rushing to the plaza.',
      simTimeLabel: timeLabel,
      worldX: 20,
      worldZ: 40,
      createdMs: Date.now(),
    });
  } else if (event === 'lecture_bell') {
    addStory(state, {
      id: `evt_lecture_${state.tickCount}`,
      category: 'study',
      npcIds: [],
      npcNames: 'NTNU Ålesund',
      textNo: 'Forelesningsklokka ringer over NMK, Ankeret og Teknologibygget!',
      textEn: 'Lecture bell rings across NMK, Ankeret, and Teknologibygget!',
      simTimeLabel: timeLabel,
      worldX: 0,
      worldZ: 0,
      createdMs: Date.now(),
    });
  } else if (event === 'regatta') {
    addStory(state, {
      id: `evt_regatta_${state.tickCount}`,
      category: 'fjord',
      npcIds: [],
      npcNames: 'NTNU Seilklubb',
      textNo: 'Studentregatta starter ved Naustene i Borgundfjorden!',
      textEn: 'Student sailboat regatta kicking off down at the Borgundfjorden boathouses!',
      simTimeLabel: timeLabel,
      worldX: -104,
      worldZ: 24,
      createdMs: Date.now(),
    });
  } else if (event === 'bus_arrival') {
    addStory(state, {
      id: `evt_bus_${state.tickCount}`,
      category: 'bus',
      npcIds: [],
      npcNames: 'Fram Buss 30-seter',
      textNo: 'Morgenrush på busstoppene—studenter fyller 30-seters bussene!',
      textEn: 'Commuter rush at the campus stops—students piling into the 30-seat buses!',
      simTimeLabel: timeLabel,
      worldX: 4,
      worldZ: 27,
      createdMs: Date.now(),
    });
  }

  for (let i = 0; i < state.npcs.length; i++) {
    const npc = state.npcs[i];
    if (!isOutdoorWalker(npc)) continue;
    if (rng() < 0.72) {
      chooseNextGoal(npc, state.hitboxes, state.npcs, event, rng, state.tickCount + i, state.weather, state.cars);
    }
  }
}

export function setCampusWeather(state: SimulationState, weather: WeatherType): void {
  state.weather = weather;
  for (let i = 0; i < state.npcs.length; i++) {
    const npc = state.npcs[i];
    if (i % 2 === 0) {
      const th = pickThoughtForNpc(npc, state.tickCount + i * 3, weather);
      npc.thoughtNo = th.no;
      npc.thoughtEn = th.en;
      npc.thoughtTimer = 12 + (i % 6);
    }
  }
}

function applyMovedOffsetsToHitboxes(state: SimulationState): void {
  for (const [id, pos] of Object.entries(state.movedEntities)) {
    const hb = state.hitboxes.find((h) => h.id === id);
    if (!hb) continue;
    const dx = pos.x - hb.x;
    const dz = pos.z - hb.z;
    hb.x = pos.x;
    hb.z = pos.z;
    hb.interactionSpotX += dx;
    hb.interactionSpotZ += dz;
  }
}

export function isEntityMovable(ref: SelectedEntityRef, hitboxes: EntityHitbox[]): boolean {
  if (!ref || ref.type === 'player') return false;
  if (ref.type === 'npc' || ref.type === 'bus' || ref.type === 'car' || ref.type === 'bike') {
    return true;
  }
  const hb = hitboxes.find((h) => h.id === ref.id);
  if (!hb) return false;
  if (
    hb.kind === 'building' ||
    hb.kind === 'house' ||
    hb.kind === 'boathouse' ||
    hb.kind === 'terrace' ||
    hb.id === 'roundabout_island'
  ) {
    return false;
  }
  return true;
}

export function isEntityDeletable(ref: SelectedEntityRef, hitboxes: EntityHitbox[]): boolean {
  return isEntityMovable(ref, hitboxes);
}

export function deletedEntityCheck(state: SimulationState, id: string): boolean {
  return state.deletedEntityIds.includes(id);
}

export function deleteWorldEntity(state: SimulationState, ref: SelectedEntityRef): boolean {
  if (!ref || !isEntityDeletable(ref, state.hitboxes)) return false;

  if (ref.type === 'npc') {
    const idx = state.npcs.findIndex((n) => n.id === ref.id);
    if (idx === -1) return false;
    const removed = state.npcs[idx];
    if (removed.partnerId) {
      const partner = state.npcs.find((p) => p.id === removed.partnerId);
      if (partner) {
        partner.partnerId = null;
        partner.partnerName = null;
        partner.relationshipStatus = 'Single';
      }
    }
    for (const bus of state.buses) {
      bus.passengerIds = bus.passengerIds.filter((pid) => pid !== removed.id);
    }
    for (const car of state.cars) {
      if (car.driverId === removed.id) car.driverId = null;
    }
    for (const bike of state.bikes) {
      if (bike.riderId === removed.id) bike.riderId = null;
    }
    state.npcs.splice(idx, 1);
    if (!state.deletedEntityIds.includes(ref.id)) {
      state.deletedEntityIds.push(ref.id);
    }
    return true;
  }

  if (ref.type === 'bus') {
    const idx = state.buses.findIndex((b) => b.id === ref.id);
    if (idx === -1) return false;
    const bus = state.buses[idx];
    for (const pid of bus.passengerIds) {
      const rider = state.npcs.find((n) => n.id === pid);
      if (rider) {
        rider.state = 'walking';
        rider.ridingBusId = null;
        rider.busSeatIndex = -1;
        rider.x = Math.min(120, Math.max(-92, bus.x + 2.5));
        rider.z = bus.z;
      }
    }
    for (const pl of state.players) {
      if (pl.activity === 'riding_bus' && pl.activityTargetId === bus.id) {
        pl.activity = 'walking';
        pl.activityTargetId = null;
        pl.x = bus.x + 2.5;
        pl.z = bus.z;
      }
    }
    state.buses.splice(idx, 1);
    if (!state.deletedEntityIds.includes(ref.id)) {
      state.deletedEntityIds.push(ref.id);
    }
    return true;
  }

  if (ref.type === 'car') {
    const idx = state.cars.findIndex((c) => c.id === ref.id);
    if (idx === -1) return false;
    const car = state.cars[idx];
    if (car.driverId) {
      const drv = state.npcs.find((n) => n.id === car.driverId);
      if (drv) {
        drv.state = 'walking';
        drv.drivingCarId = null;
        drv.x = car.x + 2.0;
        drv.z = car.z;
      }
    }
    for (const pl of state.players) {
      if (pl.activity === 'driving_car' && pl.activityTargetId === car.id) {
        pl.activity = 'walking';
        pl.activityTargetId = null;
        pl.carSpeed = 0;
        pl.x = car.x + 2.0;
        pl.z = car.z;
      }
    }
    state.cars.splice(idx, 1);
    if (!state.deletedEntityIds.includes(ref.id)) {
      state.deletedEntityIds.push(ref.id);
    }
    return true;
  }

  if (ref.type === 'bike') {
    const idx = state.bikes.findIndex((bk) => bk.id === ref.id);
    if (idx === -1) return false;
    const bike = state.bikes[idx];
    if (bike.riderId) {
      const r = state.npcs.find((n) => n.id === bike.riderId);
      if (r) {
        r.state = 'walking';
        r.ridingBikeId = null;
        r.x = bike.x + 1.2;
        r.z = bike.z;
      }
    }
    for (const pl of state.players) {
      if (pl.activity === 'riding_bike' && pl.activityTargetId === bike.id) {
        pl.activity = 'walking';
        pl.activityTargetId = null;
        pl.carSpeed = 0;
        pl.x = bike.x + 1.2;
        pl.z = bike.z;
      }
    }
    state.bikes.splice(idx, 1);
    if (!state.deletedEntityIds.includes(ref.id)) {
      state.deletedEntityIds.push(ref.id);
    }
    return true;
  }

  // Hitbox (built item OR world prop/tree/bench/parked car/vending/boat)
  if (ref.id.startsWith('build_')) {
    return removeBuiltItem(state, ref.id);
  }
  const hbIdx = state.hitboxes.findIndex((h) => h.id === ref.id);
  if (hbIdx === -1) return false;
  state.hitboxes.splice(hbIdx, 1);
  delete state.movedEntities[ref.id];
  if (!state.deletedEntityIds.includes(ref.id)) {
    state.deletedEntityIds.push(ref.id);
  }
  for (const npc of state.npcs) {
    if (npc.targetEntityId === ref.id) {
      npc.targetEntityId = null;
    }
  }
  return true;
}

export function sparkNpcThought(
  state: SimulationState,
  npcId: string,
  thoughtNoInput: string,
  thoughtEnInput: string,
  moodOverride?: MoodType,
): boolean {
  const npc = state.npcs.find((n) => n.id === npcId);
  if (!npc) return false;

  const cleanNo = (thoughtNoInput.trim() || thoughtEnInput.trim()).slice(0, 80);
  const cleanEn = (thoughtEnInput.trim() || thoughtNoInput.trim()).slice(0, 80);
  if (!cleanNo) return false;

  npc.thoughtNo = cleanNo;
  npc.thoughtEn = cleanEn;
  npc.thoughtTimer = 22;

  if (moodOverride) {
    npc.mood = moodOverride;
    if (moodOverride === 'Kaffetørst') {
      npc.needs.caffeine = 14;
    } else if (moodOverride === 'Inspirert') {
      npc.needs.knowledge = 84;
    } else if (moodOverride === 'Stressa') {
      npc.needs.energy = 18;
    } else if (moodOverride === 'Koselig') {
      npc.needs.nature = 84;
      npc.needs.energy = 72;
    } else if (moodOverride === 'Forelsket' || moodOverride === 'Yr') {
      npc.needs.social = 74;
      npc.needs.energy = 75;
    }
  }

  // Nudge outdoor walkers right away so inspired thoughts trigger immediate visible behavior
  if (isOutdoorWalker(npc) && moodOverride) {
    const rng = mulberry32(state.tickCount + 541);
    if (moodOverride === 'Kaffetørst') {
      const plaza = state.hitboxes.find((h) => h.id === 'plaza_ankeret_coffee');
      if (plaza) {
        npc.targetEntityId = plaza.id;
        npc.state = 'walking';
        setWalkingTarget(npc, plaza.interactionSpotX, plaza.interactionSpotZ, state.hitboxes);
        npc.currentWillNo = 'Kaffelysten — går mot Ankeret!';
        npc.currentWillEn = 'Craving coffee — heading to Ankeret!';
      }
    } else if (moodOverride === 'Koselig') {
      const fjord = pickInteractableByKind(state.hitboxes, ['boathouse', 'boat', 'terrace'], rng);
      if (fjord) {
        npc.targetEntityId = fjord.id;
        npc.state = 'walking';
        setWalkingTarget(npc, fjord.interactionSpotX, fjord.interactionSpotZ, state.hitboxes);
        npc.currentWillNo = `Rusler til ${fjord.labelNo}`;
        npc.currentWillEn = `Strolling to ${fjord.label}`;
      }
    } else if (moodOverride === 'Forelsket' || moodOverride === 'Yr') {
      const partner = npc.partnerId
        ? state.npcs.find((n) => n.id === npc.partnerId && isOutdoorWalker(n))
        : state.npcs.find((n) => n.id !== npc.id && isOutdoorWalker(n));
      if (partner) {
        npc.targetEntityId = partner.id;
        npc.state = 'walking';
        setWalkingTarget(npc, partner.x, partner.z, state.hitboxes);
        npc.currentWillNo = `Skynder seg bort til ${partner.name.split(' ')[0]}`;
        npc.currentWillEn = `Hurrying over to ${partner.name.split(' ')[0]}`;
      }
    } else if (moodOverride === 'Inspirert' || moodOverride === 'Stressa') {
      const bldg = pickInteractableByKind(state.hitboxes, ['building', 'house'], rng);
      if (bldg) {
        npc.targetEntityId = bldg.id;
        npc.state = 'walking';
        setWalkingTarget(npc, bldg.interactionSpotX, bldg.interactionSpotZ, state.hitboxes);
        npc.currentWillNo = `På vei til ${bldg.labelNo}`;
        npc.currentWillEn = `Heading to ${bldg.label}`;
      }
    }
  }

  addStory(state, {
    id: `spark_${Date.now()}_${npc.id}`,
    category: moodOverride === 'Forelsket' || moodOverride === 'Yr' ? 'romance' : moodOverride === 'Kaffetørst' ? 'coffee' : 'study',
    npcIds: [npc.id],
    npcNames: npc.name,
    textNo: `${npc.name.split(' ')[0]} fikk en plutselig innskytelse: «${cleanNo}»`,
    textEn: `${npc.name.split(' ')[0]} had a sudden thought spark: "${cleanEn}"`,
    simTimeLabel: formatSimTime(state.simMinuteOfDay),
    worldX: npc.x,
    worldZ: npc.z,
    createdMs: Date.now(),
  });
  return true;
}

export function moveWorldEntity(
  state: SimulationState,
  ref: SelectedEntityRef,
  x: number,
  z: number,
): boolean {
  if (!ref || !isEntityMovable(ref, state.hitboxes)) return false;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  const nx = Math.round(Math.max(-124, Math.min(124, x)) * 10) / 10;
  const nz = Math.round(Math.max(-124, Math.min(124, z)) * 10) / 10;

  if (ref.type === 'npc') {
    const npc = state.npcs.find((n) => n.id === ref.id);
    if (!npc) return false;
    if (isWaterPoint(nx, nz)) return false;
    npc.x = nx;
    npc.z = nz;
    const resolved = resolveNpcCollisions(
      npc,
      state.hitboxes,
      state.npcs,
      state.buses,
      state.cars,
      state.bikes,
      state.players,
    );
    npc.x = resolved.x;
    npc.z = resolved.z;
    npc.targetX = npc.x;
    npc.targetZ = npc.z;
    npc.waypoints = [];
    npc.vx = 0;
    npc.vz = 0;
    npc.state = 'walking';
    npc.stateTimer = 1.5;
    npc.insideBuildingId = null;
    npc.ridingBusId = null;
    npc.busSeatIndex = -1;
    npc.drivingCarId = null;
    npc.ridingBikeId = null;
    return true;
  }

  if (ref.type === 'bus') {
    const bus = state.buses.find((b) => b.id === ref.id);
    if (!bus) return false;
    bus.x = nx;
    bus.z = nz;
    bus.stopWaitTimer = 0;
    for (const pid of bus.passengerIds) {
      const rider = state.npcs.find((n) => n.id === pid);
      if (rider) {
        rider.x = nx;
        rider.z = nz;
      }
    }
    return true;
  }

  if (ref.type === 'car') {
    const car = state.cars.find((c) => c.id === ref.id);
    if (!car) return false;
    car.x = nx;
    car.z = nz;
    if (car.driverId) {
      const drv = state.npcs.find((n) => n.id === car.driverId);
      if (drv) {
        drv.x = nx;
        drv.z = nz;
      }
    }
    return true;
  }

  if (ref.type === 'bike') {
    const bike = state.bikes.find((bk) => bk.id === ref.id);
    if (!bike) return false;
    bike.x = nx;
    bike.z = nz;
    if (bike.riderId) {
      const r = state.npcs.find((n) => n.id === bike.riderId);
      if (r) {
        r.x = nx;
        r.z = nz;
      }
    }
    return true;
  }

  const hb = state.hitboxes.find((h) => h.id === ref.id);
  if (!hb) return false;
  if (hb.kind !== 'boat' && isWaterPoint(nx, nz)) return false;

  const dx = nx - hb.x;
  const dz = nz - hb.z;
  hb.x = nx;
  hb.z = nz;
  hb.interactionSpotX = Math.round((hb.interactionSpotX + dx) * 10) / 10;
  hb.interactionSpotZ = Math.round((hb.interactionSpotZ + dz) * 10) / 10;

  if (hb.id.startsWith('build_')) {
    const built = state.builtItems.find((b) => b.id === hb.id);
    if (built) {
      built.x = nx;
      built.z = nz;
    }
  } else {
    state.movedEntities[hb.id] = { x: nx, z: nz };
  }
  return true;
}

function rebuildBuiltHitboxes(state: SimulationState): void {
  state.hitboxes = state.hitboxes.filter((h) => !h.id.startsWith('build_'));
  for (const item of state.builtItems) {
    state.hitboxes.push(buildHitboxForPlacedItem(item));
  }
  applyMovedOffsetsToHitboxes(state);
}

export function placeBuiltItem(
  state: SimulationState,
  itemType: BuiltItemType,
  x: number,
  z: number,
  rotation = 0,
  builderName = 'Campus Guest',
): PlacedBuildItem | null {
  if (!isValidBuildSpot(x, z, itemType, state.hitboxes)) {
    return null;
  }
  const cleanX = Math.round(x * 10) / 10;
  const cleanZ = Math.round(z * 10) / 10;
  const cleanRot = Math.round(rotation * 100) / 100;
  const id = `build_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const item: PlacedBuildItem = {
    id,
    itemType,
    x: cleanX,
    z: cleanZ,
    rotation: cleanRot,
    builderName: builderName.slice(0, 48) || 'Campus Guest',
    createdMs: Date.now(),
  };
  state.builtItems.push(item);
  if (state.builtItems.length > 80) {
    state.builtItems.shift();
  }
  rebuildBuiltHitboxes(state);
  return item;
}

export function removeBuiltItem(state: SimulationState, buildId: string): boolean {
  const idx = state.builtItems.findIndex((b) => b.id === buildId);
  if (idx === -1) return false;
  state.builtItems.splice(idx, 1);
  rebuildBuiltHitboxes(state);
  return true;
}

export function syncBuiltItemsFromRemote(
  state: SimulationState,
  remoteItems: PlacedBuildItem[],
): void {
  state.builtItems = remoteItems.slice(0, 80);
  rebuildBuiltHitboxes(state);
}

// =====================================================================
// PLAY MODE ("CLUB PENGUIN ON CAMPUS") — CHARACTER SETUP, DROP-OFF & GAMEPLAY
// =====================================================================

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PLAYER_ORIENTATIONS: SexualOrientation[] = [
  'Straight',
  'Bisexual',
  'Gay',
  'Lesbian',
  'Pansexual',
  'Asexual',
];

function randPick<T>(arr: readonly T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

export function randomizeBioStats(seed?: number): {
  age: number;
  birthday: string;
  orientation: SexualOrientation;
} {
  const rng = mulberry32(seed ?? Math.floor(Math.random() * 1e9));
  const age = 19 + Math.floor(rng() * 16);
  const month = randPick(MONTHS, rng);
  const day = String(1 + Math.floor(rng() * 28)).padStart(2, '0');
  const birthYear = 2026 - age;
  return {
    age,
    birthday: `${month} ${day}, ${birthYear}`,
    orientation: randPick(PLAYER_ORIENTATIONS, rng),
  };
}

export function randomizePlayerGoal(seed?: number): {
  role: string;
  roleNo: string;
  lifeGoalEn: string;
  lifeGoalNo: string;
} {
  const rng = mulberry32(seed ?? Math.floor(Math.random() * 1e9));
  const role = randPick(ROLES, rng);
  const goal = randPick(LIFE_GOALS, rng);
  return {
    role: role.en,
    roleNo: role.no,
    lifeGoalEn: goal.en,
    lifeGoalNo: goal.no,
  };
}

export function randomizePersonality(seed?: number): PersonalityTraits {
  const rng = mulberry32(seed ?? Math.floor(Math.random() * 1e9));
  return {
    extraversion: Math.round((0.2 + rng() * 0.78) * 100) / 100,
    conscientiousness: Math.round((0.2 + rng() * 0.78) * 100) / 100,
    curiosity: Math.round((0.2 + rng() * 0.78) * 100) / 100,
    spontaneity: Math.round((0.2 + rng() * 0.78) * 100) / 100,
    dramaProneness: Math.round((0.15 + rng() * 0.75) * 100) / 100,
  };
}

export function randomizeAppearance(
  gender: GenderIdentity = 'Non-binary',
  seed?: number,
): NpcAppearance {
  const rng = mulberry32(seed ?? Math.floor(Math.random() * 1e9));
  const fashionStyle = randPick(FASHION_BY_TRAITS[gender] || FASHION_BY_TRAITS['Non-binary'], rng);
  const hairStyle = randPick(HAIR_BY_GENDER[gender] || HAIR_BY_GENDER['Non-binary'], rng);
  return {
    jacketColor: randPick(JACKET_COLORS, rng),
    pantsColor: randPick(PANTS_COLORS, rng),
    hairColor: randPick(HAIR_COLORS, rng),
    skinColor: randPick(SKIN_COLORS, rng),
    accentColor: randPick(ACCENT_COLORS, rng),
    hasBackpack: rng() < 0.75,
    hasBeanie: hairStyle === 'beanie' || rng() < 0.25,
    hasScarf: fashionStyle === 'cozy_knit' || rng() < 0.35,
    hasSkirt: gender === 'Woman' ? rng() < 0.38 : gender === 'Non-binary' ? rng() < 0.2 : false,
    fashionStyle,
    hairStyle,
    heightScale: Math.round((0.95 + rng() * 0.1) * 100) / 100,
  };
}

export function randomizePlayerStats(
  gender: GenderIdentity = 'Non-binary',
  seed?: number,
): Omit<HumanPlayerProfile, 'playerId' | 'name' | 'gender'> {
  const s = seed ?? Math.floor(Math.random() * 1e9);
  return {
    ...randomizeBioStats(s + 11),
    ...randomizePlayerGoal(s + 23),
    personality: randomizePersonality(s + 37),
    appearance: randomizeAppearance(gender, s + 53),
  };
}

function sampleArrivalRoute(progress: number): { x: number; z: number; angle: number } {
  const pts = ARRIVAL_DROP_OFF_ROUTE;
  const maxIdx = pts.length - 1;
  const clamped = Math.max(0, Math.min(1, progress));
  const f = clamped * maxIdx;
  const i = Math.min(maxIdx - 1, Math.floor(f));
  const t = f - i;
  const a = pts[i];
  const b = pts[i + 1];
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    angle: Math.atan2(b.z - a.z, b.x - a.x),
  };
}

export function spawnHumanPlayer(
  state: SimulationState,
  profile: HumanPlayerProfile,
  ownerUid: string,
  skipArrival = false,
): HumanPlayerState {
  const startPose = sampleArrivalRoute(0);
  const spawnX = skipArrival ? 4.2 : startPose.x;
  const spawnZ = skipArrival ? 34.0 : startPose.z;

  const existingIdx = state.players.findIndex((p) => p.playerId === profile.playerId);
  const player: HumanPlayerState = {
    ...profile,
    isHumanControlled: true,
    isLocal: true,
    ownerUid,
    x: spawnX,
    z: spawnZ,
    vx: 0,
    vz: 0,
    facing: 0,
    jumpY: 0,
    jumpVy: 0,
    walkDist: 0,
    activity: skipArrival ? 'walking' : 'arriving_car',
    activityTargetId: null,
    activityTimer: 0,
    carSpeed: 0,
    needs: { ...DEFAULT_PLAYER_NEEDS },
    chatMessage: null,
    chatSentAtMs: 0,
    arrivalProgress: skipArrival ? 1 : 0,
    arrivalCarX: startPose.x,
    arrivalCarZ: startPose.z,
    arrivalCarAngle: startPose.angle,
    thoughtNo: 'Endelig på campus i Ålesund!',
    thoughtEn: 'Finally arriving at NTNU Ålesund!',
    targetX: spawnX,
    targetZ: spawnZ,
    waypoints: [],
    stateTimer: 2,
    updatedMs: Date.now(),
  };

  if (existingIdx >= 0) {
    state.players[existingIdx] = player;
  } else {
    state.players.push(player);
  }

  addStory(state, {
    id: `story_join_${Date.now()}_${profile.playerId}`,
    category: 'study',
    npcIds: [],
    npcNames: profile.name,
    textNo: `${profile.name} ankom NTNU Ålesund med bil!`,
    textEn: `${profile.name} just arrived at NTNU Ålesund by car!`,
    simTimeLabel: formatSimTime(state.simMinuteOfDay),
    worldX: 4.2,
    worldZ: 34.0,
    createdMs: Date.now(),
  });
  return player;
}

export function updateHumanPlayerProfile(
  state: SimulationState,
  playerId: string,
  patch: Partial<HumanPlayerProfile>,
): HumanPlayerState | null {
  const player = state.players.find((p) => p.playerId === playerId);
  if (!player) return null;
  if (patch.name !== undefined) player.name = patch.name;
  if (patch.gender !== undefined) player.gender = patch.gender;
  if (patch.age !== undefined) player.age = patch.age;
  if (patch.birthday !== undefined) player.birthday = patch.birthday;
  if (patch.orientation !== undefined) player.orientation = patch.orientation;
  if (patch.role !== undefined) player.role = patch.role;
  if (patch.roleNo !== undefined) player.roleNo = patch.roleNo;
  if (patch.lifeGoalEn !== undefined) player.lifeGoalEn = patch.lifeGoalEn;
  if (patch.lifeGoalNo !== undefined) player.lifeGoalNo = patch.lifeGoalNo;
  if (patch.personality !== undefined) player.personality = { ...patch.personality };
  if (patch.appearance !== undefined) player.appearance = { ...patch.appearance };
  if (patch.outfitId !== undefined) player.outfitId = patch.outfitId;
  player.updatedMs = Date.now();
  return player;
}

function exitPlayerCurrentActivity(state: SimulationState, player: HumanPlayerState): void {
  if (player.activity === 'driving_car' && player.activityTargetId) {
    const car = state.cars.find((c) => c.id === player.activityTargetId);
    if (car) {
      car.drivenByPlayerId = null;
      player.x = Math.min(122, Math.max(-92, car.x - Math.sin(car.angle) * 2.2));
      player.z = Math.min(122, Math.max(-122, car.z + Math.cos(car.angle) * 2.2));
    }
  } else if (player.activity === 'riding_bike' && player.activityTargetId) {
    const bike = state.bikes.find((b) => b.id === player.activityTargetId);
    if (bike) {
      bike.riddenByPlayerId = null;
      player.x = bike.x + 1.1;
      player.z = bike.z;
    }
  } else if (player.activity === 'riding_bus' && player.activityTargetId) {
    const bus = state.buses.find((b) => b.id === player.activityTargetId);
    if (bus) {
      player.x = Math.min(122, Math.max(-92, bus.x - Math.sin(bus.angle) * 2.6));
      player.z = Math.min(122, Math.max(-122, bus.z + Math.cos(bus.angle) * 2.6));
    }
  } else if (player.activity === 'inside_building' && player.activityTargetId) {
    const hb = state.hitboxes.find((h) => h.id === player.activityTargetId);
    if (hb) {
      player.x = hb.interactionSpotX;
      player.z = hb.interactionSpotZ;
    }
  }
  player.activity = 'walking';
  player.activityTargetId = null;
  player.activityTimer = 0;
  player.carSpeed = 0;
}

export function setPlayerHumanControl(
  state: SimulationState,
  playerId: string,
  humanControlled: boolean,
): HumanPlayerState | null {
  const player = state.players.find((p) => p.playerId === playerId);
  if (!player) return null;

  if (!humanControlled) {
    // Switching back to Creator Mode -> AI takes over avatar autonomously
    exitPlayerCurrentActivity(state, player);
    player.isHumanControlled = false;
    player.activity = 'npc_takeover';
    player.stateTimer = 0.5;
    player.waypoints = [];
    player.jumpY = 0;
    player.jumpVy = 0;
    player.thoughtNo = 'Utforsker campus på egen hånd';
    player.thoughtEn = 'Exploring campus autonomously';
  } else {
    player.isHumanControlled = true;
    player.activity = 'walking';
    player.activityTargetId = null;
    player.waypoints = [];
    player.vx = 0;
    player.vz = 0;
    player.jumpY = 0;
    player.jumpVy = 0;
    player.thoughtNo = 'Tilbake i kontroll!';
    player.thoughtEn = 'Back in control!';
  }
  player.updatedMs = Date.now();
  return player;
}

export function mergeRemotePlayers(
  state: SimulationState,
  remotePlayers: HumanPlayerState[],
  localPlayerId: string | null,
): void {
  const byId = new Map<string, HumanPlayerState>();
  for (const rp of remotePlayers) {
    byId.set(rp.playerId, rp);
  }
  const nextList: HumanPlayerState[] = [];
  const existingLocal = localPlayerId
    ? state.players.find((p) => p.playerId === localPlayerId)
    : undefined;
  if (existingLocal) {
    nextList.push(existingLocal);
    byId.delete(existingLocal.playerId);
  }
  for (const rp of byId.values()) {
    nextList.push({
      ...rp,
      jumpY: rp.jumpY ?? 0,
      jumpVy: rp.jumpVy ?? 0,
      needs: rp.needs ? { ...DEFAULT_PLAYER_NEEDS, ...rp.needs } : { ...DEFAULT_PLAYER_NEEDS },
      isLocal: rp.playerId === localPlayerId,
    });
  }
  state.players = nextList;
}

export function sendPlayerChat(
  state: SimulationState,
  playerId: string,
  rawMessage: string,
): string | null {
  const msg = rawMessage.trim().slice(0, 140);
  if (!msg) return null;
  const player = state.players.find((p) => p.playerId === playerId);
  if (!player) return null;

  player.chatMessage = msg;
  player.chatSentAtMs = Date.now();
  player.updatedMs = Date.now();
  if (!player.needs) player.needs = { ...DEFAULT_PLAYER_NEEDS };
  player.needs.social = Math.min(100, player.needs.social + 10);
  player.needs.fun = Math.min(100, player.needs.fun + 5);

  const nearbyCandidates = state.npcs
    .filter((n) => isOutdoorWalker(n))
    .map((n) => ({ npc: n, d: Math.hypot(n.x - player.x, n.z - player.z) }))
    .filter((item) => item.d < 12)
    .sort((a, b) => a.d - b.d);

  if (nearbyCandidates.length > 0) {
    const closest = nearbyCandidates[0].npc;
    closest.pauseForPlayerTimer = 0;
    closest.pauseTargetPlayerId = null;
    closest.playerPauseCooldown = 12;
    const reply = generatePlayerNpcReply(
      closest,
      player.name,
      msg,
      state.tickCount + Math.floor(Math.abs(player.x) * 7),
      state.simMinuteOfDay,
      state.weather,
    );
    closest.speechNo = reply.no;
    closest.speechEn = reply.en;
    closest.speechTimer = 7.5;
    closest.facing = Math.atan2(player.x - closest.x, player.z - closest.z);
    closest.recentChatLog.unshift({
      speaker: closest.name.split(' ')[0],
      no: reply.no,
      en: reply.en,
      timeLabel: formatSimTime(state.simMinuteOfDay),
    });
    if (closest.recentChatLog.length > 8) closest.recentChatLog.length = 8;

    const otherHumanNearby = state.players.some(
      (p) =>
        p.playerId !== player.playerId &&
        p.isHumanControlled &&
        Math.hypot(p.x - player.x, p.z - player.z) < 10,
    );
    if ((otherHumanNearby || nearbyCandidates.length > 1) && nearbyCandidates.length > 1) {
      const second = nearbyCandidates[1].npc;
      if (otherHumanNearby || Math.abs(state.tickCount) % 2 === 0) {
        const chime = generateGroupChimeIn(second, player.name, msg, state.tickCount + 19);
        second.speechNo = chime.no;
        second.speechEn = chime.en;
        second.speechTimer = 6.8;
        second.facing = Math.atan2(player.x - second.x, player.z - second.z);
      }
    }
  }
  return msg;
}

export function findNearestPlayerInteractable(
  state: SimulationState,
  player: HumanPlayerState,
): PlayerInteractableInfo | null {
  if (player.activity === 'arriving_car') {
    return {
      id: 'skip_arrival',
      kind: 'arrival',
      label: 'Campus Arrival Sedan',
      actionLabel: 'Step Out Here',
      dist: 0,
      x: player.x,
      z: player.z,
    };
  }
  if (player.activity === 'driving_car' && player.activityTargetId) {
    return {
      id: player.activityTargetId,
      kind: 'exit_car',
      label: 'Campus Car',
      actionLabel: 'Park & Exit Car',
      dist: 0,
      x: player.x,
      z: player.z,
    };
  }
  if (player.activity === 'riding_bus' && player.activityTargetId) {
    const bus = state.buses.find((b) => b.id === player.activityTargetId);
    return {
      id: player.activityTargetId,
      kind: 'exit_bus',
      label: bus?.lineName || 'Fram Bus',
      actionLabel: 'Step Off Bus',
      dist: 0,
      x: player.x,
      z: player.z,
    };
  }
  if (player.activity === 'riding_bike' && player.activityTargetId) {
    return {
      id: player.activityTargetId,
      kind: 'exit_bike',
      label: 'Campus Bike',
      actionLabel: 'Hop Off Bike',
      dist: 0,
      x: player.x,
      z: player.z,
    };
  }
  if (player.activity === 'sitting') {
    return {
      id: 'stand_up',
      kind: 'stand',
      label: 'Seat',
      actionLabel: 'Stand Up',
      dist: 0,
      x: player.x,
      z: player.z,
    };
  }
  if (player.activity === 'playing_ping_pong') {
    return {
      id: 'stop_pong',
      kind: 'stop_pong',
      label: 'Ping-Pong Table',
      actionLabel: 'Stop Playing',
      dist: 0,
      x: player.x,
      z: player.z,
    };
  }
  if (player.activity === 'inside_building' && player.activityTargetId) {
    const bldg = state.hitboxes.find((h) => h.id === player.activityTargetId);
    return {
      id: player.activityTargetId,
      kind: 'exit_building',
      label: bldg?.label || 'Building',
      actionLabel: `Exit ${bldg?.labelNo || 'Building'}`,
      dist: 0,
      x: player.x,
      z: player.z,
    };
  }

  const options: PlayerInteractableInfo[] = [];

  for (const bus of state.buses) {
    const d = Math.hypot(bus.x - player.x, bus.z - player.z);
    if (d < 8.5 && bus.passengerIds.length < bus.capacity) {
      options.push({
        id: bus.id,
        kind: 'board_bus',
        label: bus.lineName,
        actionLabel: `Board Bus (${bus.passengerIds.length}/30)`,
        dist: d,
        x: bus.x,
        z: bus.z,
      });
    }
  }

  for (const car of state.cars) {
    if (car.drivenByPlayerId && car.drivenByPlayerId !== player.playerId) continue;
    const d = Math.hypot(car.x - player.x, car.z - player.z);
    if (d < 4.6) {
      options.push({
        id: car.id,
        kind: 'drive_car',
        label: 'Campus Car',
        actionLabel: 'Drive Car',
        dist: d,
        x: car.x,
        z: car.z,
      });
    }
  }

  for (const bike of state.bikes) {
    if (bike.riddenByPlayerId && bike.riddenByPlayerId !== player.playerId) continue;
    const d = Math.hypot(bike.x - player.x, bike.z - player.z);
    if (d < 3.4) {
      options.push({
        id: bike.id,
        kind: 'ride_bike',
        label: 'Campus Bicycle',
        actionLabel: 'Ride Bike',
        dist: d,
        x: bike.x,
        z: bike.z,
      });
    }
  }

  for (const hb of state.hitboxes) {
    if (!hb.interactable) continue;
    if (hb.kind === 'tree' || hb.kind === 'terrace') continue;

    // For buildings/houses/boathouses, check nearest door entrance
    if (hb.entrances && hb.entrances.length > 0) {
      let bestDoorDist = Infinity;
      let bestDoorX = hb.interactionSpotX;
      let bestDoorZ = hb.interactionSpotZ;
      for (const door of hb.entrances) {
        const dd = Math.hypot(door.x - player.x, door.z - player.z);
        if (dd < bestDoorDist) {
          bestDoorDist = dd;
          bestDoorX = door.x;
          bestDoorZ = door.z;
        }
      }
      if (bestDoorDist < 4.6) {
        options.push({
          id: hb.id,
          kind: 'enter_building',
          label: hb.label,
          actionLabel: `Enter ${hb.labelNo}`,
          dist: bestDoorDist,
          x: bestDoorX,
          z: bestDoorZ,
        });
      }
      continue;
    }

    const d = Math.hypot(hb.x - player.x, hb.z - player.z);
    if (hb.kind === 'car' && d < 3.6) {
      options.push({
        id: hb.id,
        kind: 'drive_parked_car',
        label: hb.label,
        actionLabel: 'Drive Parked Car',
        dist: d,
        x: hb.x,
        z: hb.z,
      });
    } else if (hb.kind === 'vending' && d < 3.4) {
      options.push({
        id: hb.id,
        kind: 'use_vending',
        label: hb.label,
        actionLabel: 'Buy Kvikk Lunsj & Soda',
        dist: d,
        x: hb.x,
        z: hb.z,
      });
    } else if (hb.kind === 'plaza' && d < 4.4) {
      options.push({
        id: hb.id,
        kind: 'drink_coffee',
        label: hb.label,
        actionLabel: 'Grab Coffee & Bun',
        dist: d,
        x: hb.x,
        z: hb.z,
      });
    } else if (hb.kind === 'wardrobe_tent' && d < 4.5) {
      options.push({
        id: hb.id,
        kind: 'open_wardrobe',
        label: hb.label,
        actionLabel: 'Change Outfit (56)',
        dist: d,
        x: hb.x,
        z: hb.z,
      });
    } else if (hb.kind === 'bench' && d < 3.0) {
      options.push({
        id: hb.id,
        kind: 'sit',
        label: hb.label,
        actionLabel: 'Sit & Relax',
        dist: d,
        x: hb.x,
        z: hb.z,
      });
    } else if (hb.kind === 'build_prop' && d < 3.8) {
      if (hb.id.includes('vending_kiosk')) {
        options.push({ id: hb.id, kind: 'use_vending', label: hb.label, actionLabel: 'Use Vending Kiosk', dist: d, x: hb.x, z: hb.z });
      } else if (hb.id.includes('coffee_stand') || hb.id.includes('food_truck')) {
        options.push({ id: hb.id, kind: 'drink_coffee', label: hb.label, actionLabel: 'Order Coffee / Waffle', dist: d, x: hb.x, z: hb.z });
      } else if (hb.id.includes('ping_pong')) {
        options.push({ id: hb.id, kind: 'play_ping_pong', label: hb.label, actionLabel: 'Play Ping-Pong', dist: d, x: hb.x, z: hb.z });
      } else if (
        hb.id.includes('bench') ||
        hb.id.includes('picnic_table') ||
        hb.id.includes('cafe_umbrella') ||
        hb.id.includes('gazebo')
      ) {
        options.push({ id: hb.id, kind: 'sit', label: hb.label, actionLabel: 'Have a Seat', dist: d, x: hb.x, z: hb.z });
      }
    }
  }

  for (const npc of state.npcs) {
    if (!isOutdoorWalker(npc)) continue;
    const d = Math.hypot(npc.x - player.x, npc.z - player.z);
    if (d < 2.9) {
      options.push({
        id: npc.id,
        kind: 'greet_npc',
        label: npc.name,
        actionLabel: `Say Hei to ${npc.name.split(' ')[0]}`,
        dist: d + 0.6,
        x: npc.x,
        z: npc.z,
      });
    }
  }

  if (options.length === 0) return null;
  options.sort((a, b) => a.dist - b.dist);
  return options[0];
}

export function executePlayerInteraction(
  state: SimulationState,
  player: HumanPlayerState,
): { performed: boolean; message: string | null; action?: string } {
  const target = findNearestPlayerInteractable(state, player);
  if (!target) return { performed: false, message: null };
  if (!player.needs) player.needs = { ...DEFAULT_PLAYER_NEEDS };

  if (target.kind === 'arrival') {
    player.activity = 'walking';
    player.arrivalProgress = 1;
    player.x = Math.min(120, Math.max(-92, player.arrivalCarX - Math.sin(player.arrivalCarAngle) * 2.3));
    player.z = Math.min(120, Math.max(-120, player.arrivalCarZ + Math.cos(player.arrivalCarAngle) * 2.3));
    player.thoughtNo = 'Klar for å utforske campus!';
    player.thoughtEn = 'Ready to explore campus!';
    return { performed: true, message: 'Stepped out onto campus!' };
  }

  if (target.kind === 'exit_car' || target.kind === 'exit_bus' || target.kind === 'exit_bike' || target.kind === 'exit_building') {
    exitPlayerCurrentActivity(state, player);
    return { performed: true, message: `Exited ${target.label}` };
  }

  if (target.kind === 'stand' || target.kind === 'stop_pong') {
    player.activity = 'walking';
    player.activityTargetId = null;
    player.activityTimer = 0;
    return { performed: true, message: 'Back on your feet' };
  }

  if (target.kind === 'board_bus') {
    const bus = state.buses.find((b) => b.id === target.id);
    if (!bus) return { performed: false, message: null };
    player.activity = 'riding_bus';
    player.activityTargetId = bus.id;
    player.x = bus.x;
    player.z = bus.z;
    player.thoughtNo = `Tar ${bus.lineName.split('·')[0].trim()}!`;
    player.thoughtEn = `Riding ${bus.lineName.split('·')[0].trim()}!`;
    return { performed: true, message: `Boarded ${bus.lineName}` };
  }

  if (target.kind === 'drive_car') {
    const car = state.cars.find((c) => c.id === target.id);
    if (!car) return { performed: false, message: null };
    if (car.driverId) {
      const npc = state.npcs.find((n) => n.id === car.driverId);
      if (npc) {
        npc.state = 'walking';
        npc.drivingCarId = null;
        npc.x = car.x - Math.sin(car.angle) * 2.2;
        npc.z = car.z + Math.cos(car.angle) * 2.2;
      }
      car.driverId = null;
    }
    car.drivenByPlayerId = player.playerId;
    player.activity = 'driving_car';
    player.activityTargetId = car.id;
    player.carSpeed = 0;
    player.x = car.x;
    player.z = car.z;
    player.thoughtNo = 'Kjører rundt NTNU Ålesund!';
    player.thoughtEn = 'Cruising around NTNU Ålesund!';
    return { performed: true, message: 'Driving car — use movement keys to steer!' };
  }

  if (target.kind === 'drive_parked_car') {
    const hbIdx = state.hitboxes.findIndex((h) => h.id === target.id);
    if (hbIdx === -1) return { performed: false, message: null };
    const hb = state.hitboxes[hbIdx];
    const colorMatch = hb.description.match(/#[0-9a-fA-F]{6}/);
    const liveCarId = `car_${hb.id}`;
    const newCar: AmbientCar = {
      id: liveCarId,
      color: colorMatch ? colorMatch[0] : '#334155',
      x: hb.x,
      z: hb.z,
      angle: hb.angle,
      speed: 10.5,
      length: 4.3,
      width: 1.85,
      routeIndex: 0,
      loopType: 'campus',
      driverId: null,
      drivenByPlayerId: player.playerId,
    };
    state.cars.push(newCar);
    state.hitboxes.splice(hbIdx, 1);
    if (!state.deletedEntityIds.includes(hb.id)) {
      state.deletedEntityIds.push(hb.id);
    }
    player.activity = 'driving_car';
    player.activityTargetId = liveCarId;
    player.carSpeed = 0;
    player.x = newCar.x;
    player.z = newCar.z;
    player.thoughtNo = 'Kjører ut fra parkeringsplassen!';
    player.thoughtEn = 'Pulling out of the campus parking lot!';
    return { performed: true, message: 'Started parked car!' };
  }

  if (target.kind === 'ride_bike') {
    const bike = state.bikes.find((b) => b.id === target.id);
    if (!bike) return { performed: false, message: null };
    if (bike.riderId) {
      const npc = state.npcs.find((n) => n.id === bike.riderId);
      if (npc) {
        npc.state = 'walking';
        npc.ridingBikeId = null;
        npc.x = bike.x + 1.4;
        npc.z = bike.z;
      }
      bike.riderId = null;
    }
    bike.riddenByPlayerId = player.playerId;
    player.activity = 'riding_bike';
    player.activityTargetId = bike.id;
    player.carSpeed = 0;
    player.x = bike.x;
    player.z = bike.z;
    return { performed: true, message: 'Hopped on campus bicycle!' };
  }

  if (target.kind === 'enter_building') {
    const hb = state.hitboxes.find((h) => h.id === target.id);
    if (!hb) return { performed: false, message: null };
    player.activity = 'inside_building';
    player.activityTargetId = hb.id;
    player.x = hb.x;
    player.z = hb.z;
    player.thoughtNo = `Inne i ${hb.labelNo}!`;
    player.thoughtEn = `Inside ${hb.label}!`;
    return { performed: true, message: `Entered ${hb.labelNo}` };
  }

  if (target.kind === 'open_wardrobe') {
    player.needs.fun = Math.min(100, player.needs.fun + 12);
    player.thoughtNo = 'På tide å teste nytt antrekk!';
    player.thoughtEn = 'Time to try on a fresh campus fit!';
    return {
      performed: true,
      message: 'Opened Campus Wardrobe Tent!',
      action: 'open_wardrobe',
    };
  }

  if (target.kind === 'use_vending') {
    player.activity = 'using_vending';
    player.activityTargetId = target.id;
    player.activityTimer = 3.2;
    player.needs.hunger = Math.min(100, player.needs.hunger + 24);
    player.needs.caffeine = Math.min(100, player.needs.caffeine + 12);
    player.needs.fun = Math.min(100, player.needs.fun + 8);
    player.thoughtNo = 'Kjøpte Kvikk Lunsj & Solo!';
    player.thoughtEn = 'Grabbed a Kvikk Lunsj & Solo!';
    return { performed: true, message: 'Bought Kvikk Lunsj & Solo from vending machine!' };
  }

  if (target.kind === 'drink_coffee') {
    player.activity = 'drinking_coffee';
    player.activityTargetId = target.id;
    player.activityTimer = 3.5;
    player.needs.caffeine = Math.min(100, player.needs.caffeine + 30);
    player.needs.hunger = Math.min(100, player.needs.hunger + 15);
    player.needs.energy = Math.min(100, player.needs.energy + 12);
    player.thoughtNo = 'Varm kaffe & fersk kanelbolle!';
    player.thoughtEn = 'Hot coffee & fresh cinnamon bun!';
    return { performed: true, message: 'Enjoying fresh coffee & kanelbolle!' };
  }

  if (target.kind === 'sit') {
    player.activity = 'sitting';
    player.activityTargetId = target.id;
    player.x = target.x;
    player.z = target.z;
    player.thoughtNo = 'Deilig å hvile beina litt.';
    player.thoughtEn = 'Nice to take a seat for a moment.';
    return { performed: true, message: 'Relaxing on seat' };
  }

  if (target.kind === 'play_ping_pong') {
    player.activity = 'playing_ping_pong';
    player.activityTargetId = target.id;
    player.x = target.x + 1.6;
    player.z = target.z;
    player.facing = -Math.PI / 2;
    player.needs.fun = Math.min(100, player.needs.fun + 16);
    return { performed: true, message: 'Playing campus ping-pong!' };
  }

  if (target.kind === 'greet_npc') {
    const npc = state.npcs.find((n) => n.id === target.id);
    if (npc) {
      npc.facing = Math.atan2(player.x - npc.x, player.z - npc.z);
      npc.speechNo = `Hei ${player.name.split(' ')[0]}! Velkommen til NTNU!`;
      npc.speechEn = `Hi ${player.name.split(' ')[0]}! Welcome to NTNU!`;
      npc.speechTimer = 6.5;
      player.needs.social = Math.min(100, player.needs.social + 14);
      player.needs.fun = Math.min(100, player.needs.fun + 8);
      sendPlayerChat(state, player.playerId, `Hei ${npc.name.split(' ')[0]}!`);
      return { performed: true, message: `Greeted ${npc.name}` };
    }
  }

  return { performed: false, message: null };
}

export function stepHumanPlayers(
  state: SimulationState,
  simDt: number,
  localPlayerId: string | null,
  input: PlayerControlInput,
): void {
  const nowMs = Date.now();
  const rng = mulberry32(state.tickCount + 733);

  for (let i = 0; i < state.players.length; i++) {
    const player = state.players[i];
    if (!player.needs) player.needs = { ...DEFAULT_PLAYER_NEEDS };

    // Expire overhead chat bubble after 8.5s
    if (player.chatMessage && nowMs - player.chatSentAtMs > 8500) {
      player.chatMessage = null;
    }

    // 1. Arrival Drop-Off Sequence (sedan drives Borgundvegen -> Ankeret Plaza drop-off, then exits!)
    if (player.activity === 'arriving_car') {
      player.arrivalProgress = Math.min(1, player.arrivalProgress + simDt * 0.14);
      const carPose = sampleArrivalRoute(player.arrivalProgress);
      player.arrivalCarX = carPose.x;
      player.arrivalCarZ = carPose.z;
      player.arrivalCarAngle = carPose.angle;
      player.x = carPose.x;
      player.z = carPose.z;
      player.facing = Math.atan2(Math.cos(carPose.angle), Math.sin(carPose.angle));

      // Drop-off stop around index 7/11 (~progress 0.62) outside Ankeret Plaza
      if (player.arrivalProgress >= 0.62) {
        player.activity = 'walking';
        player.x = Math.min(120, Math.max(-90, carPose.x - Math.sin(carPose.angle) * 2.4));
        player.z = Math.min(120, Math.max(-120, carPose.z + Math.cos(carPose.angle) * 2.4));
        player.facing = Math.PI * 0.5;
        player.thoughtNo = 'Fremme på Ankeret-torget!';
        player.thoughtEn = 'Arrived at Ankeret Plaza!';
      }
      continue;
    }

    // Continue animating drop-off car driving off north cleanly after drop-off
    if (player.arrivalProgress > 0 && player.arrivalProgress < 1) {
      player.arrivalProgress = Math.min(1, player.arrivalProgress + simDt * 0.18);
      const carPose = sampleArrivalRoute(player.arrivalProgress);
      player.arrivalCarX = carPose.x;
      player.arrivalCarZ = carPose.z;
      player.arrivalCarAngle = carPose.angle;
    }

    // 2. Autonomous NPC Takeover (when user exits Play Mode back to Creator Mode)
    if (!player.isHumanControlled || player.playerId !== localPlayerId) {
      if (!player.isHumanControlled) {
        if (player.waypoints.length === 0) {
          player.stateTimer -= simDt;
          if (player.stateTimer <= 0) {
            const targetHb = pickInteractableByKind(
              state.hitboxes,
              ['plaza', 'vending', 'bench', 'building', 'boathouse', 'terrace'],
              rng,
            );
            const dest = targetHb
              ? { x: targetHb.interactionSpotX, z: targetHb.interactionSpotZ }
              : getSafeWalkPoint(rng, state.hitboxes);
            player.targetX = dest.x;
            player.targetZ = dest.z;
            player.waypoints = findCampusPath(player.x, player.z, dest.x, dest.z, state.hitboxes);
            player.activity = 'npc_takeover';
            player.stateTimer = 4 + rng() * 5;
          }
        } else {
          const wp = player.waypoints[0];
          const dx = wp.x - player.x;
          const dz = wp.z - player.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 2.0) {
            player.waypoints.shift();
            player.vx = 0;
            player.vz = 0;
          } else {
            const mx = dx / dist;
            const mz = dz / dist;
            const spd = 1.85;
            player.vx = mx * spd;
            player.vz = mz * spd;
            player.x += player.vx * simDt;
            player.z += player.vz * simDt;
            player.walkDist += spd * simDt;
            player.facing = Math.atan2(mx, mz);
            const res = resolveWalkerAtPoint(
              player.x,
              player.z,
              0.38,
              player.playerId,
              state.hitboxes,
              state.npcs,
              state.buses,
              state.cars,
              state.bikes,
              state.players,
            );
            player.x = res.x;
            player.z = res.z;
          }
        }
      }
      continue;
    }

    // 3. Active Human-Controlled Needs, Jump Physics & Movement!
    player.needs.hunger = Math.max(4, player.needs.hunger - simDt * 0.22);
    player.needs.energy = Math.max(6, player.needs.energy - simDt * (input.sprint ? 0.34 : 0.16));
    player.needs.caffeine = Math.max(4, player.needs.caffeine - simDt * 0.26);
    player.needs.social = Math.max(6, player.needs.social - simDt * 0.18);
    player.needs.fun = Math.max(6, player.needs.fun - simDt * 0.15);

    if (player.activity === 'drinking_coffee') {
      player.needs.caffeine = Math.min(100, player.needs.caffeine + simDt * 14);
      player.needs.hunger = Math.min(100, player.needs.hunger + simDt * 6);
    } else if (player.activity === 'using_vending') {
      player.needs.hunger = Math.min(100, player.needs.hunger + simDt * 15);
      player.needs.caffeine = Math.min(100, player.needs.caffeine + simDt * 8);
    } else if (player.activity === 'sitting' || player.activity === 'inside_building') {
      player.needs.energy = Math.min(100, player.needs.energy + simDt * 12);
    } else if (player.activity === 'playing_ping_pong') {
      player.needs.fun = Math.min(100, player.needs.fun + simDt * 14);
      player.needs.social = Math.min(100, player.needs.social + simDt * 6);
    }

    const canJump =
      player.activity === 'walking' ||
      player.activity === 'npc_takeover' ||
      player.activity === 'using_vending' ||
      player.activity === 'drinking_coffee';
    if (input.jump && canJump && (player.jumpY ?? 0) <= 0.01) {
      player.jumpVy = 6.2;
      player.activity = 'walking';
      player.activityTimer = 0;
    }
    if ((player.jumpY ?? 0) > 0 || (player.jumpVy ?? 0) !== 0) {
      player.jumpVy = (player.jumpVy ?? 0) - 17.5 * simDt;
      player.jumpY = (player.jumpY ?? 0) + player.jumpVy * simDt;
      if (player.jumpY <= 0) {
        player.jumpY = 0;
        player.jumpVy = 0;
      }
    }

    const inputMag = Math.hypot(input.moveX, input.moveZ);
    const hasInput = inputMag > 0.08;
    const inX = hasInput ? input.moveX / inputMag : 0;
    const inZ = hasInput ? input.moveZ / inputMag : 0;

    if (player.activity === 'driving_car' && player.activityTargetId) {
      const car = state.cars.find((c) => c.id === player.activityTargetId);
      if (!car) {
        player.activity = 'walking';
        player.activityTargetId = null;
        continue;
      }
      const maxSpd = input.sprint ? 16.0 : 11.8;
      if (hasInput) {
        const targetAng = Math.atan2(inZ, inX);
        let diff = targetAng - car.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        car.angle += diff * Math.min(1, simDt * 4.8);
        player.carSpeed = Math.min(maxSpd, player.carSpeed + simDt * 14.0);
      } else {
        player.carSpeed = Math.max(0, player.carSpeed - simDt * 18.0);
      }
      const nextX = car.x + Math.cos(car.angle) * player.carSpeed * simDt;
      const nextZ = car.z + Math.sin(car.angle) * player.carSpeed * simDt;
      const col = resolveCarCollisions(
        nextX,
        nextZ,
        car.length * 0.5,
        car.width * 0.5,
        car.angle,
        car.id,
        state.hitboxes,
        state.buses,
        state.cars,
      );
      car.x = col.x;
      car.z = col.z;
      if (col.collided) player.carSpeed *= 0.35;
      player.x = car.x;
      player.z = car.z;
      player.facing = Math.atan2(Math.cos(car.angle), Math.sin(car.angle));
      continue;
    }

    if (player.activity === 'riding_bike' && player.activityTargetId) {
      const bike = state.bikes.find((b) => b.id === player.activityTargetId);
      if (!bike) {
        player.activity = 'walking';
        player.activityTargetId = null;
        continue;
      }
      const maxSpd = input.sprint ? 8.8 : 6.4;
      if (hasInput) {
        const targetAng = Math.atan2(inZ, inX);
        let diff = targetAng - bike.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        bike.angle += diff * Math.min(1, simDt * 7.0);
        player.carSpeed = Math.min(maxSpd, player.carSpeed + simDt * 12.0);
      } else {
        player.carSpeed = Math.max(0, player.carSpeed - simDt * 14.0);
      }
      const nextX = bike.x + Math.cos(bike.angle) * player.carSpeed * simDt;
      const nextZ = bike.z + Math.sin(bike.angle) * player.carSpeed * simDt;
      const col = resolveWalkerAtPoint(
        nextX,
        nextZ,
        0.55,
        player.playerId,
        state.hitboxes,
        state.npcs,
        state.buses,
        state.cars,
        state.bikes.filter((b) => b.id !== bike.id),
        state.players,
      );
      bike.x = col.x;
      bike.z = col.z;
      player.x = bike.x;
      player.z = bike.z;
      player.walkDist += player.carSpeed * simDt;
      player.facing = Math.atan2(Math.cos(bike.angle), Math.sin(bike.angle));
      continue;
    }

    if (player.activity === 'riding_bus' || player.activity === 'inside_building') {
      continue;
    }

    if (player.activity === 'using_vending' || player.activity === 'drinking_coffee') {
      player.activityTimer -= simDt;
      if (player.activityTimer <= 0 || hasInput) {
        player.activity = 'walking';
        player.activityTimer = 0;
      }
      if (!hasInput) continue;
    }

    if (player.activity === 'sitting' || player.activity === 'playing_ping_pong') {
      if (hasInput) {
        player.activity = 'walking';
        player.activityTargetId = null;
      } else {
        continue;
      }
    }

    // Standard Walking Movement
    if (hasInput) {
      const speed = input.sprint ? 5.6 : 3.3;
      player.vx = inX * speed;
      player.vz = inZ * speed;
      player.x += player.vx * simDt;
      player.z += player.vz * simDt;
      player.walkDist += speed * simDt;
      player.facing = Math.atan2(inX, inZ);
      const res = resolveWalkerAtPoint(
        player.x,
        player.z,
        0.38,
        player.playerId,
        state.hitboxes,
        state.npcs,
        state.buses,
        state.cars,
        state.bikes,
        state.players,
      );
      player.x = res.x;
      player.z = res.z;
    } else {
      player.vx = 0;
      player.vz = 0;
    }
  }
}

const NPC_STATES_ORDER: NpcActivityState[] = [
  'walking',
  'studying',
  'coffee',
  'socializing',
  'admiring_fjord',
  'resting_bench',
  'waiting_bus',
  'riding_bus',
  'using_vending',
  'inside_building',
  'driving_car',
  'riding_bike',
  'exploring_entity',
];

const MOODS_ORDER: MoodType[] = [
  'Lykkelig',
  'Inspirert',
  'Stressa',
  'Kaffetørst',
  'Forelsket',
  'Yr',
  'Grumpy',
  'Koselig',
];

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

function applyDeletedEntitiesToState(state: SimulationState, ids: string[]): void {
  if (ids.length === 0) return;
  const delSet = new Set(ids);
  state.deletedEntityIds = Array.from(new Set([...state.deletedEntityIds, ...ids]));
  state.npcs = state.npcs.filter((n) => !delSet.has(n.id));
  state.buses = state.buses.filter((b) => !delSet.has(b.id));
  state.cars = state.cars.filter((c) => !delSet.has(c.id));
  state.bikes = state.bikes.filter((bk) => !delSet.has(bk.id));
  state.hitboxes = state.hitboxes.filter((h) => !delSet.has(h.id));
}

/**
 * Full real-time MMORPG state frame (36 Citizens + 3x 30-seat Buses + 8 Cars + 2 Bikes + moved/deleted props + clock/events)
 * compacted cleanly well within Firestore bounds (<= 24KB).
 */
export function serializeWorldSummary(state: SimulationState): string {
  const buses = state.buses.map((b) => [
    r1(b.x),
    r1(b.z),
    r2(b.angle),
    b.routeIndex,
    r1(b.stopWaitTimer),
    b.doorsOpen ? 1 : 0,
    b.passengerIds.map((pid) => Number(pid.replace('npc_', '')) || 0),
  ]);

  const cars = state.cars.map((c) => [
    r1(c.x),
    r1(c.z),
    r2(c.angle),
    c.routeIndex,
    c.driverId ? Number(c.driverId.replace('npc_', '')) : -1,
  ]);

  const bikes = state.bikes.map((bk) => [
    r1(bk.x),
    r1(bk.z),
    r2(bk.angle),
    bk.routeIndex,
    bk.riderId ? Number(bk.riderId.replace('npc_', '')) : -1,
  ]);

  const npcs = state.npcs.map((n) => {
    const sIdx = Math.max(0, NPC_STATES_ORDER.indexOf(n.state));
    const mIdx = Math.max(0, MOODS_ORDER.indexOf(n.mood));
    const busIdx = n.ridingBusId ? state.buses.findIndex((b) => b.id === n.ridingBusId) : -1;
    const row: unknown[] = [
      r1(n.x),
      r1(n.z),
      r1(n.vx),
      r1(n.vz),
      r2(n.facing),
      sIdx,
      r1(n.stateTimer),
      r1(n.targetX),
      r1(n.targetZ),
      mIdx,
      busIdx,
      n.busSeatIndex,
      n.thoughtNo.slice(0, 34),
      n.thoughtEn.slice(0, 34),
    ];
    if (n.speechNo && n.speechEn && n.speechTimer > 0) {
      row.push(n.speechNo.slice(0, 34), n.speechEn.slice(0, 34), r1(n.speechTimer));
    }
    return row;
  });

  const movedEntries = Object.entries(state.movedEntities);
  const frame: Record<string, unknown> = {
    v: 2,
    t: state.tickCount,
    et: r1(state.eventTimer),
    b: buses,
    c: cars,
    k: bikes,
    n: npcs,
  };
  if (movedEntries.length > 0) {
    const m: Record<string, [number, number]> = {};
    for (const [id, pos] of movedEntries.slice(0, 120)) {
      m[id] = [r1(pos.x), r1(pos.z)];
    }
    frame.m = m;
  }
  if (state.deletedEntityIds.length > 0) {
    frame.d = state.deletedEntityIds.slice(0, 160);
  }
  return JSON.stringify(frame).slice(0, 24000);
}

export function applyRemoteWorldSummary(
  state: SimulationState,
  payload: {
    simMinuteOfDay?: number;
    dayCount?: number;
    weather?: WeatherType;
    activeEvent?: CampusEventType;
    npcSummary?: string;
  },
  smoothBlend = true,
): void {
  if (typeof payload.simMinuteOfDay === 'number') {
    state.simMinuteOfDay = payload.simMinuteOfDay;
  }
  if (typeof payload.dayCount === 'number') {
    state.dayCount = payload.dayCount;
  }
  if (payload.weather) {
    state.weather = payload.weather;
  }
  if (payload.activeEvent) {
    state.activeEvent = payload.activeEvent;
  }
  if (!payload.npcSummary) return;

  try {
    const parsed = JSON.parse(payload.npcSummary) as
      | {
          v?: number;
          t?: number;
          et?: number;
          b?: [number, number, number, number, number, number, number[]][];
          c?: [number, number, number, number, number?][];
          k?: [number, number, number, number, number?][];
          n?: unknown[][];
          m?: Record<string, [number, number]>;
          d?: string[];
        }
      | Array<{ i: string; x: number; z: number; m: MoodType }>;

    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        const npc = state.npcs.find((n) => n.id === item.i);
        if (npc && isOutdoorWalker(npc)) {
          npc.x = item.x;
          npc.z = item.z;
          if (item.m) npc.mood = item.m;
        }
      }
      return;
    }

    if (typeof parsed.t === 'number') state.tickCount = parsed.t;
    if (typeof parsed.et === 'number') state.eventTimer = parsed.et;
    if (Array.isArray(parsed.d)) {
      applyDeletedEntitiesToState(
        state,
        parsed.d.filter((x): x is string => typeof x === 'string'),
      );
    }
    if (parsed.m && typeof parsed.m === 'object') {
      const nextMoved: Record<string, { x: number; z: number }> = {};
      for (const [id, coords] of Object.entries(parsed.m)) {
        if (Array.isArray(coords) && coords.length >= 2) {
          nextMoved[id] = { x: Number(coords[0]), z: Number(coords[1]) };
        }
      }
      state.movedEntities = nextMoved;
      applyMovedOffsetsToHitboxes(state);
    }

    if (Array.isArray(parsed.b)) {
      for (let i = 0; i < Math.min(parsed.b.length, state.buses.length); i++) {
        const row = parsed.b[i];
        const bus = state.buses[i];
        const [bx, bz, ba, routeIdx, waitT, doors, pIdNums] = row;
        const dist = Math.hypot(bx - bus.x, bz - bus.z);
        if (!smoothBlend || dist > 6) {
          bus.x = bx;
          bus.z = bz;
          bus.angle = ba;
        } else {
          bus.x += (bx - bus.x) * 0.55;
          bus.z += (bz - bus.z) * 0.55;
          bus.angle = ba;
        }
        bus.routeIndex = routeIdx % BUS_LANE_POINTS.length;
        bus.stopWaitTimer = waitT;
        bus.doorsOpen = doors === 1;
        if (Array.isArray(pIdNums)) {
          bus.passengerIds = pIdNums.map((num) => `npc_${num}`);
        }
      }
    }

    if (Array.isArray(parsed.c)) {
      for (let i = 0; i < Math.min(parsed.c.length, state.cars.length); i++) {
        const [cx, cz, ca, routeIdx, driverNum] = parsed.c[i];
        const car = state.cars[i];
        if (car.drivenByPlayerId) continue;
        const dist = Math.hypot(cx - car.x, cz - car.z);
        if (!smoothBlend || dist > 6) {
          car.x = cx;
          car.z = cz;
        } else {
          car.x += (cx - car.x) * 0.55;
          car.z += (cz - car.z) * 0.55;
        }
        car.angle = ca;
        car.routeIndex = routeIdx;
        car.driverId = typeof driverNum === 'number' && driverNum >= 0 ? `npc_${driverNum}` : null;
      }
    }

    if (Array.isArray(parsed.k)) {
      for (let i = 0; i < Math.min(parsed.k.length, state.bikes.length); i++) {
        const [bx, bz, ba, routeIdx, riderNum] = parsed.k[i];
        const bike = state.bikes[i];
        if (bike.riddenByPlayerId) continue;
        const dist = Math.hypot(bx - bike.x, bz - bike.z);
        if (!smoothBlend || dist > 6) {
          bike.x = bx;
          bike.z = bz;
        } else {
          bike.x += (bx - bike.x) * 0.55;
          bike.z += (bz - bike.z) * 0.55;
        }
        bike.angle = ba;
        bike.routeIndex = routeIdx;
        bike.riderId = typeof riderNum === 'number' && riderNum >= 0 ? `npc_${riderNum}` : null;
      }
    }

    if (Array.isArray(parsed.n)) {
      for (let i = 0; i < Math.min(parsed.n.length, state.npcs.length); i++) {
        const row = parsed.n[i];
        const npc = state.npcs[i];
        const nx = Number(row[0] ?? npc.x);
        const nz = Number(row[1] ?? npc.z);
        const nvx = Number(row[2] ?? 0);
        const nvz = Number(row[3] ?? 0);
        const nf = Number(row[4] ?? npc.facing);
        const sIdx = Number(row[5] ?? 0);
        const st = Number(row[6] ?? 0);
        const tx = Number(row[7] ?? nx);
        const tz = Number(row[8] ?? nz);
        const mIdx = Number(row[9] ?? 0);
        const busIdx = Number(row[10] ?? -1);
        const seatIdx = Number(row[11] ?? -1);
        const thNo = typeof row[12] === 'string' ? row[12] : npc.thoughtNo;
        const thEn = typeof row[13] === 'string' ? row[13] : npc.thoughtEn;

        const nextState = NPC_STATES_ORDER[sIdx] || 'walking';
        const dist = Math.hypot(nx - npc.x, nz - npc.z);
        if (!smoothBlend || dist > 4.5 || npc.state !== nextState) {
          npc.x = nx;
          npc.z = nz;
        } else {
          npc.x += (nx - npc.x) * 0.5;
          npc.z += (nz - npc.z) * 0.5;
        }
        npc.vx = nvx;
        npc.vz = nvz;
        npc.facing = nf;
        npc.state = nextState;
        npc.stateTimer = st;
        npc.targetX = tx;
        npc.targetZ = tz;
        npc.mood = MOODS_ORDER[mIdx] || npc.mood;
        npc.ridingBusId = busIdx >= 0 && state.buses[busIdx] ? state.buses[busIdx].id : null;
        npc.busSeatIndex = seatIdx;
        npc.thoughtNo = thNo;
        npc.thoughtEn = thEn;

        if (typeof row[14] === 'string' && typeof row[15] === 'string') {
          npc.speechNo = row[14];
          npc.speechEn = row[15];
          npc.speechTimer = Number(row[16] ?? 2);
        } else {
          npc.speechNo = null;
          npc.speechEn = null;
          npc.speechTimer = 0;
        }
      }
    }
  } catch {
    // ignore malformed remote summary gracefully
  }
}
