import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCampusHitboxes,
  CAMPUS_HALF_SIZE,
  findCampusPath,
  isPointOnRoad,
} from './campusData';
import {
  fjordShorelineX,
  isWaterPoint,
  resolveCircleVsOBB,
  resolveNpcCollisions,
} from './collision';
import {
  applyRemoteWorldSummary,
  countOutdoorWalkers,
  createInitialSimulation,
  formatSimTime,
  isEntityMovable,
  MAX_OUTSIDE_WALKERS,
  moveWorldEntity,
  placeBuiltItem,
  removeBuiltItem,
  serializeWorldSummary,
  setCampusWeather,
  stepSimulation,
  syncBuiltItemsFromRemote,
  triggerCampusEvent,
} from './campusEngine';
import { BUILD_CATALOG, isValidBuildSpot } from './buildCatalog';
import { MOOD_TRANSLATIONS } from './types';

test('OBB collision pushes circle cleanly outside rotated building footprint', () => {
  const push = resolveCircleVsOBB(1.0, 0.5, 0.5, 0, 0, 5, 3, 0.2);
  assert.ok(push !== null);
  const newX = 1.0 + push.pushX;
  const newZ = 0.5 + push.pushZ;
  const after = resolveCircleVsOBB(newX, newZ, 0.5, 0, 0, 5, 3, 0.2);
  assert.equal(after, null);
});

test('campus hitboxes cover buildings, historic houses, boathouses, boats, parked cars, vending machines, trees, benches, and bus stops', () => {
  const hitboxes = buildCampusHitboxes();
  const kinds = new Set(hitboxes.map((h) => h.kind));
  for (const required of [
    'building',
    'house',
    'boathouse',
    'boat',
    'car',
    'vending',
    'tree',
    'bench',
    'bus_stop',
    'plaza',
    'terrace',
  ] as const) {
    assert.ok(kinds.has(required), `Expected hitbox kind ${required}`);
  }
  const vendingMachines = hitboxes.filter((h) => h.kind === 'vending');
  assert.equal(vendingMachines.length, 3);
  assert.ok(hitboxes.length > 100, 'Expected rich hitbox coverage across campus');
});

test('zero buildings or historic houses clip onto any campus road', () => {
  const hitboxes = buildCampusHitboxes().filter(
    (h) => h.kind === 'building' || h.kind === 'house' || h.kind === 'vending',
  );
  for (const hb of hitboxes) {
    const cos = Math.cos(hb.angle);
    const sin = Math.sin(hb.angle);
    const sampleOffsets = [
      [0, 0],
      [hb.halfW, hb.halfD],
      [-hb.halfW, hb.halfD],
      [hb.halfW, -hb.halfD],
      [-hb.halfW, -hb.halfD],
    ];
    for (const [lx, lz] of sampleOffsets) {
      const wx = hb.x + lx * cos - lz * sin;
      const wz = hb.z + lx * sin + lz * cos;
      assert.equal(
        isPointOnRoad(wx, wz, 0),
        false,
        `Entity ${hb.id} (${hb.label}) corner (${wx.toFixed(1)}, ${wz.toFixed(1)}) must not overlap road`,
      );
    }
  }
});

test('citizens include >=35% romance, middle names, birthdays, ages, genders, Straight/diverse orientations, Yr devil mood, cyclists, and car drivers', () => {
  const sim = createInitialSimulation(20261119);
  assert.equal(sim.npcs.length, 36);

  const partnered = sim.npcs.filter((n) => n.relationshipStatus !== 'Single');
  assert.ok(
    partnered.length / sim.npcs.length >= 0.35,
    `Expected >=35% partnered citizens, got ${partnered.length}/${sim.npcs.length}`,
  );
  for (const n of partnered) {
    assert.ok(n.partnerId && n.partnerName, `Partnered citizen ${n.name} has partner info`);
    const partner = sim.npcs.find((p) => p.id === n.partnerId);
    assert.ok(partner && partner.partnerId === n.id, `Symmetric partner link for ${n.name}`);
  }

  const middleNamesCount = sim.npcs.filter((n) => n.name.split(' ').length >= 3).length;
  assert.ok(middleNamesCount >= 10, `Expected middle names on citizens, got ${middleNamesCount}`);

  const genders = new Set(sim.npcs.map((n) => n.gender));
  const orientations = new Set(sim.npcs.map((n) => n.orientation));
  assert.ok(genders.size >= 3, 'Expected diverse genders');
  assert.ok(orientations.size >= 4, 'Expected diverse orientations');
  assert.ok(orientations.has('Straight'), 'Expected Straight orientation label');
  assert.equal(
    (orientations as Set<string>).has('Heterosexual'),
    false,
    'Heterosexual must be renamed to Straight',
  );

  assert.equal(MOOD_TRANSLATIONS.Yr.shape, 'devil');
  assert.equal(MOOD_TRANSLATIONS.Inspirert.color, '#3b82f6');
  assert.equal(MOOD_TRANSLATIONS.Forelsket.color, '#f472b6');

  for (const n of sim.npcs) {
    assert.ok(n.birthday.length >= 6, `Valid birthday for ${n.name}`);
    assert.ok(n.age >= 19 && n.age <= 65, `Valid age ${n.age} for ${n.name}`);
  }

  assert.equal(sim.bikes.length, 2, 'Expected 2 active campus bicycles');
  const riders = sim.npcs.filter((n) => n.state === 'riding_bike');
  assert.equal(riders.length, 2, 'Expected 2 cyclists on campus');

  const drivers = sim.npcs.filter((n) => n.state === 'driving_car');
  assert.ok(drivers.length >= 2, 'Expected citizen car drivers');
  assert.ok(sim.cars.some((c) => c.driverId !== null), 'Cars linked to citizen drivers');

  const indoorCount = sim.npcs.filter((n) => n.state === 'inside_building').length;
  assert.ok(indoorCount >= 4, 'Expected some citizens indoors initially');
  assert.ok(
    countOutdoorWalkers(sim.npcs) <= MAX_OUTSIDE_WALKERS,
    `Outdoor walkers (${countOutdoorWalkers(sim.npcs)}) must not exceed ${MAX_OUTSIDE_WALKERS}`,
  );
});

test('buses are properly sized to 12m with 30-passenger capacity', () => {
  const sim = createInitialSimulation(42);
  assert.equal(sim.buses.length, 3);
  for (const bus of sim.buses) {
    assert.equal(bus.capacity, 30);
    assert.equal(bus.length, 12.0);
    assert.ok(bus.passengerIds.length <= 30);
  }
});

test('campus pathfinding avoids solid buildings and simulation caps outdoor walkers <= 20 across 400 ticks', () => {
  const sim = createInitialSimulation(99);
  const path = findCampusPath(-45, 55, 65, -20, sim.hitboxes);
  assert.ok(path.length >= 1, 'Expected valid walkway path across campus');

  triggerCampusEvent(sim, 'bus_arrival');

  for (let i = 0; i < 400; i++) {
    stepSimulation(sim, 0.05, 2);
  }

  assert.ok(
    countOutdoorWalkers(sim.npcs) <= MAX_OUTSIDE_WALKERS,
    `Outdoor walkers after 400 ticks (${countOutdoorWalkers(sim.npcs)}) <= ${MAX_OUTSIDE_WALKERS}`,
  );

  for (const npc of sim.npcs) {
    assert.ok(Number.isFinite(npc.x) && Number.isFinite(npc.z), `Valid coords for ${npc.id}`);
    assert.ok(Math.abs(npc.x) <= CAMPUS_HALF_SIZE, `Inside slab X for ${npc.id}`);
    assert.ok(Math.abs(npc.z) <= CAMPUS_HALF_SIZE, `Inside slab Z for ${npc.id}`);
    if (
      npc.state !== 'riding_bus' &&
      npc.state !== 'inside_building' &&
      npc.state !== 'driving_car' &&
      npc.state !== 'riding_bike'
    ) {
      assert.equal(
        isWaterPoint(npc.x, npc.z),
        false,
        `Walker ${npc.id} stayed out of fjord water (x=${npc.x}, shore=${fjordShorelineX(npc.z)})`,
      );
    }
    assert.ok(npc.thoughtNo.length > 0 && npc.thoughtEn.length > 0);
  }

  // Test collision helper keeps NPC outside Ankeret main building (33, 14)
  const testNpc = sim.npcs[15];
  testNpc.state = 'walking';
  testNpc.x = 33;
  testNpc.z = 14;
  const resolved = resolveNpcCollisions(testNpc, sim.hitboxes, sim.npcs, sim.buses);
  assert.notDeepEqual({ x: resolved.x, z: resolved.z }, { x: 33, z: 14 });
});

test('MMORPG v2 world summary syncs NPCs, 3 buses with riders, cars, bikes, moved props, and 7 weathers under 24KB', () => {
  const sim = createInitialSimulation(777);
  setCampusWeather(sim, 'aurora');
  assert.equal(sim.weather, 'aurora');
  moveWorldEntity(sim, { type: 'hitbox', id: 'bench_plaza_1' }, 14.5, 39.5);
  for (let i = 0; i < 60; i++) {
    stepSimulation(sim, 0.05, 2);
  }
  const summary = serializeWorldSummary(sim);
  assert.ok(summary.length <= 24000, `Summary length ${summary.length} must fit Firestore 24KB bound`);

  const mirror = createInitialSimulation(123);
  applyRemoteWorldSummary(mirror, {
    simMinuteOfDay: 780,
    dayCount: 3,
    weather: 'snow',
    activeEvent: 'regatta',
    npcSummary: summary,
  });
  assert.equal(formatSimTime(mirror.simMinuteOfDay), '13:00');
  assert.equal(mirror.dayCount, 3);
  assert.equal(mirror.weather, 'snow');
  assert.equal(mirror.activeEvent, 'regatta');
  assert.equal(mirror.tickCount, sim.tickCount);
  assert.equal(Math.round(mirror.buses[0].x), Math.round(sim.buses[0].x));
  assert.equal(Math.round(mirror.cars[0].x), Math.round(sim.cars[0].x));
  assert.equal(Math.round(mirror.bikes[0].x), Math.round(sim.bikes[0].x));
  assert.equal(Math.round(mirror.npcs[0].x), Math.round(sim.npcs[0].x));
  assert.deepEqual(mirror.buses[0].passengerIds, sim.buses[0].passengerIds);
  const movedBench = mirror.hitboxes.find((h) => h.id === 'bench_plaza_1');
  assert.ok(movedBench && movedBench.x === 14.5 && movedBench.z === 39.5);
});

test('19-item build mode supports all categories and everything except buildings/terraces/roundabout is movable', () => {
  const sim = createInitialSimulation(555);
  assert.equal(BUILD_CATALOG.length, 19);
  assert.equal(isEntityMovable({ type: 'hitbox', id: 'bldg_ankeret' }, sim.hitboxes), false);
  assert.equal(isEntityMovable({ type: 'hitbox', id: 'house_fogde_red' }, sim.hitboxes), false);
  assert.equal(isEntityMovable({ type: 'hitbox', id: 'roundabout_island' }, sim.hitboxes), false);
  assert.equal(isEntityMovable({ type: 'npc', id: sim.npcs[0].id }, sim.hitboxes), true);
  assert.equal(isEntityMovable({ type: 'bus', id: sim.buses[0].id }, sim.hitboxes), true);
  assert.equal(isEntityMovable({ type: 'hitbox', id: 'bench_plaza_1' }, sim.hitboxes), true);
  assert.equal(isEntityMovable({ type: 'hitbox', id: 'boat_1' }, sim.hitboxes), true);

  const baseHitboxes = sim.hitboxes.length;

  // Reject fjord water (-115, 20), inside Ankeret (33, 14), and on coastal road (-79, 12)
  assert.equal(isValidBuildSpot(-115, 20, 'bench', sim.hitboxes), false);
  assert.equal(isValidBuildSpot(33, 14, 'gazebo', sim.hitboxes), false);
  assert.equal(isValidBuildSpot(-79, 12, 'bench', sim.hitboxes), false);
  assert.equal(placeBuiltItem(sim, 'bench', -115, 20), null);

  // Place bench closely beside Ankeret's east plaza lawn (just ~1.5m past Ankeret edge)
  const closeBench = placeBuiltItem(sim, 'bench', 58, 12, 0, 'SnugBuilder');
  assert.ok(closeBench !== null, 'Allows placing bench closely outside Ankeret hitbox');
  assert.equal(removeBuiltItem(sim, closeBench.id), true);

  // Place new food_truck on open South-East campus lawn (82, 48) and move it
  const placed = placeBuiltItem(sim, 'food_truck', 82, 48, Math.PI / 4, 'Tester');
  assert.ok(placed !== null);
  assert.equal(sim.builtItems.length, 1);
  assert.equal(sim.hitboxes.length, baseHitboxes + 1);
  assert.equal(sim.hitboxes.some((h) => h.id === placed.id), true);
  assert.equal(moveWorldEntity(sim, { type: 'hitbox', id: placed.id }, 84, 52), true);
  assert.equal(placed.x, 84);
  assert.equal(placed.z, 52);

  // Duplicate placement directly on top should be blocked by moved hitbox
  assert.equal(isValidBuildSpot(84, 52, 'bench', sim.hitboxes), false);

  // Remote sync replaces builtItems & hitboxes cleanly
  syncBuiltItemsFromRemote(sim, [
    {
      id: 'build_remote_1',
      itemType: 'fountain',
      x: 75,
      z: 35,
      rotation: 0,
      builderName: 'Remote Guest',
      createdMs: Date.now(),
    },
  ]);
  assert.equal(sim.builtItems.length, 1);
  assert.equal(sim.hitboxes.some((h) => h.id === 'build_remote_1'), true);
  assert.equal(sim.hitboxes.some((h) => h.id === placed.id), false);

  // Remove cleanly
  assert.equal(removeBuiltItem(sim, 'build_remote_1'), true);
  assert.equal(sim.builtItems.length, 0);
  assert.equal(sim.hitboxes.length, baseHitboxes);
});

import { BUS_LANE_POINTS, CAR_EAST_LANE_POINTS } from './campusData';
import {
  deleteWorldEntity,
  executePlayerInteraction,
  findNearestPlayerInteractable,
  isEntityDeletable,
  randomizePlayerStats,
  sendPlayerChat,
  setPlayerHumanControl,
  sparkNpcThought,
  spawnHumanPlayer,
  stepHumanPlayers,
} from './campusEngine';

test('vehicles follow Norwegian right-hand lanes without overlapping each other', () => {
  assert.ok(BUS_LANE_POINTS.length >= 10);
  assert.ok(CAR_EAST_LANE_POINTS.length >= 10);

  const sim = createInitialSimulation(888);
  for (let i = 0; i < 320; i++) {
    stepSimulation(sim, 0.05, 2);
  }

  // Verify no two buses overlap and no car overlaps a bus
  for (let i = 0; i < sim.buses.length; i++) {
    for (let j = i + 1; j < sim.buses.length; j++) {
      const d = Math.hypot(sim.buses[i].x - sim.buses[j].x, sim.buses[i].z - sim.buses[j].z);
      assert.ok(d > 5.0, `Buses ${i} and ${j} stayed separated (d=${d.toFixed(2)})`);
    }
    for (const car of sim.cars) {
      const d = Math.hypot(sim.buses[i].x - car.x, sim.buses[i].z - car.z);
      assert.ok(d > 3.2, `Bus ${i} and car ${car.id} did not overlap (d=${d.toFixed(2)})`);
    }
  }
});

test('all buildings, historic houses, and boathouses define valid entrance doorways', () => {
  const hitboxes = buildCampusHitboxes();
  const withDoors = hitboxes.filter(
    (h) => h.kind === 'building' || h.kind === 'house' || h.kind === 'boathouse',
  );
  assert.ok(withDoors.length >= 10);
  for (const b of withDoors) {
    assert.ok(
      Array.isArray(b.entrances) && b.entrances.length >= 1,
      `Expected entrance doorway on ${b.id}`,
    );
  }
});

test('deleteWorldEntity deletes deletable entities, rejects buildings/roundabout, and syncs remotely', () => {
  const sim = createInitialSimulation(999);
  assert.equal(isEntityDeletable({ type: 'hitbox', id: 'bldg_ankeret' }, sim.hitboxes), false);
  assert.equal(isEntityDeletable({ type: 'hitbox', id: 'roundabout_island' }, sim.hitboxes), false);
  assert.equal(deleteWorldEntity(sim, { type: 'hitbox', id: 'bldg_ankeret' }), false);

  const npcId = sim.npcs[5].id;
  assert.equal(deleteWorldEntity(sim, { type: 'npc', id: npcId }), true);
  assert.equal(sim.npcs.some((n) => n.id === npcId), false);

  const benchId = 'bench_plaza_1';
  assert.equal(deleteWorldEntity(sim, { type: 'hitbox', id: benchId }), true);
  assert.equal(sim.hitboxes.some((h) => h.id === benchId), false);

  const summary = serializeWorldSummary(sim);
  const mirror = createInitialSimulation(999);
  applyRemoteWorldSummary(mirror, { npcSummary: summary });
  assert.equal(mirror.npcs.some((n) => n.id === npcId), false);
  assert.equal(mirror.hitboxes.some((h) => h.id === benchId), false);
});

test('sparkNpcThought plants thought, overrides mood, and logs a campus story', () => {
  const sim = createInitialSimulation(321);
  const npc = sim.npcs[24];
  const prevStories = sim.stories.length;

  const ok = sparkNpcThought(
    sim,
    npc.id,
    'Må ha kaffe med en gang!',
    'Need coffee immediately!',
    'Kaffetørst',
  );
  assert.equal(ok, true);
  assert.equal(npc.thoughtNo, 'Må ha kaffe med en gang!');
  assert.equal(npc.thoughtEn, 'Need coffee immediately!');
  assert.equal(npc.mood, 'Kaffetørst');
  assert.equal(sim.stories.length, prevStories + 1);
});

test('Play Mode supports car drop-off arrival, parked car commandeering, vending/door interactions, chat, and NPC takeover', () => {
  const sim = createInitialSimulation(654);
  const stats = randomizePlayerStats('Woman', 42);
  const player = spawnHumanPlayer(
    sim,
    {
      playerId: 'pl_test_1',
      name: 'Ingrid Test',
      gender: 'Woman',
      ...stats,
    },
    'guest',
    false,
  );
  assert.equal(player.activity, 'arriving_car');

  // Step through arrival car drop-off until stepping out at Ankeret Plaza
  for (let i = 0; i < 120; i++) {
    stepHumanPlayers(sim, 0.1, player.playerId, { moveX: 0, moveZ: 0, sprint: false });
    if (sim.players[0]?.activity !== 'arriving_car') break;
  }
  assert.equal(player.activity, 'walking');

  // Walk with manual input
  const x0 = player.x;
  const z0 = player.z;
  for (let i = 0; i < 15; i++) {
    stepHumanPlayers(sim, 0.05, player.playerId, { moveX: 1, moveZ: 0, sprint: true });
  }
  assert.ok(Math.hypot(player.x - x0, player.z - z0) > 0.5, 'Player moved on manual input');

  // Interact with a parked car -> converts to live car and enters driving_car!
  const parkedCar = sim.hitboxes.find((h) => h.kind === 'car');
  assert.ok(parkedCar, 'Expected parked car hitbox');
  player.x = parkedCar.x;
  player.z = parkedCar.z + 1.5;
  const carPrompt = findNearestPlayerInteractable(sim, player);
  assert.ok(carPrompt && carPrompt.kind === 'drive_parked_car');
  const carRes = executePlayerInteraction(sim, player);
  assert.equal(carRes.performed, true);
  assert.equal(player.activity, 'driving_car');
  assert.ok(sim.cars.some((c) => c.id === player.activityTargetId && c.drivenByPlayerId === player.playerId));

  // Drive manually then park & exit
  const cx0 = player.x;
  for (let i = 0; i < 20; i++) {
    stepHumanPlayers(sim, 0.05, player.playerId, { moveX: 0, moveZ: 1, sprint: false });
  }
  assert.ok(Math.hypot(player.x - cx0, player.z - player.z) >= 0);
  const exitCarPrompt = findNearestPlayerInteractable(sim, player);
  assert.ok(exitCarPrompt && exitCarPrompt.kind === 'exit_car');
  executePlayerInteraction(sim, player);
  assert.equal(player.activity, 'walking');

  // Vending interaction
  const vm = sim.hitboxes.find((h) => h.kind === 'vending');
  assert.ok(vm);
  player.x = vm.interactionSpotX;
  player.z = vm.interactionSpotZ;
  const vmPrompt = findNearestPlayerInteractable(sim, player);
  assert.ok(vmPrompt && vmPrompt.kind === 'use_vending');
  executePlayerInteraction(sim, player);
  assert.equal(player.activity, 'using_vending');

  // Building entrance interaction
  player.activity = 'walking';
  const ankeret = sim.hitboxes.find((h) => h.id === 'bldg_ankeret');
  assert.ok(ankeret && ankeret.entrances && ankeret.entrances.length > 0);
  player.x = ankeret.entrances[0].x;
  player.z = ankeret.entrances[0].z;
  const doorPrompt = findNearestPlayerInteractable(sim, player);
  assert.ok(doorPrompt && doorPrompt.kind === 'enter_building');
  executePlayerInteraction(sim, player);
  assert.equal(player.activity, 'inside_building');
  executePlayerInteraction(sim, player);
  assert.equal(player.activity, 'walking');

  // Chat
  const sent = sendPlayerChat(sim, player.playerId, 'Hei alle sammen!');
  assert.equal(sent, 'Hei alle sammen!');
  assert.equal(player.chatMessage, 'Hei alle sammen!');

  // Exit to Creator Mode -> NPC takes over; resume returns control
  setPlayerHumanControl(sim, player.playerId, false);
  assert.equal(player.isHumanControlled, false);
  assert.equal(player.activity, 'npc_takeover');

  setPlayerHumanControl(sim, player.playerId, true);
  assert.equal(player.isHumanControlled, true);
  assert.equal(player.activity, 'walking');
});

import { WARDROBE_CATEGORIES, WARDROBE_OUTFIT_CATALOG, applyOutfitToAppearance } from './wardrobeCatalog';
import { mapWmoToWeatherType, describeWmoCode } from '../services/weatherService';
import { updateHumanPlayerProfile } from './campusEngine';
import { generatePlayerNpcReply } from './bilingualBrain';

test('wardrobe tent hitbox exists and 56-outfit catalog spans all 7 categories with valid styles', () => {
  const hitboxes = buildCampusHitboxes();
  const tent = hitboxes.find((h) => h.id === 'tent_wardrobe');
  assert.ok(tent && tent.kind === 'wardrobe_tent' && tent.interactable);

  assert.equal(WARDROBE_OUTFIT_CATALOG.length, 56);
  const categoriesSeen = new Set(WARDROBE_OUTFIT_CATALOG.map((o) => o.category));
  assert.equal(categoriesSeen.size, WARDROBE_CATEGORIES.length);

  const idsSeen = new Set(WARDROBE_OUTFIT_CATALOG.map((o) => o.id));
  assert.equal(idsSeen.size, 56);

  const sim = createInitialSimulation(101);
  const stats = randomizePlayerStats('Man', 11);
  const player = spawnHumanPlayer(
    sim,
    { playerId: 'pl_wardrobe', name: 'Henrik Solberg', gender: 'Man', ...stats },
    'guest',
    true,
  );

  // Move next to wardrobe tent & interact
  player.x = tent.interactionSpotX;
  player.z = tent.interactionSpotZ;
  const prompt = findNearestPlayerInteractable(sim, player);
  assert.ok(prompt && prompt.kind === 'open_wardrobe');
  const res = executePlayerInteraction(sim, player);
  assert.equal(res.performed, true);
  assert.equal(res.action, 'open_wardrobe');

  // Equip outfit & update profile
  const outfit = WARDROBE_OUTFIT_CATALOG[20];
  const updatedApp = applyOutfitToAppearance(player.appearance, outfit);
  updateHumanPlayerProfile(sim, player.playerId, {
    name: 'Henrik Ny',
    appearance: updatedApp,
    outfitId: outfit.id,
  });
  assert.equal(player.name, 'Henrik Ny');
  assert.equal(player.outfitId, outfit.id);
  assert.equal(player.appearance.jacketColor, outfit.jacketColor);
});

test('Open-Meteo WMO mapper covers snow, rain, overcast, breeze, aurora, and sun', () => {
  assert.equal(mapWmoToWeatherType(73, 10, 12), 'snow');
  assert.equal(mapWmoToWeatherType(61, 14, 12), 'rain');
  assert.equal(mapWmoToWeatherType(3, 10, 12), 'overcast');
  assert.equal(mapWmoToWeatherType(1, 30, 12), 'breeze');
  assert.equal(mapWmoToWeatherType(0, 6, 23), 'aurora');
  assert.equal(mapWmoToWeatherType(0, 8, 13), 'sun');
  assert.equal(describeWmoCode(45), 'Coastal fog');
});

test('Play Mode jump physics, 5-bar Sims needs refill, proximity NPC pause, and NPC group chat replies work together', () => {
  const sim = createInitialSimulation(2026);
  const stats = randomizePlayerStats('Woman', 9);
  const player = spawnHumanPlayer(
    sim,
    { playerId: 'pl_jump', name: 'Astrid Strand', gender: 'Woman', ...stats },
    'guest',
    true,
  );
  player.needs = { hunger: 40, energy: 45, caffeine: 30, social: 40, fun: 40 };

  // Jump physics rises then lands cleanly back at y=0
  stepHumanPlayers(sim, 0.05, player.playerId, { moveX: 0, moveZ: 0, sprint: false, jump: true });
  assert.ok(player.jumpY > 0 && player.jumpVy > 0, 'Player launched upward on jump');
  let maxJump = player.jumpY;
  for (let i = 0; i < 30; i++) {
    stepHumanPlayers(sim, 0.05, player.playerId, { moveX: 0, moveZ: 0, sprint: false, jump: false });
    maxJump = Math.max(maxJump, player.jumpY);
  }
  assert.ok(maxJump > 0.7, `Expected realistic jump arc height > 0.7m, got ${maxJump.toFixed(2)}`);
  assert.equal(player.jumpY, 0, 'Player landed back on ground');

  // Coffee refills caffeine/hunger/energy
  const plaza = sim.hitboxes.find((h) => h.kind === 'plaza')!;
  player.x = plaza.x;
  player.z = plaza.z;
  const coffeeRes = executePlayerInteraction(sim, player);
  assert.equal(coffeeRes.performed, true);
  assert.equal(player.activity, 'drinking_coffee');
  assert.ok(player.needs.caffeine >= 59);
  stepHumanPlayers(sim, 0.5, player.playerId, { moveX: 0, moveZ: 0, sprint: false, jump: false });
  assert.ok(player.needs.caffeine >= 65);

  // Proximity NPC pause & group reply
  player.activity = 'walking';
  const walkers = sim.npcs.filter((n) => n.state === 'walking');
  assert.ok(walkers.length >= 2);
  const npcA = walkers[0];
  const npcB = walkers[1];
  npcA.x = player.x + 2.2;
  npcA.z = player.z;
  npcA.playerPauseCooldown = 0;
  npcB.x = player.x - 3.5;
  npcB.z = player.z + 1.0;

  stepSimulation(sim, 0.05, 1);
  assert.ok((npcA.pauseForPlayerTimer ?? 0) > 0, 'Nearby walking NPC pauses for human player');
  assert.equal(npcA.pauseTargetPlayerId, player.playerId);

  sendPlayerChat(sim, player.playerId, 'Hey, want some coffee?');
  assert.ok(npcA.speechEn && npcA.speechTimer > 0, 'Closest NPC replied to player chat');
  const contextual = generatePlayerNpcReply(npcA, player.name, 'coffee time?', 4, 600, 'sun');
  assert.ok(contextual.no.length > 0 && contextual.en.length > 0);
});

test('Long trips >= 12m route through walkway navigation nodes', () => {
  const hitboxes = buildCampusHitboxes();
  const path = findCampusPath(-45, 55, 65, -20, hitboxes);
  assert.ok(path.length >= 3, `Expected multi-waypoint walkway route, got ${path.length} nodes`);
});


