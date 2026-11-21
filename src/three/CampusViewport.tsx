import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CAMPUS_HALF_SIZE,
  CAMPUS_ROADS,
  CAMPUS_TREES,
  PARKED_CARS,
  ROUNDABOUT_CENTER,
} from '../sim/campusData';
import {
  BUILD_CATALOG_MAP,
  getTerrainHeightAt,
  isValidBuildSpot,
} from '../sim/buildCatalog';
import { fjordShorelineX } from '../sim/collision';
import {
  deletedEntityCheck,
  isEntityMovable,
  moveWorldEntity,
  stepHumanPlayers,
  stepSimulation,
  type PlayerControlInput,
} from '../sim/campusEngine';
import {
  MOOD_TRANSLATIONS,
  type BuiltItemType,
  type SelectedEntityRef,
  type SimulationState,
  type WeatherType,
} from '../sim/types';
import {
  buildAnkeretRotundaBuilding,
  buildBicycleModel,
  buildEntrancePortico,
  buildFullScaleBusModel,
  buildModernAcademicWing,
  buildNpcRig,
  buildPitchedHouse,
  buildPlacedPropMesh,
  buildSailboatModel,
  buildSingleParkedCarMesh,
  buildSingleTreeMesh,
  buildStreetDetailsGroup,
  buildVendingMachineModel,
  buildWardrobeTentModel,
  type NpcRig,
} from './architectureModels';
import { createCampusTextures } from './proceduralTextures';
import type { CampusThemeTokens } from '../theme';

interface CampusViewportProps {
  simRef: React.MutableRefObject<SimulationState>;
  isPlaying: boolean;
  timeScale: number;
  selectedRef: SelectedEntityRef;
  followSelected: boolean;
  firstPersonMode: boolean;
  playModeActive: boolean;
  localPlayerId: string | null;
  playerInputRef: React.MutableRefObject<PlayerControlInput>;
  themeTokens: CampusThemeTokens;
  cameraJumpTarget: { x: number; z: number; nonce: number } | null;
  buildTool: BuiltItemType | null;
  demolishMode: boolean;
  moveMode: boolean;
  buildRotation: number;
  onPlaceBuildItem: (itemType: BuiltItemType, x: number, z: number, rotation: number) => void;
  onRemoveBuildItem: (buildId: string) => void;
  onMoveEntity: (ref: SelectedEntityRef, x: number, z: number) => void;
  onSelectEntity: (ref: SelectedEntityRef) => void;
  onHudTick: () => void;
  onPlayerSyncTick?: () => void;
}

const MAX_THOUGHT_SPEECH_BUBBLES = 6;
const MAX_PLAYER_OVERLAYS = 8;

// Pre-allocated scratch vectors outside render loop (zero GC)
const _v3 = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _color = new THREE.Color();

export const CampusViewport: React.FC<CampusViewportProps> = ({
  simRef,
  isPlaying,
  timeScale,
  selectedRef,
  followSelected,
  firstPersonMode,
  playModeActive,
  localPlayerId,
  playerInputRef,
  themeTokens,
  cameraJumpTarget,
  buildTool,
  demolishMode,
  moveMode,
  buildRotation,
  onPlaceBuildItem,
  onRemoveBuildItem,
  onMoveEntity,
  onSelectEntity,
  onHudTick,
  onPlayerSyncTick,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const bubbleDomRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const playerDomRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Mutable refs so React UI updates never tear down WebGL
  const isPlayingRef = useRef(isPlaying);
  const timeScaleRef = useRef(timeScale);
  const selectedRefMut = useRef<SelectedEntityRef>(selectedRef);
  const followRef = useRef(followSelected);
  const firstPersonRef = useRef(firstPersonMode);
  const playModeActiveRef = useRef(playModeActive);
  const localPlayerIdRef = useRef<string | null>(localPlayerId);
  const themeTokensRef = useRef(themeTokens);
  const buildToolRef = useRef<BuiltItemType | null>(buildTool);
  const demolishModeRef = useRef(demolishMode);
  const moveModeRef = useRef(moveMode);
  const buildRotationRef = useRef(buildRotation);
  const onPlaceBuildItemRef = useRef(onPlaceBuildItem);
  const onRemoveBuildItemRef = useRef(onRemoveBuildItem);
  const onMoveEntityRef = useRef(onMoveEntity);
  const onSelectRef = useRef(onSelectEntity);
  const onHudTickRef = useRef(onHudTick);
  const onPlayerSyncTickRef = useRef(onPlayerSyncTick);

  const cameraGoalPosRef = useRef<THREE.Vector3 | null>(null);
  const cameraGoalTargetRef = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    firstPersonRef.current = firstPersonMode;
  }, [firstPersonMode]);

  useEffect(() => {
    playModeActiveRef.current = playModeActive;
  }, [playModeActive]);

  useEffect(() => {
    localPlayerIdRef.current = localPlayerId;
  }, [localPlayerId]);

  useEffect(() => {
    themeTokensRef.current = themeTokens;
  }, [themeTokens]);

  useEffect(() => {
    timeScaleRef.current = timeScale;
  }, [timeScale]);

  useEffect(() => {
    selectedRefMut.current = selectedRef;
  }, [selectedRef]);

  useEffect(() => {
    followRef.current = followSelected;
  }, [followSelected]);

  useEffect(() => {
    buildToolRef.current = buildTool;
  }, [buildTool]);

  useEffect(() => {
    demolishModeRef.current = demolishMode;
  }, [demolishMode]);

  useEffect(() => {
    moveModeRef.current = moveMode;
  }, [moveMode]);

  useEffect(() => {
    buildRotationRef.current = buildRotation;
  }, [buildRotation]);

  useEffect(() => {
    onPlaceBuildItemRef.current = onPlaceBuildItem;
  }, [onPlaceBuildItem]);

  useEffect(() => {
    onRemoveBuildItemRef.current = onRemoveBuildItem;
  }, [onRemoveBuildItem]);

  useEffect(() => {
    onMoveEntityRef.current = onMoveEntity;
  }, [onMoveEntity]);

  useEffect(() => {
    onSelectRef.current = onSelectEntity;
  }, [onSelectEntity]);

  useEffect(() => {
    onHudTickRef.current = onHudTick;
  }, [onHudTick]);

  useEffect(() => {
    onPlayerSyncTickRef.current = onPlayerSyncTick;
  }, [onPlayerSyncTick]);

  // Jump camera to a story/entity coordinate
  useEffect(() => {
    if (!cameraJumpTarget) return;
    const { x, z } = cameraJumpTarget;
    cameraGoalTargetRef.current = new THREE.Vector3(x, 1.5, z);
    cameraGoalPosRef.current = new THREE.Vector3(x - 24, 22, z + 26);
  }, [cameraJumpTarget]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    interface WeatherAtmosphere {
      skyTop: string;
      skyMid: string;
      skyHorizon: string;
      fogHex: number;
      fogDensity: number;
      sunColor: number;
      sunIntensity: number;
      sunPos: [number, number, number];
      hemiSky: number;
      hemiGround: number;
      hemiIntensity: number;
      rimColor: number;
      rimIntensity: number;
      cloudColor: number;
      cloudEmissive: number;
      showSun: boolean;
      showMoon: boolean;
      sunVisPos: [number, number, number];
      sunDiscHex: number;
      exposure: number;
    }

    const WEATHER_ATMOSPHERE: Record<WeatherType, WeatherAtmosphere> = {
      sun: {
        skyTop: '#2b9fe8',
        skyMid: '#7fd2fa',
        skyHorizon: '#fff0c7',
        fogHex: 0xbde7fa,
        fogDensity: 0.00055,
        sunColor: 0xfff1d6,
        sunIntensity: 2.02,
        sunPos: [110, 145, 75],
        hemiSky: 0x9fd8ff,
        hemiGround: 0x455a36,
        hemiIntensity: 0.92,
        rimColor: 0x8bb6e8,
        rimIntensity: 0.48,
        cloudColor: 0xffffff,
        cloudEmissive: 0xdbeafe,
        showSun: true,
        showMoon: false,
        sunVisPos: [185, 22, -75],
        sunDiscHex: 0xffd24c,
        exposure: 1.08,
      },
      breeze: {
        skyTop: '#22a6df',
        skyMid: '#8be0f7',
        skyHorizon: '#e6fcff',
        fogHex: 0xbef0f9,
        fogDensity: 0.00058,
        sunColor: 0xfff6e5,
        sunIntensity: 1.9,
        sunPos: [110, 140, 75],
        hemiSky: 0xbae6fd,
        hemiGround: 0x435638,
        hemiIntensity: 0.9,
        rimColor: 0x7dd3fc,
        rimIntensity: 0.5,
        cloudColor: 0xf7feff,
        cloudEmissive: 0xe0f2fe,
        showSun: true,
        showMoon: false,
        sunVisPos: [180, 26, -78],
        sunDiscHex: 0xffe478,
        exposure: 1.08,
      },
      overcast: {
        skyTop: '#768ca3',
        skyMid: '#a7bacb',
        skyHorizon: '#dfe7ef',
        fogHex: 0xb8c7d4,
        fogDensity: 0.00095,
        sunColor: 0xd8e4f0,
        sunIntensity: 1.25,
        sunPos: [95, 140, 80],
        hemiSky: 0xcbd5e1,
        hemiGround: 0x4b5548,
        hemiIntensity: 1.06,
        rimColor: 0x94a3b8,
        rimIntensity: 0.4,
        cloudColor: 0xd4dee8,
        cloudEmissive: 0x94a3b8,
        showSun: true,
        showMoon: false,
        sunVisPos: [182, 24, -76],
        sunDiscHex: 0xf3f4f6,
        exposure: 1.02,
      },
      golden: {
        skyTop: '#4e3f80',
        skyMid: '#ef866c',
        skyHorizon: '#fde68a',
        fogHex: 0xf3b08c,
        fogDensity: 0.00072,
        sunColor: 0xffc178,
        sunIntensity: 2.28,
        sunPos: [135, 74, 65],
        hemiSky: 0xfda4af,
        hemiGround: 0x4a3d33,
        hemiIntensity: 0.82,
        rimColor: 0xfb923c,
        rimIntensity: 0.52,
        cloudColor: 0xffd5b8,
        cloudEmissive: 0xfda4af,
        showSun: true,
        showMoon: false,
        sunVisPos: [188, 13, -72],
        sunDiscHex: 0xff8a3d,
        exposure: 1.1,
      },
      rain: {
        skyTop: '#364d63',
        skyMid: '#5a7691',
        skyHorizon: '#94aab9',
        fogHex: 0x748ca0,
        fogDensity: 0.0011,
        sunColor: 0xb8cbe0,
        sunIntensity: 1.02,
        sunPos: [95, 140, 80],
        hemiSky: 0x94a3b8,
        hemiGround: 0x3b473a,
        hemiIntensity: 0.96,
        rimColor: 0x64748b,
        rimIntensity: 0.35,
        cloudColor: 0x677e94,
        cloudEmissive: 0x3b4d5e,
        showSun: false,
        showMoon: false,
        sunVisPos: [185, 22, -75],
        sunDiscHex: 0xcbd5e1,
        exposure: 0.98,
      },
      snow: {
        skyTop: '#7ca2c4',
        skyMid: '#c4dced',
        skyHorizon: '#f2f8fc',
        fogHex: 0xd5e6f2,
        fogDensity: 0.00088,
        sunColor: 0xeef6ff,
        sunIntensity: 1.58,
        sunPos: [105, 138, 78],
        hemiSky: 0xe0f2fe,
        hemiGround: 0x64748b,
        hemiIntensity: 1.16,
        rimColor: 0xbae6fd,
        rimIntensity: 0.55,
        cloudColor: 0xf1f7fc,
        cloudEmissive: 0xcfe4f5,
        showSun: true,
        showMoon: false,
        sunVisPos: [182, 25, -75],
        sunDiscHex: 0xfff7dc,
        exposure: 1.06,
      },
      aurora: {
        skyTop: '#070f24',
        skyMid: '#0f2547',
        skyHorizon: '#1b415e',
        fogHex: 0x122a46,
        fogDensity: 0.00075,
        sunColor: 0x7dd3fc,
        sunIntensity: 0.85,
        sunPos: [105, 130, 75],
        hemiSky: 0x38bdf8,
        hemiGround: 0x1e293b,
        hemiIntensity: 0.78,
        rimColor: 0x34d399,
        rimIntensity: 0.55,
        cloudColor: 0x263f63,
        cloudEmissive: 0x162b47,
        showSun: false,
        showMoon: true,
        sunVisPos: [184, 24, -76],
        sunDiscHex: 0xe2eeff,
        exposure: 1.05,
      },
    };

    scene.background = new THREE.Color(WEATHER_ATMOSPHERE.sun.fogHex);
    scene.fog = new THREE.FogExp2(WEATHER_ATMOSPHERE.sun.fogHex, WEATHER_ATMOSPHERE.sun.fogDensity);

    // Studio Environment Reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // Near-isometric low-FOV perspective camera allowing deep street-level zoom!
    const camera = new THREE.PerspectiveCamera(28, width / height, 0.8, 1600);
    camera.position.set(-275, 215, 275);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, -6, 6);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 12;
    controls.maxDistance = 560;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI * 0.455;
    controls.screenSpacePanning = false;
    controls.touches = {
      ONE: THREE.TOUCH.PAN,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    controls.addEventListener('start', () => {
      // Cancel scripted transitions immediately when user grabs camera
      cameraGoalPosRef.current = null;
      cameraGoalTargetRef.current = null;
    });

    // Warm Sun Key Light + Cool Nordic Sky Hemisphere Fill + Subtle Rim
    const hemiLight = new THREE.HemisphereLight(0x9fd8ff, 0x455a36, 0.92);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1d6, 2.02);
    sunLight.position.set(110, 145, 75);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 420;
    const d = 155;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.025;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x8bb6e8, 0.48);
    rimLight.position.set(-120, 60, -110);
    scene.add(rimLight);

    // =========================================================
    // 0. PROCEDURAL SKY DOME, SUN/MOON, CLOUDS & WEATHER FX
    // =========================================================
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 16;
    skyCanvas.height = 256;
    const skyCtx = skyCanvas.getContext('2d')!;
    const skyTexture = new THREE.CanvasTexture(skyCanvas);
    skyTexture.colorSpace = THREE.SRGBColorSpace;

    const drawSkyGradient = (atmo: WeatherAtmosphere) => {
      const grad = skyCtx.createLinearGradient(0, 0, 0, skyCanvas.height);
      grad.addColorStop(0.0, atmo.skyTop);
      grad.addColorStop(0.38, atmo.skyMid);
      grad.addColorStop(0.56, atmo.skyHorizon);
      grad.addColorStop(1.0, atmo.skyHorizon);
      skyCtx.fillStyle = grad;
      skyCtx.fillRect(0, 0, skyCanvas.width, skyCanvas.height);
      skyTexture.needsUpdate = true;
    };
    drawSkyGradient(WEATHER_ATMOSPHERE.sun);

    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(720, 32, 20),
      new THREE.MeshBasicMaterial({
        map: skyTexture,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    scene.add(skyDome);

    // Visible 3D Sun + Soft Halo + Crescent Moon
    const celestialGroup = new THREE.Group();
    scene.add(celestialGroup);

    const sunDiscMat = new THREE.MeshBasicMaterial({ color: 0xffd24c, fog: false });
    const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(8.5, 24, 24), sunDiscMat);
    celestialGroup.add(sunDisc);

    const sunHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffe89e,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      fog: false,
    });
    const sunHalo = new THREE.Mesh(new THREE.SphereGeometry(14.5, 24, 24), sunHaloMat);
    celestialGroup.add(sunHalo);

    const moonGroup = new THREE.Group();
    const moonDisc = new THREE.Mesh(
      new THREE.SphereGeometry(6.8, 22, 22),
      new THREE.MeshBasicMaterial({ color: 0xeaf2ff, fog: false }),
    );
    const moonGlow = new THREE.Mesh(
      new THREE.SphereGeometry(11.5, 20, 20),
      new THREE.MeshBasicMaterial({
        color: 0x93c5fd,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        fog: false,
      }),
    );
    moonGroup.add(moonDisc, moonGlow);
    moonGroup.visible = false;
    celestialGroup.add(moonGroup);
    celestialGroup.position.set(185, 22, -75);

    // Cute Multi-Puff Drifting 3D Clouds (clearly visible across the sky!)
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xdbeafe,
      emissiveIntensity: 0.35,
      roughness: 0.92,
      metalness: 0.0,
      fog: false,
    });
    const cloudEntries: {
      group: THREE.Group;
      baseY: number;
      speed: number;
      phase: number;
    }[] = [];

    const cloudSpecs: [number, number, number, number, number][] = [
      [155, 28, -118, 1.35, 2.2],
      [92, 34, -155, 1.45, 1.8],
      [14, 38, -172, 1.5, 2.6],
      [-55, 36, -158, 1.3, 2.0],
      [172, 22, -24, 1.25, 1.6],
      [195, 25, 42, 1.2, 2.4],
      [126, 40, -142, 1.15, 1.4],
      [-115, 34, -125, 1.25, 2.1],
      [48, 30, -162, 1.1, 2.8],
      [165, 35, -82, 1.2, 1.5],
      [-16, 44, -148, 1.3, 1.7],
      [148, 18, 12, 1.1, 2.0],
      [74, 46, -120, 1.05, 1.9],
      [-86, 42, -135, 1.15, 2.3],
    ];
    const puffGeo = new THREE.SphereGeometry(3.2, 14, 12);
    for (let ci = 0; ci < cloudSpecs.length; ci++) {
      const [cx, cy, cz, sc, spd] = cloudSpecs[ci];
      const cg = new THREE.Group();
      const puffs: [number, number, number, number][] = [
        [0, 0.5, 0, 1.25],
        [-3.1, -0.1, 0.4, 0.95],
        [3.1, -0.05, -0.3, 1.0],
        [-1.4, 1.2, -0.4, 0.92],
        [1.5, 1.0, 0.5, 0.88],
      ];
      for (const [px, py, pz, ps] of puffs) {
        const pm = new THREE.Mesh(puffGeo, cloudMat);
        pm.position.set(px, py, pz);
        pm.scale.set(ps * 1.15, ps * 0.78, ps * 0.95);
        cg.add(pm);
      }
      cg.position.set(cx, cy, cz);
      cg.scale.setScalar(sc);
      cg.rotation.y = (ci % 3) * 0.45 - 0.35;
      scene.add(cg);
      cloudEntries.push({ group: cg, baseY: cy, speed: spd, phase: ci * 1.3 });
    }

    // Northern Lights (Aurora) Ribbons & Sky Stars
    const auroraGroup = new THREE.Group();
    auroraGroup.visible = false;
    scene.add(auroraGroup);

    const auroraBands: {
      geo: THREE.PlaneGeometry;
      basePos: Float32Array;
      phase: number;
    }[] = [];
    const bandSpecs = [
      { x: 55, y: 36, z: -175, ry: 0.45, w: 260, h: 28, phase: 0 },
      { x: 165, y: 32, z: -65, ry: -0.78, w: 220, h: 26, phase: 2.1 },
    ];
    for (const bs of bandSpecs) {
      const geo = new THREE.PlaneGeometry(bs.w, bs.h, 40, 2);
      const count = geo.attributes.position.count;
      const colors = new Float32Array(count * 3);
      const cA = new THREE.Color(0x34d399);
      const cB = new THREE.Color(0x22d3ee);
      const cC = new THREE.Color(0xa855f7);
      for (let i = 0; i < count; i++) {
        const u = (geo.attributes.position.getX(i) / bs.w) + 0.5;
        const v = (geo.attributes.position.getY(i) / bs.h) + 0.5;
        const c = u < 0.5 ? cA.clone().lerp(cB, u * 2) : cB.clone().lerp(cC, (u - 0.5) * 2);
        const fade = Math.sin(v * Math.PI);
        colors[i * 3] = c.r * fade;
        colors[i * 3 + 1] = c.g * fade;
        colors[i * 3 + 2] = c.b * fade;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const basePos = new Float32Array(geo.attributes.position.array);
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.48,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        }),
      );
      mesh.position.set(bs.x, bs.y, bs.z);
      mesh.rotation.y = bs.ry;
      auroraGroup.add(mesh);
      auroraBands.push({ geo, basePos, phase: bs.phase });
    }

    const starCount = 240;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = ((i * 137.5) % 360) * (Math.PI / 180);
      const y = 26 + ((i * 29) % 140);
      const r = 260 + ((i * 19) % 90);
      starPositions[i * 3] = Math.cos(theta) * r;
      starPositions[i * 3 + 1] = y;
      starPositions[i * 3 + 2] = Math.sin(theta) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starPoints = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: 0xf8fafc, size: 1.5, transparent: true, opacity: 0.85, fog: false }),
    );
    auroraGroup.add(starPoints);

    // Rain Streak System (500 drops around camera target)
    const rainCount = 500;
    const rainOffsets = new Float32Array(rainCount * 3);
    const rainVerts = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      rainOffsets[i * 3] = (((i * 73) % 1000) / 1000 - 0.5) * 180;
      rainOffsets[i * 3 + 1] = ((i * 41) % 60);
      rainOffsets[i * 3 + 2] = (((i * 97) % 1000) / 1000 - 0.5) * 180;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainVerts, 3));
    const rainLines = new THREE.LineSegments(
      rainGeo,
      new THREE.LineBasicMaterial({
        color: 0xdbeafe,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      }),
    );
    rainLines.visible = false;
    rainLines.frustumCulled = false;
    scene.add(rainLines);

    // Snow Flake System (560 swirling flakes)
    const snowCount = 560;
    const snowOffsets = new Float32Array(snowCount * 3);
    const snowVerts = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      snowOffsets[i * 3] = (((i * 67) % 1000) / 1000 - 0.5) * 190;
      snowOffsets[i * 3 + 1] = ((i * 31) % 58);
      snowOffsets[i * 3 + 2] = (((i * 89) % 1000) / 1000 - 0.5) * 190;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowVerts, 3));
    const snowPoints = new THREE.Points(
      snowGeo,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 1.5,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    snowPoints.visible = false;
    snowPoints.frustumCulled = false;
    scene.add(snowPoints);

    // Breeze Drifting Leaves/Specks (120 light drifting wisps)
    const breezeCount = 120;
    const breezeOffsets = new Float32Array(breezeCount * 3);
    const breezeVerts = new Float32Array(breezeCount * 3);
    for (let i = 0; i < breezeCount; i++) {
      breezeOffsets[i * 3] = (((i * 53) % 1000) / 1000 - 0.5) * 190;
      breezeOffsets[i * 3 + 1] = 2 + ((i * 17) % 24);
      breezeOffsets[i * 3 + 2] = (((i * 79) % 1000) / 1000 - 0.5) * 190;
    }
    const breezeGeo = new THREE.BufferGeometry();
    breezeGeo.setAttribute('position', new THREE.BufferAttribute(breezeVerts, 3));
    const breezePoints = new THREE.Points(
      breezeGeo,
      new THREE.PointsMaterial({
        color: 0xbef264,
        size: 1.05,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    breezePoints.visible = false;
    breezePoints.frustumCulled = false;
    scene.add(breezePoints);

    // Rain Splash Ripple Rings (18 expanding rings on asphalt & plazas)
    const rainRipplePool: {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      rx: number;
      rz: number;
      age: number;
      life: number;
    }[] = [];
    const rippleRingGeo = new THREE.RingGeometry(0.18, 0.28, 16);
    rippleRingGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 18; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const rMesh = new THREE.Mesh(rippleRingGeo, rMat);
      rMesh.visible = false;
      scene.add(rMesh);
      rainRipplePool.push({
        mesh: rMesh,
        mat: rMat,
        rx: (((i * 47) % 100) - 50) * 1.1,
        rz: (((i * 83) % 100) - 50) * 1.1,
        age: (i * 0.14) % 0.9,
        life: 0.75 + (i % 4) * 0.12,
      });
    }

    // Coastal Mist Ribbons (visible during 'overcast' Mist weather!)
    const mistGroup = new THREE.Group();
    mistGroup.visible = false;
    scene.add(mistGroup);
    const mistPlanes: { mesh: THREE.Mesh; baseX: number; baseY: number; speed: number; phase: number }[] = [];
    const mistGeo = new THREE.PlaneGeometry(110, 42);
    const mistMat = new THREE.MeshBasicMaterial({
      color: 0xe2ecf4,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mistSpecs: [number, number, number, number, number][] = [
      [-92, 5.5, -18, 1.8, 0],
      [-76, 8.2, 22, 1.4, 1.2],
      [-28, 11.0, -40, 2.1, 2.3],
      [25, 9.5, 16, 1.6, 3.1],
      [-60, 4.2, 54, 1.9, 4.0],
    ];
    for (const [mx, my, mz, mspd, mp] of mistSpecs) {
      const mPlane = new THREE.Mesh(mistGeo, mistMat);
      mPlane.position.set(mx, my, mz);
      mPlane.rotation.x = -Math.PI * 0.38;
      mistGroup.add(mPlane);
      mistPlanes.push({ mesh: mPlane, baseX: mx, baseY: my, speed: mspd, phase: mp });
    }

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures = createCampusTextures(maxAniso);

    // =========================================================
    // 1. CUTAWAY DIORAMA SLAB & BORGUNDFJORDEN WATER CROSS-SECTION
    // =========================================================
    const slabGroup = new THREE.Group();
    scene.add(slabGroup);

    // Sculpted grass terrain mesh (carving out the fjord bay cleanly!)
    const segs = 64;
    const terrainGeo = new THREE.PlaneGeometry(CAMPUS_HALF_SIZE * 2, CAMPUS_HALF_SIZE * 2, segs, segs);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      let vy = 0;

      // Carve fjord seabed on the left coast
      const shore = fjordShorelineX(vz);
      if (vx < shore + 2.5 && vz > -62 && vz < 82) {
        const depthT = Math.min(1, (shore + 2.5 - vx) / 28);
        vy = -depthT * 10.5;
      } else if (vx > 44 && vx < 110 && vz < -70 && vz > -118) {
        // Gentle rise for the upper-right terraced amphitheater hill
        const hillT = Math.min(1, (-70 - vz) / 48);
        vy = hillT * 5.8;
      } else if (vz < -92) {
        // Lush forest ridge gentle elevation at back edge
        const ridgeT = Math.min(1, (-92 - vz) / 38);
        vy = ridgeT * 4.5;
      }
      posAttr.setY(i, vy);
    }
    terrainGeo.computeVertexNormals();

    const grassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.grassTop,
      roughness: 0.92,
      metalness: 0.0,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, grassMat);
    terrainMesh.receiveShadow = true;
    slabGroup.add(terrainMesh);

    // Stratified rocky/earthy cutaway skirt walls around the 260m x 260m block
    const skirtHeight = 18;
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.soilCutaway,
      roughness: 0.95,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    const wallSpecs: { w: number; x: number; z: number; ry: number; isFjordWall?: boolean }[] = [
      { w: CAMPUS_HALF_SIZE * 2, x: 0, z: CAMPUS_HALF_SIZE, ry: 0 }, // Front-right
      { w: CAMPUS_HALF_SIZE * 2, x: 0, z: -CAMPUS_HALF_SIZE, ry: Math.PI }, // Back-left
      { w: CAMPUS_HALF_SIZE * 2, x: -CAMPUS_HALF_SIZE, z: 0, ry: -Math.PI / 2, isFjordWall: true }, // Front-left (Fjord!)
      { w: CAMPUS_HALF_SIZE * 2, x: CAMPUS_HALF_SIZE, z: 0, ry: Math.PI / 2 }, // Back-right
    ];
    for (const ws of wallSpecs) {
      const wallGeo = new THREE.PlaneGeometry(ws.w, skirtHeight, ws.isFjordWall ? 48 : 1, 1);
      if (ws.isFjordWall) {
        // Carve top edge down to seabed depth along z in [-58, +78] so water cross-section shows!
        const p = wallGeo.attributes.position;
        for (let vi = 0; vi < p.count; vi++) {
          const ly = p.getY(vi);
          if (ly > 0) {
            const worldZ = -p.getX(vi); // rotated -PI/2 around Y maps local +X to +Z or -Z
            const absZ = Math.abs(worldZ);
            if (worldZ > -58 && worldZ < 78) {
              const tShore = Math.min(1, Math.min(worldZ - -58, 78 - worldZ) / 22);
              p.setY(vi, ly - tShore * 10.2);
            } else if (absZ > 90 && worldZ < -90) {
              p.setY(vi, ly + 3.2);
            }
          }
        }
        wallGeo.computeVertexNormals();
      }
      const wMesh = new THREE.Mesh(wallGeo, skirtMat);
      wMesh.position.set(ws.x, -skirtHeight / 2 + 0.05, ws.z);
      wMesh.rotation.y = ws.ry;
      slabGroup.add(wMesh);
    }

    // Bottom dark slab cap
    const bottomCap = new THREE.Mesh(
      new THREE.PlaneGeometry(CAMPUS_HALF_SIZE * 2, CAMPUS_HALF_SIZE * 2),
      new THREE.MeshStandardMaterial({ color: 0x22201f, roughness: 0.98 }),
    );
    bottomCap.rotation.x = Math.PI / 2;
    bottomCap.position.y = -skirtHeight;
    slabGroup.add(bottomCap);

    // Translucent Borgundfjorden Water Volume (matching left cutaway corner in image!)
    const waterShape = new THREE.Shape();
    waterShape.moveTo(-130, -58);
    waterShape.lineTo(-94, -18);
    waterShape.lineTo(-97, 15);
    waterShape.lineTo(-95, 44);
    waterShape.lineTo(-130, 78);
    waterShape.closePath();

    const waterGeo = new THREE.ExtrudeGeometry(waterShape, {
      depth: 10.5,
      bevelEnabled: false,
    });
    waterGeo.rotateX(Math.PI / 2);

    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x136f8a,
      roughness: 0.14,
      metalness: 0.08,
      bumpMap: textures.waterBump,
      bumpScale: 0.08,
      transparent: true,
      opacity: 0.78,
      clearcoat: 0.95,
      depthWrite: false,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = -1.1;
    waterMesh.renderOrder = 2;
    slabGroup.add(waterMesh);

    // =========================================================
    // 2. ROADS, ROUNDABOUT, PARKING LOTS & PLAZAS (Y >= 0.03)
    // =========================================================
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.asphalt,
      roughness: 0.85,
    });
    const lineMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const yellowLineMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });

    function addRoadSegment(x1: number, z1: number, x2: number, z2: number, rw: number) {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const ang = Math.atan2(dz, dx);

      const seg = new THREE.Mesh(new THREE.BoxGeometry(len + 1.4, 0.08, rw), roadMat);
      seg.position.set((x1 + x2) / 2, 0.05, (z1 + z2) / 2);
      seg.rotation.y = -ang;
      seg.receiveShadow = true;
      slabGroup.add(seg);

      // Norwegian yellow dashed centerline
      const dashCount = Math.max(1, Math.floor(len / 4.8));
      for (let dIdx = 0; dIdx < dashCount; dIdx++) {
        if (dIdx % 2 === 1) continue;
        const t = (dIdx + 0.5) / dashCount;
        const dash = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.34), yellowLineMat);
        dash.rotation.x = -Math.PI / 2;
        dash.rotation.z = -ang;
        dash.position.set(x1 + dx * t, 0.135, z1 + dz * t);
        slabGroup.add(dash);
      }

      // Solid white outer edge lines along both curbs
      const nx = -Math.sin(ang);
      const nz = Math.cos(ang);
      const edgeOffset = rw * 0.5 - 0.42;
      for (const side of [-1, 1]) {
        const edge = new THREE.Mesh(new THREE.PlaneGeometry(len + 0.8, 0.24), lineMat);
        edge.rotation.x = -Math.PI / 2;
        edge.rotation.z = -ang;
        edge.position.set(
          (x1 + x2) / 2 + nx * edgeOffset * side,
          0.132,
          (z1 + z2) / 2 + nz * edgeOffset * side,
        );
        slabGroup.add(edge);
      }
    }

    for (const road of CAMPUS_ROADS) {
      for (let i = 0; i < road.points.length - 1; i++) {
        const a = road.points[i];
        const b = road.points[i + 1];
        addRoadSegment(a.x, a.z, b.x, b.z, road.width);
      }
    }

    // White zebra crosswalks (gangfelt) at campus crossings & bus stops
    const addCrosswalk = (cx: number, cz: number, roadWidth: number, roadAngle: number) => {
      const stripeCount = Math.max(5, Math.floor(roadWidth / 1.15));
      const group = new THREE.Group();
      for (let si = 0; si < stripeCount; si++) {
        const offset = (si - (stripeCount - 1) / 2) * 1.05;
        const bar = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 0.55), lineMat);
        bar.rotation.x = -Math.PI / 2;
        bar.position.set(0, 0.145, offset);
        group.add(bar);
      }
      group.position.set(cx, 0, cz);
      group.rotation.y = roadAngle;
      slabGroup.add(group);
    };
    addCrosswalk(-79, 8, 9.2, Math.PI / 2); // Fjord bus stop crossing
    addCrosswalk(-1, 18, 9.0, Math.PI / 2); // Ankeret central boulevard crossing
    addCrosswalk(-32, 90, 9.0, 0.1); // Campus boulevard crossing near roundabout

    // Roundabout (Rundkjøring) ring, lane markings, yield lines & central green island
    const rbRing = new THREE.Mesh(
      new THREE.RingGeometry(ROUNDABOUT_CENTER.innerRadius, ROUNDABOUT_CENTER.outerRadius, 36),
      roadMat,
    );
    rbRing.rotation.x = -Math.PI / 2;
    rbRing.position.set(ROUNDABOUT_CENTER.x, 0.075, ROUNDABOUT_CENTER.z);
    rbRing.receiveShadow = true;
    slabGroup.add(rbRing);

    const rbOuterStripe = new THREE.Mesh(
      new THREE.RingGeometry(
        ROUNDABOUT_CENTER.outerRadius - 0.55,
        ROUNDABOUT_CENTER.outerRadius - 0.25,
        40,
      ),
      lineMat,
    );
    rbOuterStripe.rotation.x = -Math.PI / 2;
    rbOuterStripe.position.set(ROUNDABOUT_CENTER.x, 0.135, ROUNDABOUT_CENTER.z);
    slabGroup.add(rbOuterStripe);

    const rbMidR = (ROUNDABOUT_CENTER.innerRadius + ROUNDABOUT_CENTER.outerRadius) * 0.5;
    for (let a = 0; a < 16; a++) {
      if (a % 2 === 1) continue;
      const theta = (a / 16) * Math.PI * 2;
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.28), yellowLineMat);
      dash.rotation.x = -Math.PI / 2;
      dash.rotation.z = -theta + Math.PI / 2;
      dash.position.set(
        ROUNDABOUT_CENTER.x + Math.cos(theta) * rbMidR,
        0.138,
        ROUNDABOUT_CENTER.z + Math.sin(theta) * rbMidR,
      );
      slabGroup.add(dash);
    }

    // Yield triangles (vikeplikt) around roundabout entries
    for (const entryAng of [0.1, 1.8, 3.25, 4.9]) {
      for (let tri = -1; tri <= 1; tri++) {
        const tTheta = entryAng + tri * 0.08;
        const yieldBar = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.42), lineMat);
        yieldBar.rotation.x = -Math.PI / 2;
        yieldBar.rotation.z = -tTheta + Math.PI / 2;
        yieldBar.position.set(
          ROUNDABOUT_CENTER.x + Math.cos(tTheta) * (ROUNDABOUT_CENTER.outerRadius + 0.6),
          0.138,
          ROUNDABOUT_CENTER.z + Math.sin(tTheta) * (ROUNDABOUT_CENTER.outerRadius + 0.6),
        );
        slabGroup.add(yieldBar);
      }
    }

    const rbCurb = new THREE.Mesh(
      new THREE.CylinderGeometry(
        ROUNDABOUT_CENTER.innerRadius + 0.4,
        ROUNDABOUT_CENTER.innerRadius + 0.6,
        0.35,
        28,
      ),
      new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.8 }),
    );
    rbCurb.position.set(ROUNDABOUT_CENTER.x, 0.18, ROUNDABOUT_CENTER.z);
    slabGroup.add(rbCurb);

    const rbGrass = new THREE.Mesh(
      new THREE.CylinderGeometry(ROUNDABOUT_CENTER.innerRadius, ROUNDABOUT_CENTER.innerRadius, 0.42, 28),
      grassMat,
    );
    rbGrass.position.set(ROUNDABOUT_CENTER.x, 0.2, ROUNDABOUT_CENTER.z);
    rbGrass.receiveShadow = true;
    slabGroup.add(rbGrass);

    // Parking Lot Asphalt Aprons + White Stall Lines (cleanly aligned with shifted boulevard & Ankeret)
    const parkingLots = [
      { x: -37, z: 6, w: 62, d: 44, angle: -0.06 }, // Main NMK Lot
      { x: 10, z: 64, w: 22, d: 24, angle: 0 }, // Central-Front Ankeret Lot
      { x: 78, z: -44, w: 12, d: 64, angle: 0 }, // East Lot
    ];
    for (const lot of parkingLots) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(lot.w, 0.06, lot.d), roadMat);
      pad.position.set(lot.x, 0.04, lot.z);
      pad.rotation.y = lot.angle;
      pad.receiveShadow = true;
      slabGroup.add(pad);
    }

    // Crisp white parking lane stripes in Main NMK Lot & Central Lot
    for (let pz = -10; pz <= 22; pz += 8) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(54, 0.28), lineMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.rotation.z = -0.06;
      stripe.position.set(-37, 0.11, pz);
      slabGroup.add(stripe);
    }
    for (let pz = 56; pz <= 70; pz += 8) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(18, 0.24), lineMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(10, 0.11, pz);
      slabGroup.add(stripe);
    }

    // Ankeret Paved Stone Plaza & Coastal Gravel Trail
    const plazaMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.plazaStone,
      roughness: 0.82,
    });
    const ankeretPlaza = new THREE.Mesh(new THREE.BoxGeometry(46, 0.08, 18), plazaMat);
    ankeretPlaza.position.set(27, 0.04, 38);
    ankeretPlaza.receiveShadow = true;
    slabGroup.add(ankeretPlaza);

    // Sunlit gravel walking trail up the back forest hill (matching image!)
    const trailMat = new THREE.MeshStandardMaterial({ color: 0xd2c4a8, roughness: 0.92 });
    const forestTrail = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.12, 34), trailMat);
    forestTrail.position.set(18, 2.2, -110);
    forestTrail.rotation.x = -0.11;
    slabGroup.add(forestTrail);

    // Stepped Concentric Green Terraces (Upper-Right Amphitheater!)
    const terraceGreenMat = new THREE.MeshStandardMaterial({ color: 0x5c8c3d, roughness: 0.88 });
    const stoneStepMat = new THREE.MeshStandardMaterial({ color: 0x868a82, roughness: 0.88 });
    for (let tIdx = 0; tIdx < 8; tIdx++) {
      const rOuter = 30 - tIdx * 2.8;
      const tierY = 0.55 + tIdx * 0.65;
      const tierGeo = new THREE.CylinderGeometry(rOuter, rOuter + 0.35, 0.55, 28, 1, false, 0, Math.PI * 0.85);
      const tier = new THREE.Mesh(tierGeo, terraceGreenMat);
      tier.position.set(74, tierY, -104);
      tier.rotation.y = -Math.PI * 0.42;
      tier.receiveShadow = true;
      slabGroup.add(tier);

      // Thin stone riser lip on each step
      const lipGeo = new THREE.CylinderGeometry(rOuter + 0.36, rOuter + 0.36, 0.18, 28, 1, true, 0, Math.PI * 0.85);
      const lip = new THREE.Mesh(lipGeo, stoneStepMat);
      lip.position.set(74, tierY - 0.15, -104);
      lip.rotation.y = -Math.PI * 0.42;
      slabGroup.add(lip);
    }

    // =========================================================
    // 3. ARCHITECTURAL BUILDINGS, BOATHOUSES, PIERS & SAILBOATS
    // =========================================================
    const interactables: THREE.Object3D[] = [];
    const hitboxProxyMap = new Map<string, THREE.Mesh>();
    const movableStaticMeshes = new Map<
      string,
      { mesh: THREE.Object3D; yOffset: number; phase?: number }
    >();

    const registerHitProxy = (
      ref: SelectedEntityRef,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      angle = 0,
    ) => {
      const proxy = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      proxy.position.set(x, y, z);
      proxy.rotation.y = angle;
      proxy.layers.set(1);
      proxy.userData.selectRef = ref;
      scene.add(proxy);
      interactables.push(proxy);
      if (ref?.type === 'hitbox') {
        hitboxProxyMap.set(ref.id, proxy);
      }
      return proxy;
    };

    // NMK 3-Wing Maritime Complex + Skybridges + Flagpoles
    const nmkWings = [
      { id: 'bldg_nmk_south', x: -36, z: -36, w: 64, d: 19, h: 14 },
      { id: 'bldg_nmk_mid', x: -34, z: -62, w: 66, d: 19, h: 15 },
      { id: 'bldg_nmk_north', x: -32, z: -88, w: 68, d: 19, h: 16 },
    ];
    for (const w of nmkWings) {
      const wing = buildModernAcademicWing({
        width: w.w,
        depth: w.d,
        height: w.h,
        wallTint: 0xd8dce2,
        roofTint: 0x3b424d,
        textures,
      });
      wing.position.set(w.x, 0, w.z);
      wing.rotation.y = -0.08;
      scene.add(wing);
      registerHitProxy({ type: 'hitbox', id: w.id }, w.x, w.h / 2, w.z, w.w, w.h, w.d, -0.08);
    }

    // Skybridges connecting NMK wings
    const bridgeMat = new THREE.MeshStandardMaterial({
      color: 0x8bb6d6,
      roughness: 0.22,
      metalness: 0.4,
    });
    for (const bz of [-49, -75]) {
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(10, 4.5, 10), bridgeMat);
      bridge.position.set(-22, 9.5, bz);
      bridge.castShadow = true;
      scene.add(bridge);
    }

    // Norwegian Flagpoles in front of NMK South Plaza
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.7, roughness: 0.3 });
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xba0c2f, roughness: 0.7, side: THREE.DoubleSide });
    const flagMeshes: { mesh: THREE.Mesh; phase: number }[] = [];
    for (let fi = 0; fi < 3; fi++) {
      const fx = [-26, -20, -14][fi];
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 11, 8), poleMat);
      pole.position.set(fx, 5.5, -20);
      scene.add(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.35), flagMat);
      flag.position.set(fx + 1.1, 10.1, -20);
      scene.add(flag);
      flagMeshes.push({ mesh: flag, phase: fi * 1.1 });
    }

    // Ankeret Main Rotunda Building
    const ankeret = buildAnkeretRotundaBuilding(textures, isSoftwareGl);
    ankeret.position.set(33, 0, 14);
    scene.add(ankeret);
    registerHitProxy({ type: 'hitbox', id: 'bldg_ankeret' }, 33, 7, 14, 46, 14, 42);

    const ankeretGlowMats: THREE.MeshStandardMaterial[] = [];
    ankeret.traverse((obj) => {
      const gm = (obj as THREE.Object3D).userData?.weatherGlowMat as THREE.MeshStandardMaterial | undefined;
      if (gm) ankeretGlowMats.push(gm);
    });

    // Lanternen 6-story Tower + Mechatronics/Nursing Lab Hall
    const lanternen = buildModernAcademicWing({
      width: 15,
      depth: 44,
      height: 21,
      wallTint: 0xe4e6ea,
      roofTint: 0x454c57,
      textures,
    });
    lanternen.position.set(28, 0, -48);
    scene.add(lanternen);
    registerHitProxy({ type: 'hitbox', id: 'bldg_lanternen_tower' }, 28, 10.5, -48, 15, 21, 44);

    const labHall = buildModernAcademicWing({
      width: 32,
      depth: 38,
      height: 9.5,
      wallTint: 0xd9dde2,
      roofTint: 0x4a515d,
      textures,
    });
    labHall.position.set(52, 0, -46);
    scene.add(labHall);
    registerHitProxy({ type: 'hitbox', id: 'bldg_lab_hall' }, 52, 4.8, -46, 32, 9.5, 38);

    // Teknologibygget (Lower-Right Wedge White Building)
    const wedge = buildModernAcademicWing({
      width: 36,
      depth: 26,
      height: 12.5,
      wallTint: 0xf1f3f5,
      roofTint: 0x3b424d,
      textures,
    });
    wedge.position.set(56, 0, 70);
    wedge.rotation.y = 0.06;
    scene.add(wedge);
    registerHitProxy({ type: 'hitbox', id: 'bldg_wedge_south' }, 56, 6.2, 70, 36, 12.5, 26, 0.06);

    // Sundebygget (Far-Right East Wing)
    const eastWing = buildModernAcademicWing({
      width: 20,
      depth: 68,
      height: 14,
      wallTint: 0xf2f4f7,
      roofTint: 0x3f4652,
      textures,
    });
    eastWing.position.set(98, 0, -48);
    scene.add(eastWing);
    registerHitProxy({ type: 'hitbox', id: 'bldg_east_wing' }, 98, 7, -48, 20, 14, 68);

    // Fogdegården Historic Norwegian Houses
    const historicSpecs = [
      { id: 'house_fogde_red', x: -42, z: 54, w: 14, d: 11, wh: 5.5, rh: 3.6, wc: 0xf4ecd8, rc: 0x9b4432, rot: -0.15 },
      { id: 'house_fogde_white', x: -22, z: 56, w: 15, d: 11, wh: 6.0, rh: 3.8, wc: 0xf5f5f2, rc: 0x373f4a, rot: 0.25 },
      { id: 'house_cottage_west', x: -41, z: 74, w: 9, d: 8, wh: 4.0, rh: 2.8, wc: 0xf7f7f3, rc: 0x373f4a, rot: -0.1 },
      { id: 'house_cottage_east', x: -25, z: 77, w: 8.4, d: 7.6, wh: 3.8, rh: 2.6, wc: 0xf7f7f3, rc: 0x373f4a, rot: -0.08 },
    ];
    for (const hs of historicSpecs) {
      const house = buildPitchedHouse({
        width: hs.w,
        depth: hs.d,
        wallHeight: hs.wh,
        roofHeight: hs.rh,
        wallColor: hs.wc,
        roofColor: hs.rc,
        textures,
        withChimney: true,
      });
      house.position.set(hs.x, 0, hs.z);
      house.rotation.y = hs.rot;
      scene.add(house);
      registerHitProxy({ type: 'hitbox', id: hs.id }, hs.x, (hs.wh + hs.rh) / 2, hs.z, hs.w, hs.wh + hs.rh, hs.d, hs.rot);
    }

    // Fjord Boathouses (Naustene), Wooden Piers & Bobbing Sailboats
    const naustSpecs = [
      { id: 'naust_1', x: -96, z: 14, wc: 0xdca03c, rc: 0x3a3d42 },
      { id: 'naust_2', x: -97, z: 27, wc: 0xdfa745, rc: 0x454950 },
      { id: 'naust_3', x: -99, z: 42, wc: 0xa64632, rc: 0x3b3e45 },
    ];
    const pierMat = new THREE.MeshStandardMaterial({ color: 0x8d6e4c, roughness: 0.9 });
    for (const ns of naustSpecs) {
      const naust = buildPitchedHouse({
        width: 9,
        depth: 6.4,
        wallHeight: 3.2,
        roofHeight: 2.4,
        wallColor: ns.wc,
        roofColor: ns.rc,
        textures,
      });
      naust.position.set(ns.x, -0.3, ns.z);
      naust.rotation.y = -0.1;
      scene.add(naust);
      registerHitProxy({ type: 'hitbox', id: ns.id }, ns.x, 2.5, ns.z, 10, 5.5, 7);

      // Wooden timber dock jutting into Borgundfjorden
      const pier = new THREE.Mesh(new THREE.BoxGeometry(11, 0.35, 2.2), pierMat);
      pier.position.set(ns.x - 8.5, -0.55, ns.z);
      pier.castShadow = true;
      pier.receiveShadow = true;
      scene.add(pier);
    }

    // Render Visible 3D Doorway Porticos, Steps & Lanterns at all Building/House/Boathouse Entrances!
    const entranceGlowMats: {
      doorGlassMat: THREE.MeshStandardMaterial;
      lanternMat: THREE.MeshStandardMaterial;
    }[] = [];
    for (const hb of simRef.current.hitboxes) {
      if (!hb.entrances || hb.entrances.length === 0) continue;
      const porticoStyle =
        hb.id === 'bldg_ankeret'
          ? 'ankeret'
          : hb.kind === 'house'
            ? 'historic'
            : hb.kind === 'boathouse'
              ? 'boathouse'
              : 'modern';
      for (const ent of hb.entrances) {
        const portico = buildEntrancePortico(porticoStyle);
        const gy = hb.kind === 'boathouse' ? -0.3 : getTerrainHeightAt(ent.x, ent.z);
        portico.group.position.set(ent.x, gy, ent.z);
        portico.group.rotation.y = ent.angle;
        scene.add(portico.group);
        entranceGlowMats.push({
          doorGlassMat: portico.doorGlassMat,
          lanternMat: portico.lanternMat,
        });
      }
    }

    const boatConfigs = [
      { id: 'boat_1', x: -111, z: 8, rot: 0.25, color: 0xf8fafc },
      { id: 'boat_2', x: -112, z: 24, rot: -0.15, color: 0xf1f5f9 },
      { id: 'boat_3', x: -115, z: 40, rot: 0.35, color: 0xe2e8f0 },
    ];
    const boatMeshes: { id: string; mesh: THREE.Group; baseY: number; phase: number }[] = [];
    for (let i = 0; i < boatConfigs.length; i++) {
      const bc = boatConfigs[i];
      const boat = buildSailboatModel(bc.color);
      boat.position.set(bc.x, -1.2, bc.z);
      boat.rotation.y = bc.rot;
      scene.add(boat);
      boatMeshes.push({ id: bc.id, mesh: boat, baseY: -1.2, phase: i * 1.9 });
      movableStaticMeshes.set(bc.id, { mesh: boat, yOffset: -1.2, phase: i * 1.9 });
      registerHitProxy({ type: 'hitbox', id: bc.id }, bc.x, 3, bc.z, 5, 8, 9);
    }

    // Outdoor Coffee Kiosk, Vending Machines, Bus Shelters & Cedar Benches
    const kioskGroup = new THREE.Group();
    const kioskBase = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 2.2, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x7c4d2b, roughness: 0.78 }),
    );
    kioskBase.position.y = 1.1;
    kioskGroup.add(kioskBase);
    const kioskAwning = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.3, 3.0),
      new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.65 }),
    );
    kioskAwning.position.y = 2.6;
    kioskGroup.add(kioskAwning);
    kioskGroup.position.set(20, 0, 40);
    scene.add(kioskGroup);
    movableStaticMeshes.set('plaza_ankeret_coffee', { mesh: kioskGroup, yOffset: 0 });
    registerHitProxy({ type: 'hitbox', id: 'plaza_ankeret_coffee' }, 20, 1.5, 40, 4.8, 3, 3.6);

    // Campus Wardrobe Tent (Klesteltet) at Ankeret South Plaza
    const wardrobeTent = buildWardrobeTentModel();
    wardrobeTent.position.set(42, 0, 42);
    scene.add(wardrobeTent);
    registerHitProxy({ type: 'hitbox', id: 'tent_wardrobe' }, 42, 1.8, 42, 5.6, 3.6, 4.4);

    // Instanced 1st-Person Street Detail Props (streetlamps, bistro tables, harbor bollards, timetable signs)
    const streetDetails = buildStreetDetailsGroup();
    scene.add(streetDetails);

    // 3 Interactable Campus Vending Machines
    const vendingSpots = [
      { id: 'vending_ankeret', x: 11, z: 37, ry: 0 },
      { id: 'vending_nmk', x: -8, z: -24, ry: 0 },
      { id: 'vending_wedge', x: 36, z: 66, ry: -Math.PI / 2 },
    ];
    for (const vm of vendingSpots) {
      const vmMesh = buildVendingMachineModel();
      vmMesh.position.set(vm.x, 0, vm.z);
      vmMesh.rotation.y = vm.ry;
      scene.add(vmMesh);
      movableStaticMeshes.set(vm.id, { mesh: vmMesh, yOffset: 0 });
      registerHitProxy({ type: 'hitbox', id: vm.id }, vm.x, 1.05, vm.z, 1.6, 2.2, 1.3, vm.ry);
    }

    // 3 Bus Stop Shelters
    const busStopSpots = [
      { id: 'stop_fjord', x: -74, z: 16, ry: Math.PI / 2 },
      { id: 'stop_ankeret', x: 4, z: 27, ry: -0.25 },
      { id: 'stop_nmk_north', x: -18, z: -104, ry: 0 },
    ];
    const shelterMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.6 });
    const shelterGlass = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.45,
      roughness: 0.15,
    });
    for (const bs of busStopSpots) {
      const sg = new THREE.Group();
      const roof = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.15, 1.6), shelterMat);
      roof.position.y = 2.55;
      sg.add(roof);
      const back = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.4, 0.12), shelterGlass);
      back.position.set(0, 1.25, -0.7);
      sg.add(back);
      sg.position.set(bs.x, 0, bs.z);
      sg.rotation.y = bs.ry;
      scene.add(sg);
      movableStaticMeshes.set(bs.id, { mesh: sg, yOffset: 0 });
      registerHitProxy({ type: 'hitbox', id: bs.id }, bs.x, 1.4, bs.z, 4, 3, 2.5);
    }

    // Cedar Benches
    const benchSpots = [
      { id: 'bench_plaza_1', x: 8, z: 36, ry: 0 },
      { id: 'bench_fjord_1', x: -88, z: 20, ry: Math.PI / 2 },
      { id: 'bench_fogde_1', x: -31, z: 65, ry: 0.2 },
    ];
    const benchWood = new THREE.MeshStandardMaterial({ color: 0xb47b44, roughness: 0.8 });
    for (const bn of benchSpots) {
      const bGroup = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.16, 0.65), benchWood);
      seat.position.y = 0.5;
      bGroup.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.45, 0.12), benchWood);
      back.position.set(0, 0.8, -0.26);
      bGroup.add(back);
      bGroup.position.set(bn.x, 0, bn.z);
      bGroup.rotation.y = bn.ry;
      scene.add(bGroup);
      movableStaticMeshes.set(bn.id, { mesh: bGroup, yOffset: 0 });
      registerHitProxy({ type: 'hitbox', id: bn.id }, bn.x, 0.6, bn.z, 2.6, 1.4, 1.4);
    }

    // Terraced Hill & Roundabout island (fixed landscape markers)
    registerHitProxy({ type: 'hitbox', id: 'terrace_amfi' }, 74, 4, -92, 26, 8, 22);
    registerHitProxy({ type: 'hitbox', id: 'roundabout_island' }, ROUNDABOUT_CENTER.x, 2, ROUNDABOUT_CENTER.z, 13, 5, 13);

    // =========================================================
    // 4. INSTANCED CAMPUS TREES (ALL MOVABLE!) & PARKED CARS
    // =========================================================
    const trunkGeo = new THREE.CylinderGeometry(0.26, 0.42, 3.2, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.92 });
    const leafGeo = new THREE.IcosahedronGeometry(2.35, 1);
    const leafSubGeo = new THREE.IcosahedronGeometry(1.75, 1);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 });
    const pineGeo = new THREE.ConeGeometry(2.2, 5.2, 7);
    const pineTopGeo = new THREE.ConeGeometry(1.5, 4.0, 7);
    const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 });

    const deciduousTrees = CAMPUS_TREES.filter((t) => !t.isPine);
    const pineTrees = CAMPUS_TREES.filter((t) => t.isPine);

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, CAMPUS_TREES.length);
    const leafInst = new THREE.InstancedMesh(leafGeo, leafMat, deciduousTrees.length);
    const leafSubInst = new THREE.InstancedMesh(leafSubGeo, leafMat, deciduousTrees.length);
    const pineInst = new THREE.InstancedMesh(pineGeo, pineMat, pineTrees.length);
    const pineTopInst = new THREE.InstancedMesh(pineTopGeo, pineMat, pineTrees.length);
    trunkInst.castShadow = !isSoftwareGl;
    leafInst.castShadow = !isSoftwareGl;
    leafSubInst.castShadow = !isSoftwareGl;
    pineInst.castShadow = !isSoftwareGl;

    const treeSlotLookup = new Map<
      string,
      { tree: (typeof CAMPUS_TREES)[number]; trunkIdx: number; subIdx: number }
    >();

    let dIdx = 0;
    let pIdx = 0;
    for (let i = 0; i < CAMPUS_TREES.length; i++) {
      const tr = CAMPUS_TREES[i];
      const baseY = tr.z < -92 ? ((-92 - tr.z) / 38) * 4.2 : 0;
      _scale.set(tr.scale, tr.scale, tr.scale);
      _quat.identity();
      _v3.set(tr.x, baseY + 1.6 * tr.scale, tr.z);
      _mat4.compose(_v3, _quat, _scale);
      trunkInst.setMatrixAt(i, _mat4);

      _color.set(tr.tint);
      if (tr.isPine) {
        treeSlotLookup.set(tr.id, { tree: tr, trunkIdx: i, subIdx: pIdx });
        _v3.set(tr.x, baseY + 4.0 * tr.scale, tr.z);
        _mat4.compose(_v3, _quat, _scale);
        pineInst.setMatrixAt(pIdx, _mat4);
        pineInst.setColorAt(pIdx, _color);

        _v3.set(tr.x, baseY + 6.4 * tr.scale, tr.z);
        _mat4.compose(_v3, _quat, _scale);
        pineTopInst.setMatrixAt(pIdx, _mat4);
        pineTopInst.setColorAt(pIdx, _color);
        pIdx++;
      } else {
        treeSlotLookup.set(tr.id, { tree: tr, trunkIdx: i, subIdx: dIdx });
        _v3.set(tr.x, baseY + 4.1 * tr.scale, tr.z);
        _mat4.compose(_v3, _quat, _scale);
        leafInst.setMatrixAt(dIdx, _mat4);
        leafInst.setColorAt(dIdx, _color);

        _v3.set(tr.x + 0.85 * tr.scale, baseY + 5.2 * tr.scale, tr.z - 0.65 * tr.scale);
        _mat4.compose(_v3, _quat, _scale);
        leafSubInst.setMatrixAt(dIdx, _mat4);
        leafSubInst.setColorAt(dIdx, _color);
        dIdx++;
      }

      registerHitProxy({ type: 'hitbox', id: tr.id }, tr.x, baseY + 3.5, tr.z, 3.2, 6.5, 3.2);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    leafInst.instanceMatrix.needsUpdate = true;
    leafSubInst.instanceMatrix.needsUpdate = true;
    pineInst.instanceMatrix.needsUpdate = true;
    pineTopInst.instanceMatrix.needsUpdate = true;
    if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
    if (leafSubInst.instanceColor) leafSubInst.instanceColor.needsUpdate = true;
    if (pineInst.instanceColor) pineInst.instanceColor.needsUpdate = true;
    if (pineTopInst.instanceColor) pineTopInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    leafInst.computeBoundingSphere();
    leafSubInst.computeBoundingSphere();
    pineInst.computeBoundingSphere();
    pineTopInst.computeBoundingSphere();
    scene.add(trunkInst, leafInst, leafSubInst, pineInst, pineTopInst);

    // Instanced Parked Cars (Multi-part: body + dark cabin glass, ALL MOVABLE!)
    const carBodyGeo = new THREE.BoxGeometry(4.1, 0.8, 1.8);
    const carCabinGeo = new THREE.BoxGeometry(2.1, 0.62, 1.5);
    const carBodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.3 });
    const carCabinMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.2, metalness: 0.4 });

    const parkedBodyInst = new THREE.InstancedMesh(carBodyGeo, carBodyMat, PARKED_CARS.length);
    const parkedCabinInst = new THREE.InstancedMesh(carCabinGeo, carCabinMat, PARKED_CARS.length);
    parkedBodyInst.castShadow = !isSoftwareGl;

    const parkedCarSlotLookup = new Map<
      string,
      { car: (typeof PARKED_CARS)[number]; idx: number }
    >();

    for (let i = 0; i < PARKED_CARS.length; i++) {
      const pc = PARKED_CARS[i];
      parkedCarSlotLookup.set(pc.id, { car: pc, idx: i });
      _euler.set(0, pc.angle, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);

      _v3.set(pc.x, 0.5, pc.z);
      _mat4.compose(_v3, _quat, _scale);
      parkedBodyInst.setMatrixAt(i, _mat4);
      _color.set(pc.color);
      parkedBodyInst.setColorAt(i, _color);

      _v3.set(pc.x, 1.15, pc.z);
      _mat4.compose(_v3, _quat, _scale);
      parkedCabinInst.setMatrixAt(i, _mat4);

      registerHitProxy({ type: 'hitbox', id: pc.id }, pc.x, 0.8, pc.z, 4.2, 1.6, 2.0, pc.angle);
    }
    parkedBodyInst.instanceMatrix.needsUpdate = true;
    parkedCabinInst.instanceMatrix.needsUpdate = true;
    if (parkedBodyInst.instanceColor) parkedBodyInst.instanceColor.needsUpdate = true;
    parkedBodyInst.computeBoundingSphere();
    parkedCabinInst.computeBoundingSphere();
    scene.add(parkedBodyInst, parkedCabinInst);

    const movedInstancedSet = new Set<string>();
    const movedDynamicMeshes = new Map<string, THREE.Group>();

    const syncMovedWorldObjects = () => {
      const s = simRef.current;

      // Sync static non-instanced props (kiosk, vending machines, bus shelters, benches, boats)
      for (const [id, entry] of movableStaticMeshes.entries()) {
        const hb = s.hitboxes.find((h) => h.id === id);
        if (!hb) continue;
        const gy = hb.kind === 'boat' ? entry.yOffset : getTerrainHeightAt(hb.x, hb.z) + entry.yOffset;
        if (entry.mesh.position.x !== hb.x || entry.mesh.position.z !== hb.z) {
          entry.mesh.position.x = hb.x;
          entry.mesh.position.z = hb.z;
          if (hb.kind !== 'boat') entry.mesh.position.y = gy;
        }
        const proxy = hitboxProxyMap.get(id);
        if (proxy) {
          proxy.position.x = hb.x;
          proxy.position.z = hb.z;
          if (hb.kind !== 'boat') proxy.position.y = gy + Math.max(0.6, hb.height * 0.5);
        }
      }

      // Convert any moved instanced tree/car into standalone movable mesh & hide original instance
      for (const id of Object.keys(s.movedEntities)) {
        const hb = s.hitboxes.find((h) => h.id === id);
        if (!hb) continue;

        if (!movedInstancedSet.has(id)) {
          const treeSlot = treeSlotLookup.get(id);
          if (treeSlot) {
            movedInstancedSet.add(id);
            _scale.set(0, 0, 0);
            _quat.identity();
            _v3.set(0, -100, 0);
            _mat4.compose(_v3, _quat, _scale);
            trunkInst.setMatrixAt(treeSlot.trunkIdx, _mat4);
            trunkInst.instanceMatrix.needsUpdate = true;
            if (treeSlot.tree.isPine) {
              pineInst.setMatrixAt(treeSlot.subIdx, _mat4);
              pineTopInst.setMatrixAt(treeSlot.subIdx, _mat4);
              pineInst.instanceMatrix.needsUpdate = true;
              pineTopInst.instanceMatrix.needsUpdate = true;
            } else {
              leafInst.setMatrixAt(treeSlot.subIdx, _mat4);
              leafSubInst.setMatrixAt(treeSlot.subIdx, _mat4);
              leafInst.instanceMatrix.needsUpdate = true;
              leafSubInst.instanceMatrix.needsUpdate = true;
            }
            const soloTree = buildSingleTreeMesh(
              treeSlot.tree.scale,
              treeSlot.tree.tint,
              Boolean(treeSlot.tree.isPine),
            );
            scene.add(soloTree);
            movedDynamicMeshes.set(id, soloTree);
          }

          const carSlot = parkedCarSlotLookup.get(id);
          if (carSlot) {
            movedInstancedSet.add(id);
            _scale.set(0, 0, 0);
            _quat.identity();
            _v3.set(0, -100, 0);
            _mat4.compose(_v3, _quat, _scale);
            parkedBodyInst.setMatrixAt(carSlot.idx, _mat4);
            parkedCabinInst.setMatrixAt(carSlot.idx, _mat4);
            parkedBodyInst.instanceMatrix.needsUpdate = true;
            parkedCabinInst.instanceMatrix.needsUpdate = true;
            const soloCar = buildSingleParkedCarMesh(carSlot.car.color);
            soloCar.rotation.y = carSlot.car.angle;
            scene.add(soloCar);
            movedDynamicMeshes.set(id, soloCar);
          }
        }

        const dyn = movedDynamicMeshes.get(id);
        if (dyn) {
          const gy = getTerrainHeightAt(hb.x, hb.z);
          dyn.position.set(hb.x, gy, hb.z);
        }
        const proxy = hitboxProxyMap.get(id);
        if (proxy) {
          const gy = getTerrainHeightAt(hb.x, hb.z);
          proxy.position.set(hb.x, gy + Math.max(0.8, hb.height * 0.5), hb.z);
        }
      }
    };

    // =========================================================
    // 5. DYNAMIC VEHICLES (3 x 30-SEAT BUSES + 10 MOVING CARS) & 52 CITIZENS
    // =========================================================
    const sim = simRef.current;

    const busVisuals = new Map<
      string,
      { group: THREE.Group; seatRiders: THREE.Group[]; doorsMesh: THREE.Mesh; hitProxy: THREE.Mesh }
    >();
    for (const bus of sim.buses) {
      const { group, seatRiders, doorsMesh } = buildFullScaleBusModel(
        new THREE.Color(bus.color).getHex(),
        isSoftwareGl,
      );
      scene.add(group);
      const hitProxy = registerHitProxy(
        { type: 'bus', id: bus.id },
        bus.x,
        1.6,
        bus.z,
        bus.length,
        3.2,
        bus.width,
        -bus.angle,
      );
      busVisuals.set(bus.id, { group, seatRiders, doorsMesh, hitProxy });
    }

    // Moving Cars (inspectable, player-drivable & dynamic for commandeered parked cars!)
    const movingCarVisuals = new Map<string, { group: THREE.Group; hitProxy: THREE.Mesh }>();
    const ensureMovingCarVisual = (mc: (typeof sim.cars)[number]) => {
      if (movingCarVisuals.has(mc.id)) return;
      const cg = new THREE.Group();
      const bMesh = new THREE.Mesh(
        carBodyGeo,
        new THREE.MeshStandardMaterial({ color: mc.color, roughness: 0.35, metalness: 0.35 }),
      );
      bMesh.position.y = 0.52;
      bMesh.castShadow = !isSoftwareGl;
      cg.add(bMesh);
      const cMesh = new THREE.Mesh(carCabinGeo, carCabinMat);
      cMesh.position.y = 1.15;
      cg.add(cMesh);
      scene.add(cg);
      const hitProxy = registerHitProxy(
        { type: 'car', id: mc.id },
        mc.x,
        0.9,
        mc.z,
        mc.length,
        1.8,
        mc.width,
        -mc.angle,
      );
      movingCarVisuals.set(mc.id, { group: cg, hitProxy });
    };
    for (const mc of sim.cars) {
      ensureMovingCarVisual(mc);
    }

    // 2 Campus Bicycles + Riders
    const bikeVisuals = new Map<
      string,
      { group: THREE.Group; frontWheel: THREE.Mesh; rearWheel: THREE.Mesh; hitProxy: THREE.Mesh }
    >();
    for (const bk of sim.bikes) {
      const { group, frontWheel, rearWheel } = buildBicycleModel(bk.color);
      scene.add(group);
      const hitProxy = registerHitProxy({ type: 'bike', id: bk.id }, bk.x, 1.0, bk.z, 2.0, 2.0, 1.2, -bk.angle);
      bikeVisuals.set(bk.id, { group, frontWheel, rearWheel, hitProxy });
    }

    // 36 Articulated Campus Citizens
    const npcVisuals = new Map<string, { rig: NpcRig; hitProxy: THREE.Mesh }>();
    for (const npc of sim.npcs) {
      const rig = buildNpcRig(npc.appearance, textures.shadowDisc);
      scene.add(rig.root);
      const hitProxy = registerHitProxy({ type: 'npc', id: npc.id }, npc.x, 1.0, npc.z, 1.2, 2.1, 1.2);
      npcVisuals.set(npc.id, { rig, hitProxy });
    }

    // Play Mode Human Players + Drop-Off Arrival Sedan Meshes (auto-rebuilds rig on outfit edit!)
    const playerVisuals = new Map<
      string,
      { rig: NpcRig; hitProxy: THREE.Mesh; arrivalCar: THREE.Group; appearanceKey: string }
    >();
    const syncPlayerVisuals = () => {
      const players = simRef.current.players;
      const activeIds = new Set(players.map((p) => p.playerId));

      for (const [pid, pv] of playerVisuals.entries()) {
        if (!activeIds.has(pid)) {
          scene.remove(pv.rig.root);
          scene.remove(pv.arrivalCar);
          scene.remove(pv.hitProxy);
          const idx = interactables.indexOf(pv.hitProxy);
          if (idx !== -1) interactables.splice(idx, 1);
          playerVisuals.delete(pid);
        }
      }

      for (const p of players) {
        const nextAppKey = JSON.stringify(p.appearance);
        const existingPv = playerVisuals.get(p.playerId);
        if (!existingPv) {
          const rig = buildNpcRig(p.appearance, textures.shadowDisc);
          rig.moodGroup.visible = false;
          scene.add(rig.root);
          const arrivalCar = buildSingleParkedCarMesh('#0284c7');
          arrivalCar.visible = false;
          scene.add(arrivalCar);
          const hitProxy = registerHitProxy({ type: 'player', id: p.playerId }, p.x, 1.0, p.z, 1.3, 2.2, 1.3);
          playerVisuals.set(p.playerId, { rig, hitProxy, arrivalCar, appearanceKey: nextAppKey });
        } else if (existingPv.appearanceKey !== nextAppKey) {
          scene.remove(existingPv.rig.root);
          const newRig = buildNpcRig(p.appearance, textures.shadowDisc);
          newRig.moodGroup.visible = false;
          newRig.root.position.copy(existingPv.rig.root.position);
          newRig.root.rotation.copy(existingPv.rig.root.rotation);
          scene.add(newRig.root);
          existingPv.rig = newRig;
          existingPv.appearanceKey = nextAppKey;
        }
      }
    };

    // Sync World Entity Deletions (Creator Mode Delete button + commandeered parked cars)
    const syncedDeletedSet = new Set<string>();
    const removeProxyFromInteractables = (proxy: THREE.Mesh | undefined) => {
      if (!proxy) return;
      proxy.position.set(0, -300, 0);
      const idx = interactables.indexOf(proxy);
      if (idx !== -1) interactables.splice(idx, 1);
    };

    const syncDeletedWorldObjects = () => {
      const delIds = simRef.current.deletedEntityIds;
      for (const id of delIds) {
        if (syncedDeletedSet.has(id)) continue;
        syncedDeletedSet.add(id);

        const staticEntry = movableStaticMeshes.get(id);
        if (staticEntry) {
          staticEntry.mesh.visible = false;
          movableStaticMeshes.delete(id);
          removeProxyFromInteractables(hitboxProxyMap.get(id));
        }

        const treeSlot = treeSlotLookup.get(id);
        if (treeSlot) {
          _scale.set(0, 0, 0);
          _quat.identity();
          _v3.set(0, -200, 0);
          _mat4.compose(_v3, _quat, _scale);
          trunkInst.setMatrixAt(treeSlot.trunkIdx, _mat4);
          trunkInst.instanceMatrix.needsUpdate = true;
          if (treeSlot.tree.isPine) {
            pineInst.setMatrixAt(treeSlot.subIdx, _mat4);
            pineTopInst.setMatrixAt(treeSlot.subIdx, _mat4);
            pineInst.instanceMatrix.needsUpdate = true;
            pineTopInst.instanceMatrix.needsUpdate = true;
          } else {
            leafInst.setMatrixAt(treeSlot.subIdx, _mat4);
            leafSubInst.setMatrixAt(treeSlot.subIdx, _mat4);
            leafInst.instanceMatrix.needsUpdate = true;
            leafSubInst.instanceMatrix.needsUpdate = true;
          }
          const solo = movedDynamicMeshes.get(id);
          if (solo) {
            scene.remove(solo);
            movedDynamicMeshes.delete(id);
          }
          removeProxyFromInteractables(hitboxProxyMap.get(id));
        }

        const carSlot = parkedCarSlotLookup.get(id);
        if (carSlot) {
          _scale.set(0, 0, 0);
          _quat.identity();
          _v3.set(0, -200, 0);
          _mat4.compose(_v3, _quat, _scale);
          parkedBodyInst.setMatrixAt(carSlot.idx, _mat4);
          parkedCabinInst.setMatrixAt(carSlot.idx, _mat4);
          parkedBodyInst.instanceMatrix.needsUpdate = true;
          parkedCabinInst.instanceMatrix.needsUpdate = true;
          const solo = movedDynamicMeshes.get(id);
          if (solo) {
            scene.remove(solo);
            movedDynamicMeshes.delete(id);
          }
          removeProxyFromInteractables(hitboxProxyMap.get(id));
        }

        const nv = npcVisuals.get(id);
        if (nv) {
          scene.remove(nv.rig.root);
          removeProxyFromInteractables(nv.hitProxy);
          npcVisuals.delete(id);
        }

        const bv = busVisuals.get(id);
        if (bv) {
          scene.remove(bv.group);
          removeProxyFromInteractables(bv.hitProxy);
          busVisuals.delete(id);
        }

        const cv = movingCarVisuals.get(id);
        if (cv) {
          scene.remove(cv.group);
          removeProxyFromInteractables(cv.hitProxy);
          movingCarVisuals.delete(id);
        }

        const bkv = bikeVisuals.get(id);
        if (bkv) {
          scene.remove(bkv.group);
          removeProxyFromInteractables(bkv.hitProxy);
          bikeVisuals.delete(id);
        }
      }
    };

    // =========================================================
    // 5B. USER-PLACED BUILD ITEMS & LIVE GHOST PREVIEW
    // =========================================================
    const builtGroup = new THREE.Group();
    scene.add(builtGroup);
    const builtMeshes = new Map<string, { mesh: THREE.Group; hitProxy: THREE.Mesh }>();

    const syncBuiltMeshes = () => {
      const items = simRef.current.builtItems;
      const activeIds = new Set(items.map((it) => it.id));

      for (const [id, entry] of builtMeshes.entries()) {
        if (!activeIds.has(id)) {
          builtGroup.remove(entry.mesh);
          scene.remove(entry.hitProxy);
          const idx = interactables.indexOf(entry.hitProxy);
          if (idx !== -1) interactables.splice(idx, 1);
          entry.hitProxy.geometry.dispose();
          (entry.hitProxy.material as THREE.Material).dispose();
          builtMeshes.delete(id);
        }
      }

      for (const item of items) {
        const y = getTerrainHeightAt(item.x, item.z);
        const existing = builtMeshes.get(item.id);
        if (existing) {
          existing.mesh.position.set(item.x, y, item.z);
          existing.mesh.rotation.y = item.rotation;
          const spec = BUILD_CATALOG_MAP[item.itemType] || BUILD_CATALOG_MAP.bench;
          existing.hitProxy.position.set(item.x, y + spec.height * 0.5, item.z);
          existing.hitProxy.rotation.y = item.rotation;
          continue;
        }
        const propMesh = buildPlacedPropMesh(item.itemType, textures);
        propMesh.position.set(item.x, y, item.z);
        propMesh.rotation.y = item.rotation;
        builtGroup.add(propMesh);

        const spec = BUILD_CATALOG_MAP[item.itemType] || BUILD_CATALOG_MAP.bench;
        const hitProxy = registerHitProxy(
          { type: 'hitbox', id: item.id },
          item.x,
          y + spec.height * 0.5,
          item.z,
          Math.max(2.0, spec.halfW * 2),
          Math.max(1.8, spec.height),
          Math.max(2.0, spec.halfD * 2),
          item.rotation,
        );
        builtMeshes.set(item.id, { mesh: propMesh, hitProxy });
      }
    };

    const ghostGroup = new THREE.Group();
    ghostGroup.visible = false;
    scene.add(ghostGroup);

    const ghostMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.58,
      roughness: 0.4,
      depthWrite: false,
    });
    const ghostRingMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    let currentGhostType: BuiltItemType | null = null;
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const groundHitVec = new THREE.Vector3();
    const groundRaycaster = new THREE.Raycaster();

    const rebuildGhostMesh = (tool: BuiltItemType | null) => {
      while (ghostGroup.children.length > 0) {
        ghostGroup.remove(ghostGroup.children[0]);
      }
      currentGhostType = tool;
      if (!tool) {
        ghostGroup.visible = false;
        return;
      }
      const preview = buildPlacedPropMesh(tool, textures);
      preview.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).material = ghostMat;
          (obj as THREE.Mesh).castShadow = false;
        }
      });
      ghostGroup.add(preview);

      const spec = BUILD_CATALOG_MAP[tool] || BUILD_CATALOG_MAP.bench;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(spec.radius, spec.radius + 0.4, 28),
        ghostRingMat,
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.08;
      ghostGroup.add(ring);
    };

    const updateGhostAtPointer = (clientX: number, clientY: number): { x: number; z: number; valid: boolean } | null => {
      const tool = buildToolRef.current;
      if (!tool) {
        ghostGroup.visible = false;
        return null;
      }
      if (tool !== currentGhostType) {
        rebuildGhostMesh(tool);
      }

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      groundRaycaster.setFromCamera(pointerNdc, camera);
      const hit = groundRaycaster.ray.intersectPlane(groundPlane, groundHitVec);
      if (!hit) {
        ghostGroup.visible = false;
        return null;
      }

      const gx = Math.round(hit.x * 2) / 2;
      const gz = Math.round(hit.z * 2) / 2;
      const valid = isValidBuildSpot(gx, gz, tool, simRef.current.hitboxes);

      ghostGroup.visible = true;
      ghostGroup.position.set(gx, getTerrainHeightAt(gx, gz), gz);
      ghostGroup.rotation.y = buildRotationRef.current;
      const tint = valid ? 0x22c55e : 0xef4444;
      ghostMat.color.setHex(tint);
      ghostRingMat.color.setHex(tint);
      return { x: gx, z: gz, valid };
    };

    // =========================================================
    // 5C. MINIMAL 3D SELECTION HIGHLIGHT (GROUND RING + SOFT TRANSLUCENT BOX)
    // =========================================================
    const selectionHighlightGroup = new THREE.Group();
    selectionHighlightGroup.visible = false;
    scene.add(selectionHighlightGroup);

    const selAuraMat = new THREE.MeshBasicMaterial({
      color: 0xffbd38,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
    });
    const selBoxAura = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), selAuraMat);
    const selWireMesh = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.42 }),
    );
    const selCylAura = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 28),
      selAuraMat,
    );
    const selRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.15, 36),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    selRingMesh.rotation.x = -Math.PI / 2;

    selectionHighlightGroup.add(selBoxAura, selWireMesh, selCylAura, selRingMesh);

    // Subtle expanding ground ring during Hold-to-Move press
    const holdChargeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.05, 28),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
      }),
    );
    holdChargeRing.rotation.x = -Math.PI / 2;
    holdChargeRing.visible = false;
    scene.add(holdChargeRing);

    // =========================================================
    // 6. CLICK, BUILD, 400MS HOLD-TO-MOVE & FPV LOOK CONTROLS
    // =========================================================
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let draggingRef: SelectedEntityRef = null;
    let dragOffsetX = 0;
    let dragOffsetZ = 0;
    let dragHasMoved = false;

    let pendingHold: {
      ref: SelectedEntityRef;
      startX: number;
      startY: number;
      startedAt: number;
      durationMs: number;
      timerId: number;
    } | null = null;

    // Smooth First-Person Camera Look State
    let fpvLookActive = false;
    let fpvLastX = 0;
    let fpvLastY = 0;
    let fpvYaw = 0;
    let fpvPitch = -0.06;

    const clearPendingHold = () => {
      if (pendingHold) {
        window.clearTimeout(pendingHold.timerId);
        pendingHold = null;
      }
      holdChargeRing.visible = false;
    };

    const projectPointerToGround = (clientX: number, clientY: number): THREE.Vector3 | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      groundRaycaster.setFromCamera(pointerNdc, camera);
      return groundRaycaster.ray.intersectPlane(groundPlane, groundHitVec);
    };

    const getEntityCurrentXZ = (ref: SelectedEntityRef): [number, number] | null => {
      if (!ref) return null;
      const s = simRef.current;
      if (ref.type === 'npc') {
        const n = s.npcs.find((x) => x.id === ref.id);
        return n ? [n.x, n.z] : null;
      }
      if (ref.type === 'bus') {
        const b = s.buses.find((x) => x.id === ref.id);
        return b ? [b.x, b.z] : null;
      }
      if (ref.type === 'car') {
        const c = s.cars.find((x) => x.id === ref.id);
        return c ? [c.x, c.z] : null;
      }
      if (ref.type === 'bike') {
        const bk = s.bikes.find((x) => x.id === ref.id);
        return bk ? [bk.x, bk.z] : null;
      }
      if (ref.type === 'player') {
        const p = s.players.find((x) => x.playerId === ref.id);
        return p ? [p.x, p.z] : null;
      }
      const hb = s.hitboxes.find((x) => x.id === ref.id);
      return hb ? [hb.x, hb.z] : null;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (fpvLookActive) {
        const dx = e.clientX - fpvLastX;
        const dy = e.clientY - fpvLastY;
        fpvLastX = e.clientX;
        fpvLastY = e.clientY;
        fpvYaw -= dx * 0.0045;
        fpvPitch = Math.max(-0.65, Math.min(0.65, fpvPitch - dy * 0.004));
        return;
      }

      if (pendingHold) {
        if (Math.hypot(e.clientX - pendingHold.startX, e.clientY - pendingHold.startY) > 6) {
          clearPendingHold();
        }
      }

      if (draggingRef) {
        const hit = projectPointerToGround(e.clientX, e.clientY);
        if (hit) {
          dragHasMoved = true;
          const nx = hit.x + dragOffsetX;
          const nz = hit.z + dragOffsetZ;
          moveWorldEntity(simRef.current, draggingRef, nx, nz);
          syncMovedWorldObjects();
          syncBuiltMeshes();
        }
        return;
      }

      if (buildToolRef.current) {
        updateGhostAtPointer(e.clientX, e.clientY);
      } else if (ghostGroup.visible) {
        ghostGroup.visible = false;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      draggingRef = null;
      dragHasMoved = false;
      clearPendingHold();

      const inFpvLook =
        isPlayingRef.current &&
        firstPersonRef.current &&
        ((playModeActiveRef.current && Boolean(localPlayerIdRef.current)) || Boolean(selectedRefMut.current));
      if (inFpvLook && e.button === 0) {
        fpvLookActive = true;
        fpvLastX = e.clientX;
        fpvLastY = e.clientY;
        return;
      }

      if (
        e.button !== 0 ||
        buildToolRef.current ||
        demolishModeRef.current ||
        playModeActiveRef.current ||
        !isPlayingRef.current
      ) {
        return;
      }

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length === 0) return;

      const hitRef = hits[0].object.userData.selectRef as SelectedEntityRef;
      if (!hitRef || !isEntityMovable(hitRef, simRef.current.hitboxes)) return;
      if (deletedEntityCheck(simRef.current, hitRef.id)) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const holdMs = moveModeRef.current ? 120 : 400;

      const curPos = getEntityCurrentXZ(hitRef);
      if (curPos) {
        holdChargeRing.position.set(curPos[0], getTerrainHeightAt(curPos[0], curPos[1]) + 0.14, curPos[1]);
        holdChargeRing.scale.setScalar(0.5);
        holdChargeRing.visible = true;
      }

      const timerId = window.setTimeout(() => {
        if (!pendingHold) return;
        const groundHit = projectPointerToGround(startX, startY);
        const pos = getEntityCurrentXZ(hitRef);
        clearPendingHold();
        if (!groundHit || !pos) return;
        draggingRef = hitRef;
        dragOffsetX = pos[0] - groundHit.x;
        dragOffsetZ = pos[1] - groundHit.z;
        controls.enabled = false;
        onSelectRef.current(hitRef);
      }, holdMs);

      pendingHold = {
        ref: hitRef,
        startX,
        startY,
        startedAt: performance.now(),
        durationMs: holdMs,
        timerId,
      };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (fpvLookActive) {
        fpvLookActive = false;
        return;
      }

      clearPendingHold();

      if (draggingRef) {
        const finishedRef = draggingRef;
        draggingRef = null;
        controls.enabled = true;
        if (dragHasMoved) {
          const hit = projectPointerToGround(e.clientX, e.clientY);
          const pos = hit
            ? [hit.x + dragOffsetX, hit.z + dragOffsetZ]
            : getEntityCurrentXZ(finishedRef);
          if (pos) {
            onMoveEntityRef.current(finishedRef, pos[0], pos[1]);
            syncMovedWorldObjects();
            syncBuiltMeshes();
          }
        }
        return;
      }

      const distMoved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (distMoved > 6) return; // ignore camera drags

      // In Play Mode, taps don't hijack camera selection away from player (optional quick inspect only when clicking other entities)
      if (!isPlayingRef.current) return;

      // 1. Build Placement Mode
      if (buildToolRef.current && !playModeActiveRef.current) {
        const spot = updateGhostAtPointer(e.clientX, e.clientY);
        if (spot && spot.valid) {
          onPlaceBuildItemRef.current(
            buildToolRef.current,
            spot.x,
            spot.z,
            buildRotationRef.current,
          );
          syncBuiltMeshes();
        }
        return;
      }

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(interactables, false);

      // 2. Demolish Placed Item Mode
      if (demolishModeRef.current && !playModeActiveRef.current) {
        for (const h of hits) {
          const ref = h.object.userData.selectRef as SelectedEntityRef;
          if (ref?.type === 'hitbox' && ref.id.startsWith('build_')) {
            onRemoveBuildItemRef.current(ref.id);
            syncBuiltMeshes();
            return;
          }
        }
        return;
      }

      // 3. Standard Entity Selection (skip in Play Mode so camera stays cleanly on player!)
      if (playModeActiveRef.current) return;

      for (const h of hits) {
        const ref = h.object.userData.selectRef as SelectedEntityRef;
        if (ref && !deletedEntityCheck(simRef.current, ref.id)) {
          onSelectRef.current(ref);
          return;
        }
      }
      onSelectRef.current(null);
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', clearPendingHold);

    // ResizeObserver for container-accurate responsiveness
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, entry.contentRect.width);
        const h = Math.max(1, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        controls.update();
        renderer.render(scene, camera);
      }
    });
    ro.observe(container);

    // WebGL Context Loss safety
    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // =========================================================
    // 7. ANIMATION & SIMULATION LOOP (SOFTWARE-WEBGL SAFE!)
    // =========================================================
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let hudSyncAccum = 0;
    let simAccum = 0;
    let flyoverAngle = 0;
    let appliedWeather: WeatherType | null = null;
    let shadowFrameCounter = 0;
    let lastDeletedSig = -1;
    let lastBuiltSig = '';
    let lastMovedSig = '';
    let lastPlayerSyncSig = '';
    let lastCarsCount = -1;
    let lastBubbleCandidateAt = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    // Sticky slot assignments + cached DOM child references (zero per-frame querySelector overhead)
    interface CachedBubbleDom {
      anim: HTMLElement | null;
      box: HTMLElement | null;
      speechTail: HTMLElement | null;
      thoughtTail: HTMLElement | null;
      thoughtDots: HTMLElement[];
      noEl: HTMLElement | null;
      enEl: HTMLElement | null;
      lastNo: string;
      lastEn: string;
      lastKind: string;
      lastReady: boolean;
      lastBg: string;
    }
    const bubbleSlotCache = new WeakMap<HTMLButtonElement, CachedBubbleDom>();
    const getBubbleCache = (el: HTMLButtonElement): CachedBubbleDom => {
      let c = bubbleSlotCache.get(el);
      if (!c) {
        const thoughtTail = el.querySelector('[data-tail="thought"]') as HTMLElement | null;
        c = {
          anim: el.querySelector('[data-b-anim]') as HTMLElement | null,
          box: el.querySelector('[data-b-box]') as HTMLElement | null,
          speechTail: el.querySelector('[data-tail="speech"]') as HTMLElement | null,
          thoughtTail,
          thoughtDots: thoughtTail ? Array.from(thoughtTail.querySelectorAll('span')) : [],
          noEl: el.querySelector('[data-b-no]') as HTMLElement | null,
          enEl: el.querySelector('[data-b-en]') as HTMLElement | null,
          lastNo: '',
          lastEn: '',
          lastKind: '',
          lastReady: false,
          lastBg: '',
        };
        bubbleSlotCache.set(el, c);
      }
      return c;
    };

    interface CachedPlayerDom {
      badge: HTMLElement | null;
      chatBox: HTMLElement | null;
      lastBadgeText: string;
      lastControlled: boolean | null;
      lastChat: string | null;
    }
    const playerDomCache = new WeakMap<HTMLButtonElement, CachedPlayerDom>();
    const getPlayerCache = (el: HTMLButtonElement): CachedPlayerDom => {
      let c = playerDomCache.get(el);
      if (!c) {
        c = {
          badge: el.querySelector('[data-p-badge]') as HTMLElement | null,
          chatBox: el.querySelector('[data-p-chat]') as HTMLElement | null,
          lastBadgeText: '',
          lastControlled: null,
          lastChat: null,
        };
        playerDomCache.set(el, c);
      }
      return c;
    };

    const bubbleSlotNpcIds: (string | null)[] = Array(MAX_THOUGHT_SPEECH_BUBBLES).fill(null);
    const bubbleAppearAtMs: number[] = Array(MAX_THOUGHT_SPEECH_BUBBLES).fill(0);
    const bubbleMinHoldUntilMs: number[] = Array(MAX_THOUGHT_SPEECH_BUBBLES).fill(0);
    let wasZoomedIn = false;
    let zoomInStartMs = 0;

    const popSlotOut = (el: HTMLButtonElement | null) => {
      if (!el) return;
      el.style.pointerEvents = 'none';
      const c = getBubbleCache(el);
      if (c.anim && (c.lastReady || c.anim.style.opacity !== '0')) {
        c.lastReady = false;
        c.anim.style.opacity = '0';
        c.anim.style.transform = 'translateY(12px) scale(0.55)';
      }
    };

    const syncBubbleOverlays = (camDist: number, w: number, h: number) => {
      const s = simRef.current;
      const sel = selectedRefMut.current;
      const theme = themeTokensRef.current;
      const nowMs = performance.now();
      const inFpv = firstPersonRef.current && Boolean(sel);
      const zoomedIn = isPlayingRef.current && (inFpv || camDist < 108);

      if (!zoomedIn) {
        wasZoomedIn = false;
        for (let slot = 0; slot < MAX_THOUGHT_SPEECH_BUBBLES; slot++) {
          bubbleSlotNpcIds[slot] = null;
          bubbleAppearAtMs[slot] = 0;
          bubbleMinHoldUntilMs[slot] = 0;
          popSlotOut(bubbleDomRefs.current[slot]);
        }
        return;
      }

      if (!wasZoomedIn) {
        wasZoomedIn = true;
        zoomInStartMs = nowMs;
      }

      const runSelectionPass = nowMs - lastBubbleCandidateAt >= 95;
      if (runSelectionPass) {
        lastBubbleCandidateAt = nowMs;

        // Score nearby outdoor NPCs (skip hidden/indoors/self in FPV)
        const candidates: { npc: (typeof s.npcs)[number]; priority: number }[] = [];
        for (let i = 0; i < s.npcs.length; i++) {
          const npc = s.npcs[i];
          if (
            npc.state === 'riding_bus' ||
            npc.state === 'inside_building' ||
            npc.state === 'driving_car'
          ) {
            continue;
          }
          const isSel = sel?.type === 'npc' && sel.id === npc.id;
          if (inFpv && isSel) continue;
          const isSpeaking = Boolean(npc.speechNo && npc.speechTimer > 0);
          const dTarget = Math.hypot(npc.x - controls.target.x, npc.z - controls.target.z);
          if (!isSel && dTarget > 54) continue;

          const priority = (isSel ? 1000 : 0) + (isSpeaking ? 350 : 0) - dTarget;
          candidates.push({ npc, priority });
        }
        candidates.sort((a, b) => b.priority - a.priority);

        const placedBoxes: { cx: number; cy: number; hw: number; hh: number }[] = [];
        const overlapsAny = (cx: number, cy: number, hw: number, hh: number) =>
          placedBoxes.some(
            (b) => Math.abs(cx - b.cx) < hw + b.hw && Math.abs(cy - b.cy) < hh + b.hh,
          );

        const projectNpcBubble = (npc: (typeof s.npcs)[number]) => {
          _v3.set(npc.x, 2.85 * npc.appearance.heightScale, npc.z);
          _v3.project(camera);
          if (_v3.z < -1 || _v3.z > 1 || Math.abs(_v3.x) > 0.94 || Math.abs(_v3.y) > 0.94) {
            return null;
          }
          const sx = ((_v3.x + 1) * 0.5) * w;
          const sy = ((-_v3.y + 1) * 0.5) * h;
          if (sy < 95 || sy > h - 85 || sx < 90 || sx > w - 90) return null;
          return { sx, sy };
        };

        const assignedIds: (string | null)[] = Array(MAX_THOUGHT_SPEECH_BUBBLES).fill(null);
        const usedBubbleNpcs = new Set<string>();

        for (let slot = 0; slot < MAX_THOUGHT_SPEECH_BUBBLES; slot++) {
          const prevId = bubbleSlotNpcIds[slot];
          if (!prevId) continue;
          const npc = s.npcs.find((n) => n.id === prevId);
          if (
            !npc ||
            npc.state === 'riding_bus' ||
            npc.state === 'inside_building' ||
            npc.state === 'driving_car' ||
            (inFpv && sel?.type === 'npc' && sel.id === npc.id)
          ) {
            continue;
          }
          const projected = projectNpcBubble(npc);
          if (!projected) continue;
          const withinHold = nowMs < bubbleMinHoldUntilMs[slot];
          const stillCandidate = candidates.some((c) => c.npc.id === prevId);
          if (withinHold || stillCandidate) {
            placedBoxes.push({ cx: projected.sx, cy: projected.sy - 36, hw: 94, hh: 34 });
            assignedIds[slot] = prevId;
            usedBubbleNpcs.add(prevId);
          }
        }

        for (let i = 0; i < candidates.length; i++) {
          const { npc } = candidates[i];
          if (usedBubbleNpcs.has(npc.id)) continue;
          const freeIdx = assignedIds.findIndex((x) => x === null);
          if (freeIdx === -1) break;
          const projected = projectNpcBubble(npc);
          if (!projected) continue;
          const hw = 96;
          const hh = 34;
          const cy = projected.sy - hh;
          if (overlapsAny(projected.sx, cy, hw, hh)) continue;
          placedBoxes.push({ cx: projected.sx, cy, hw, hh });
          assignedIds[freeIdx] = npc.id;
          usedBubbleNpcs.add(npc.id);
        }

        for (let slot = 0; slot < MAX_THOUGHT_SPEECH_BUBBLES; slot++) {
          const nextId = assignedIds[slot];
          if (!nextId) {
            bubbleSlotNpcIds[slot] = null;
            bubbleAppearAtMs[slot] = 0;
            bubbleMinHoldUntilMs[slot] = 0;
          } else if (bubbleSlotNpcIds[slot] !== nextId) {
            bubbleSlotNpcIds[slot] = nextId;
            bubbleAppearAtMs[slot] = Math.max(nowMs, zoomInStartMs + slot * 140);
            bubbleMinHoldUntilMs[slot] = bubbleAppearAtMs[slot] + 4500;
          }
        }
      }

      for (let slot = 0; slot < MAX_THOUGHT_SPEECH_BUBBLES; slot++) {
        const el = bubbleDomRefs.current[slot];
        const npcId = bubbleSlotNpcIds[slot];
        const npc = npcId ? s.npcs.find((n) => n.id === npcId) : undefined;
        if (!npc || !el) {
          popSlotOut(el);
          continue;
        }
        _v3.set(npc.x, 2.85 * npc.appearance.heightScale, npc.z);
        _v3.project(camera);
        if (_v3.z < -1 || _v3.z > 1 || Math.abs(_v3.x) > 0.94 || Math.abs(_v3.y) > 0.94) {
          popSlotOut(el);
          continue;
        }
        const sx = ((_v3.x + 1) * 0.5) * w;
        const sy = ((-_v3.y + 1) * 0.5) * h;
        const isSpeech = Boolean(npc.speechNo && npc.speechTimer > 0);
        const readyToPop = nowMs >= bubbleAppearAtMs[slot];

        const mainNo = isSpeech ? npc.speechNo! : npc.thoughtNo;
        const subEn = isSpeech ? npc.speechEn! : npc.thoughtEn;

        el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -100%)`;
        el.dataset.npcId = npc.id;
        const kind = isSpeech ? 'speech' : 'thought';
        const c = getBubbleCache(el);

        if (c.lastReady !== readyToPop) {
          c.lastReady = readyToPop;
          el.style.pointerEvents = readyToPop ? 'auto' : 'none';
          if (c.anim) {
            c.anim.style.opacity = readyToPop ? '1' : '0';
            c.anim.style.transform = readyToPop ? 'translateY(0px) scale(1)' : 'translateY(12px) scale(0.55)';
          }
        }

        const bubbleBg = isSpeech ? theme.bubbleSpeechBg : theme.bubbleThoughtBg;
        if (c.lastKind !== kind || c.lastBg !== bubbleBg) {
          c.lastKind = kind;
          c.lastBg = bubbleBg;
          el.dataset.kind = kind;
          if (c.box) {
            c.box.style.backgroundColor = bubbleBg;
            c.box.style.borderColor = theme.bubbleBorder;
            c.box.style.boxShadow = theme.bubbleShadow;
            c.box.style.borderRadius = isSpeech ? '14px' : '22px';
          }
          if (c.speechTail) {
            c.speechTail.style.display = isSpeech ? 'block' : 'none';
            c.speechTail.style.backgroundColor = bubbleBg;
            c.speechTail.style.borderColor = theme.bubbleBorder;
          }
          if (c.thoughtTail) {
            c.thoughtTail.style.display = isSpeech ? 'none' : 'flex';
            for (const dot of c.thoughtDots) {
              dot.style.backgroundColor = bubbleBg;
              dot.style.borderColor = theme.bubbleBorder;
            }
          }
        }

        if (c.lastNo !== mainNo) {
          c.lastNo = mainNo;
          el.setAttribute('aria-label', isSpeech ? `Speech: ${mainNo}` : `Thought: ${mainNo}`);
          if (c.noEl) {
            c.noEl.textContent = mainNo;
            c.noEl.style.color = theme.bubbleInk;
          }
        }
        if (c.lastEn !== subEn) {
          c.lastEn = subEn;
          if (c.enEl) {
            c.enEl.textContent = subEn;
            c.enEl.style.color = theme.bubbleSubInk;
          }
        }
      }
    };

    let savedIsoCam: {
      pos: THREE.Vector3;
      target: THREE.Vector3;
    } | null = null;
    let wasPlayMode = false;
    let lastFpvSubjectKey = '';

    const syncPlayerOverlays = (camDist: number, w: number, h: number) => {
      const s = simRef.current;
      const pidLocal = localPlayerIdRef.current;
      const inFpv =
        isPlayingRef.current &&
        firstPersonRef.current &&
        ((playModeActiveRef.current && Boolean(pidLocal)) || Boolean(selectedRefMut.current));

      const visiblePlayers = isPlayingRef.current
        ? s.players.filter((p) => {
            if (inFpv && playModeActiveRef.current && p.playerId === pidLocal) return false;
            if (!p.isHumanControlled && camDist > 115) return false;
            return true;
          })
        : [];

      for (let i = 0; i < MAX_PLAYER_OVERLAYS; i++) {
        const el = playerDomRefs.current[i];
        const p = visiblePlayers[i];
        if (!el || !p) {
          if (el && el.style.opacity !== '0') {
            el.style.opacity = '0';
            el.style.pointerEvents = 'none';
          }
          continue;
        }

        const heightY =
          p.activity === 'arriving_car' || p.activity === 'driving_car'
            ? 2.4
            : p.activity === 'riding_bus'
              ? 3.7
              : ((p.isHumanControlled ? 3.25 : 2.6) * p.appearance.heightScale) + (p.jumpY || 0);

        _v3.set(p.x, heightY, p.z);
        _v3.project(camera);
        if (_v3.z < -1 || _v3.z > 1 || Math.abs(_v3.x) > 0.96 || Math.abs(_v3.y) > 0.96) {
          if (el.style.opacity !== '0') {
            el.style.opacity = '0';
            el.style.pointerEvents = 'none';
          }
          continue;
        }
        const sx = ((_v3.x + 1) * 0.5) * w;
        const sy = ((-_v3.y + 1) * 0.5) * h;

        if (el.style.opacity !== '1') el.style.opacity = '1';
        el.style.pointerEvents = playModeActiveRef.current ? 'none' : 'auto';
        el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -100%)`;
        el.dataset.playerId = p.playerId;

        const c = getPlayerCache(el);
        const badgeText = p.isHumanControlled ? `★ ${p.name}` : `${p.name} (AI)`;
        if (c.badge && (c.lastBadgeText !== badgeText || c.lastControlled !== p.isHumanControlled)) {
          c.lastBadgeText = badgeText;
          c.lastControlled = p.isHumanControlled;
          c.badge.textContent = badgeText;
          c.badge.style.backgroundColor = p.isHumanControlled
            ? 'rgba(8, 145, 178, 0.92)'
            : 'rgba(65, 58, 49, 0.82)';
          c.badge.style.borderColor = p.isHumanControlled
            ? '#fde047'
            : 'rgba(255,255,255,0.28)';
        }
        const nextChat = p.chatMessage || null;
        if (c.chatBox && c.lastChat !== nextChat) {
          c.lastChat = nextChat;
          if (nextChat) {
            c.chatBox.style.display = 'block';
            c.chatBox.textContent = nextChat;
          } else {
            c.chatBox.style.display = 'none';
          }
        }
      }
    };

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.008), 0.05);

      const s = simRef.current;

      // Dirty-gate static/world mesh synchronizers for maximum desktop FPS
      if (lastDeletedSig !== s.deletedEntityIds.length) {
        lastDeletedSig = s.deletedEntityIds.length;
        syncDeletedWorldObjects();
      }
      const builtSig = `${s.builtItems.length}:${s.builtItems.map((b) => `${b.id}@${Math.round(b.x)},${Math.round(b.z)},${b.rotation.toFixed(1)}`).join('|')}`;
      let builtChanged = false;
      if (lastBuiltSig !== builtSig) {
        lastBuiltSig = builtSig;
        builtChanged = true;
        syncBuiltMeshes();
      }
      const movedEntries = Object.entries(s.movedEntities);
      const movedSig = `${movedEntries.length}:${movedEntries.map(([k, v]) => `${k}=${Math.round(v.x)},${Math.round(v.z)}`).join('|')}`;
      if (lastMovedSig !== movedSig) {
        lastMovedSig = movedSig;
        syncMovedWorldObjects();
      }
      const playerSyncSig = s.players.map((p) => `${p.playerId}:${p.appearance.jacketColor}:${p.appearance.pantsColor}:${p.appearance.accentColor}:${p.appearance.fashionStyle}:${p.appearance.hairStyle}:${p.appearance.hasBackpack}:${p.appearance.hasBeanie}:${p.appearance.hasScarf}:${p.appearance.hasSkirt}`).join('|');
      if (lastPlayerSyncSig !== playerSyncSig) {
        lastPlayerSyncSig = playerSyncSig;
        syncPlayerVisuals();
      }
      if (lastCarsCount !== s.cars.length) {
        lastCarsCount = s.cars.length;
        for (const mc of s.cars) {
          if (!movingCarVisuals.has(mc.id) && !deletedEntityCheck(s, mc.id)) {
            ensureMovingCarVisual(mc);
          }
        }
      }

      if (!buildToolRef.current && ghostGroup.visible) {
        ghostGroup.visible = false;
      } else if (ghostGroup.visible) {
        ghostGroup.rotation.y = buildRotationRef.current;
      }

      // Animate expanding hold-to-move halo ring if waiting on long-press
      if (pendingHold) {
        const frac = Math.min(1, (now - pendingHold.startedAt) / pendingHold.durationMs);
        holdChargeRing.scale.setScalar(0.55 + frac * 0.95);
      }

      // Compute camera-relative world movement vector for active Play Mode user
      const rawIn = playerInputRef.current;
      camera.getWorldDirection(_camDir);
      _camDir.y = 0;
      if (_camDir.lengthSq() < 1e-4) _camDir.set(0, 0, -1);
      else _camDir.normalize();
      const fwdX = _camDir.x;
      const fwdZ = _camDir.z;
      const rightX = -fwdZ;
      const rightZ = fwdX;
      const worldPlayerInput: PlayerControlInput = {
        moveX: rightX * rawIn.moveX + fwdX * rawIn.moveZ,
        moveZ: rightZ * rawIn.moveX + fwdZ * rawIn.moveZ,
        sprint: rawIn.sprint,
        jump: Boolean(rawIn.jump),
      };

      // Advance simulation continuously on fixed 0.05s steps for deterministic MMORPG sync
      const activeScale = isPlayingRef.current ? timeScaleRef.current : 0.75;
      simAccum += dt;
      let simSteps = 0;
      while (simAccum >= 0.05 && simSteps < 4) {
        stepSimulation(s, 0.05, activeScale);
        if (s.players.length > 0) {
          const humanStepDt =
            playModeActiveRef.current && activeScale === 0
              ? 0.05
              : 0.05 * Math.min(1.6, Math.max(0.5, activeScale || 0.75));
          stepHumanPlayers(s, humanStepDt, localPlayerIdRef.current, worldPlayerInput);
        }
        simAccum -= 0.05;
        simSteps++;
      }

      const elapsedSec = now * 0.001;

      // Update Sky Dome, Sun/Moon, Clouds & Polished Weather Environment FX on change
      const atmo = WEATHER_ATMOSPHERE[s.weather] || WEATHER_ATMOSPHERE.sun;
      if (appliedWeather !== s.weather) {
        appliedWeather = s.weather;
        drawSkyGradient(atmo);
        (scene.background as THREE.Color).setHex(atmo.fogHex);
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.setHex(atmo.fogHex);
          scene.fog.density = atmo.fogDensity;
        }
        sunLight.color.setHex(atmo.sunColor);
        sunLight.intensity = atmo.sunIntensity;
        sunLight.position.set(atmo.sunPos[0], atmo.sunPos[1], atmo.sunPos[2]);
        hemiLight.color.setHex(atmo.hemiSky);
        hemiLight.groundColor.setHex(atmo.hemiGround);
        hemiLight.intensity = atmo.hemiIntensity;
        rimLight.color.setHex(atmo.rimColor);
        rimLight.intensity = atmo.rimIntensity;
        cloudMat.color.setHex(atmo.cloudColor);
        cloudMat.emissive.setHex(atmo.cloudEmissive);
        sunDiscMat.color.setHex(atmo.sunDiscHex);
        sunDisc.visible = atmo.showSun;
        sunHalo.visible = atmo.showSun;
        moonGroup.visible = atmo.showMoon;
        auroraGroup.visible = s.weather === 'aurora';
        rainLines.visible = s.weather === 'rain';
        snowPoints.visible = s.weather === 'snow';
        breezePoints.visible = s.weather === 'breeze';
        mistGroup.visible = s.weather === 'overcast';
        renderer.toneMappingExposure = atmo.exposure;

        // Material environmental responses across terrain, asphalt, water, and building porticos!
        if (s.weather === 'rain') {
          roadMat.roughness = 0.16;
          roadMat.metalness = 0.28;
        } else {
          roadMat.roughness = 0.85;
          roadMat.metalness = 0.0;
        }

        if (s.weather === 'snow') {
          grassMat.color.setHex(0xe8f3fb);
          terraceGreenMat.color.setHex(0xc4dfd6);
        } else if (s.weather === 'golden') {
          grassMat.color.setHex(0xffe6cc);
          terraceGreenMat.color.setHex(0x739c48);
        } else if (s.weather === 'aurora') {
          grassMat.color.setHex(0x9ab7cc);
          terraceGreenMat.color.setHex(0x4a7552);
        } else {
          grassMat.color.setHex(0xffffff);
          terraceGreenMat.color.setHex(0x5c8c3d);
        }

        waterMat.bumpScale = s.weather === 'breeze' ? 0.14 : s.weather === 'rain' ? 0.11 : 0.08;
        waterMat.color.setHex(
          s.weather === 'aurora' ? 0x0b4a62 : s.weather === 'golden' ? 0x20708e : 0x136f8a,
        );

        const isCozyGlow = s.weather === 'aurora' || s.weather === 'snow' || s.weather === 'rain';
        const lanternIntensity = s.weather === 'aurora' ? 1.65 : isCozyGlow ? 1.05 : 0.3;
        const doorGlowIntensity = s.weather === 'aurora' ? 0.85 : isCozyGlow ? 0.52 : 0.1;
        for (const gm of entranceGlowMats) {
          gm.lanternMat.emissiveIntensity = lanternIntensity;
          gm.doorGlassMat.emissiveIntensity = doorGlowIntensity;
        }
        for (const agm of ankeretGlowMats) {
          agm.emissiveIntensity = s.weather === 'aurora' ? 0.72 : isCozyGlow ? 0.32 : 0.05;
        }
      }

      celestialGroup.position.set(
        atmo.sunVisPos[0],
        atmo.sunVisPos[1] + Math.sin(elapsedSec * 0.45) * 0.6,
        atmo.sunVisPos[2],
      );
      if (sunHalo.visible) {
        const pulse = 1 + Math.sin(elapsedSec * 1.4) * 0.05;
        sunHalo.scale.setScalar(pulse);
      }

      // Drift fluffy 3D clouds smoothly across the sky
      for (const ce of cloudEntries) {
        ce.group.position.x -= dt * ce.speed * (s.weather === 'breeze' ? 2.1 : 1.0);
        if (ce.group.position.x < -195) {
          ce.group.position.x = 215;
        }
        ce.group.position.y = ce.baseY + Math.sin(elapsedSec * 0.45 + ce.phase) * 0.7;
      }

      // Animate flags in breeze/rain
      const windAmp = s.weather === 'breeze' ? 0.34 : s.weather === 'rain' ? 0.22 : 0.07;
      const windFreq = s.weather === 'breeze' ? 5.6 : 2.5;
      for (const fm of flagMeshes) {
        fm.mesh.rotation.y = Math.sin(elapsedSec * windFreq + fm.phase) * windAmp;
      }

      // Animate Coastal Mist bands when Mist weather active
      if (mistGroup.visible) {
        for (const mp of mistPlanes) {
          mp.mesh.position.x = mp.baseX + Math.sin(elapsedSec * 0.22 * mp.speed + mp.phase) * 18;
          mp.mesh.position.y = mp.baseY + Math.cos(elapsedSec * 0.3 + mp.phase) * 0.8;
        }
      }

      // Animate Northern Lights ribbons during Aurora weather
      if (auroraGroup.visible) {
        for (const ab of auroraBands) {
          const pos = ab.geo.attributes.position;
          for (let vi = 0; vi < pos.count; vi++) {
            const bx = ab.basePos[vi * 3];
            const by = ab.basePos[vi * 3 + 1];
            const waveZ = Math.sin(bx * 0.045 + elapsedSec * 1.1 + ab.phase) * 14;
            const waveY = Math.cos(bx * 0.03 + elapsedSec * 0.8 + ab.phase) * 3.5;
            pos.setY(vi, by + waveY);
            pos.setZ(vi, waveZ);
          }
          pos.needsUpdate = true;
        }
      }

      // Animate Weather Particles & Rain Puddle Ripples centered around camera focus
      const focusX = controls.target.x;
      const focusZ = controls.target.z;
      if (rainLines.visible) {
        const arr = rainGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < rainCount; i++) {
          rainOffsets[i * 3 + 1] -= dt * 42;
          rainOffsets[i * 3] -= dt * 5;
          if (rainOffsets[i * 3 + 1] < 0) {
            rainOffsets[i * 3 + 1] += 60;
            rainOffsets[i * 3] = (((i * 73) % 1000) / 1000 - 0.5) * 180;
          }
          const rx = focusX + rainOffsets[i * 3];
          const ry = rainOffsets[i * 3 + 1];
          const rz = focusZ + rainOffsets[i * 3 + 2];
          arr[i * 6] = rx;
          arr[i * 6 + 1] = ry;
          arr[i * 6 + 2] = rz;
          arr[i * 6 + 3] = rx - 0.35;
          arr[i * 6 + 4] = ry + 2.4;
          arr[i * 6 + 5] = rz;
        }
        rainGeo.attributes.position.needsUpdate = true;

        for (let i = 0; i < rainRipplePool.length; i++) {
          const rp = rainRipplePool[i];
          rp.age += dt;
          if (rp.age >= rp.life) {
            rp.age = 0;
            rp.rx = focusX + ((((i * 97 + s.tickCount * 13) % 100) / 100) - 0.5) * 85;
            rp.rz = focusZ + ((((i * 61 + s.tickCount * 17) % 100) / 100) - 0.5) * 85;
          }
          const t = rp.age / rp.life;
          rp.mesh.visible = true;
          rp.mesh.position.set(rp.rx, getTerrainHeightAt(rp.rx, rp.rz) + 0.12, rp.rz);
          rp.mesh.scale.setScalar(0.6 + t * 3.8);
          rp.mat.opacity = (1 - t) * 0.45;
        }
      } else if (rainRipplePool[0].mesh.visible) {
        for (const rp of rainRipplePool) rp.mesh.visible = false;
      }

      if (snowPoints.visible) {
        const arr = snowGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < snowCount; i++) {
          snowOffsets[i * 3 + 1] -= dt * 6.5;
          if (snowOffsets[i * 3 + 1] < 0) snowOffsets[i * 3 + 1] += 58;
          arr[i * 3] = focusX + snowOffsets[i * 3] + Math.sin(elapsedSec * 1.4 + i) * 1.8;
          arr[i * 3 + 1] = snowOffsets[i * 3 + 1];
          arr[i * 3 + 2] = focusZ + snowOffsets[i * 3 + 2] + Math.cos(elapsedSec * 1.1 + i) * 1.4;
        }
        snowGeo.attributes.position.needsUpdate = true;
      }

      if (breezePoints.visible) {
        const arr = breezeGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < breezeCount; i++) {
          breezeOffsets[i * 3] += dt * 11;
          if (breezeOffsets[i * 3] > 95) breezeOffsets[i * 3] = -95;
          arr[i * 3] = focusX + breezeOffsets[i * 3];
          arr[i * 3 + 1] = breezeOffsets[i * 3 + 1] + Math.sin(elapsedSec * 2.2 + i) * 0.9;
          arr[i * 3 + 2] = focusZ + breezeOffsets[i * 3 + 2] + Math.cos(elapsedSec * 1.6 + i) * 1.5;
        }
        breezeGeo.attributes.position.needsUpdate = true;
      }

      // Gently animate fjord sailboats & water ripples
      const waterSpeedMult = s.weather === 'breeze' ? 2.4 : s.weather === 'rain' ? 1.5 : 1.0;
      textures.waterBump.offset.x = (elapsedSec * 0.015 * waterSpeedMult) % 1;
      textures.waterBump.offset.y = (elapsedSec * 0.01 * waterSpeedMult) % 1;
      for (const bm of boatMeshes) {
        if (deletedEntityCheck(s, bm.id)) continue;
        bm.mesh.position.y = bm.baseY + Math.sin(elapsedSec * 1.4 + bm.phase) * 0.14;
        bm.mesh.rotation.z = Math.sin(elapsedSec * 1.1 + bm.phase) * (s.weather === 'breeze' ? 0.055 : 0.035);
      }

      // Sync 30-seat Buses to Three.js meshes (counting NPCs + riding human players)
      for (const bus of s.buses) {
        const bv = busVisuals.get(bus.id);
        if (!bv) continue;
        bv.group.position.set(bus.x, 0.08, bus.z);
        bv.group.rotation.y = -bus.angle;
        bv.hitProxy.position.set(bus.x, 1.6, bus.z);
        bv.hitProxy.rotation.y = -bus.angle;

        let ridingPlayersCount = 0;
        for (let pi = 0; pi < s.players.length; pi++) {
          const pl = s.players[pi];
          if (pl.activity === 'riding_bus' && pl.activityTargetId === bus.id) {
            ridingPlayersCount++;
          }
        }
        const riderCount = Math.min(30, bus.passengerIds.length + ridingPlayersCount);
        for (let p = 0; p < 30; p++) {
          bv.seatRiders[p].visible = p < riderCount;
        }
        bv.doorsMesh.position.x = THREE.MathUtils.damp(
          bv.doorsMesh.position.x,
          bus.doorsOpen ? 3.8 : 2.5,
          8,
          dt,
        );
      }

      // Sync Moving Cars & their clickable proxies
      for (const mc of s.cars) {
        const cv = movingCarVisuals.get(mc.id);
        if (!cv) continue;
        cv.group.position.set(mc.x, 0.08, mc.z);
        cv.group.rotation.y = -mc.angle;
        cv.hitProxy.position.set(mc.x, 0.9, mc.z);
        cv.hitProxy.rotation.y = -mc.angle;
      }

      // Sync Campus Bicycles & spinning wheels
      for (const bk of s.bikes) {
        const bv = bikeVisuals.get(bk.id);
        if (!bv) continue;
        bv.group.position.set(bk.x, 0.06, bk.z);
        bv.group.rotation.y = -bk.angle;
        const activeSpd = bk.riddenByPlayerId
          ? (s.players.find((p) => p.playerId === bk.riddenByPlayerId)?.carSpeed ?? 0)
          : bk.speed;
        bv.frontWheel.rotation.z -= dt * activeSpd * 2.2;
        bv.rearWheel.rotation.z -= dt * activeSpd * 2.2;
        bv.hitProxy.position.set(bk.x, 1.0, bk.z);
        bv.hitProxy.rotation.y = -bk.angle;
      }

      const sel = selectedRefMut.current;
      const inPlayMode = isPlayingRef.current && playModeActiveRef.current && Boolean(localPlayerIdRef.current);
      const localPlayer = localPlayerIdRef.current
        ? s.players.find((p) => p.playerId === localPlayerIdRef.current) || null
        : null;
      const fpvActive =
        isPlayingRef.current &&
        firstPersonRef.current &&
        (inPlayMode ? Boolean(localPlayer) : Boolean(sel));

      // Sync 36 Articulated Citizens
      for (let idx = 0; idx < s.npcs.length; idx++) {
        const npc = s.npcs[idx];
        const nv = npcVisuals.get(npc.id);
        if (!nv) continue;
        const isSelfInFpv = !inPlayMode && fpvActive && sel?.type === 'npc' && sel.id === npc.id;
        if (
          npc.state === 'riding_bus' ||
          npc.state === 'inside_building' ||
          npc.state === 'driving_car' ||
          npc.state === 'riding_bike' ||
          isSelfInFpv
        ) {
          nv.rig.root.visible = false;
          nv.hitProxy.position.set(0, -100, 0);
          continue;
        }
        nv.rig.root.visible = true;
        const groundY = getTerrainHeightAt(npc.x, npc.z);

        nv.rig.root.position.set(npc.x, groundY, npc.z);
        nv.rig.root.rotation.y = npc.facing;
        nv.hitProxy.position.set(npc.x, groundY + 1.0, npc.z);

        const moodInfo = MOOD_TRANSLATIONS[npc.mood];
        nv.rig.moodMat.color.set(moodInfo.color);
        nv.rig.moodMat.emissive.set(moodInfo.color);
        nv.rig.devilGroup.visible = moodInfo.shape === 'devil';
        nv.rig.moodCrystal.visible = moodInfo.shape !== 'devil';
        nv.rig.moodGroup.position.y = 2.02 + Math.sin(elapsedSec * 2.8 + idx * 0.7) * 0.06;
        nv.rig.moodGroup.rotation.y += dt * 1.45;

        const isMoving = npc.state === 'walking' && (Math.abs(npc.vx) > 0.05 || Math.abs(npc.vz) > 0.05);
        const swing = isMoving ? Math.sin(npc.walkDist * 3.1) * 0.55 : 0;
        nv.rig.leftLeg.rotation.x = npc.state === 'resting_bench' ? -1.2 : swing;
        nv.rig.rightLeg.rotation.x = npc.state === 'resting_bench' ? -1.2 : -swing;
        nv.rig.leftArm.rotation.x = -swing * 0.75;
        nv.rig.rightArm.rotation.x =
          npc.state === 'coffee' || npc.state === 'using_vending'
            ? -1.35 + Math.sin(elapsedSec * 6.5 + idx) * 0.25
            : swing * 0.75;
        nv.rig.bodyGroup.position.y =
          npc.state === 'resting_bench'
            ? -0.22
            : isMoving
              ? Math.abs(Math.sin(npc.walkDist * 6.2)) * 0.06
              : 0;
      }

      // Sync Play Mode Human Players (with special cyan/gold crown+halo, jump & action animations!)
      for (let idx = 0; idx < s.players.length; idx++) {
        const p = s.players[idx];
        const pv = playerVisuals.get(p.playerId);
        if (!pv) continue;

        const showArrivalCar = p.arrivalProgress > 0 && p.arrivalProgress < 0.99;
        pv.arrivalCar.visible = showArrivalCar;
        if (showArrivalCar) {
          pv.arrivalCar.position.set(p.arrivalCarX, 0.08, p.arrivalCarZ);
          pv.arrivalCar.rotation.y = -p.arrivalCarAngle;
        }

        const isSelfInFpv =
          fpvActive &&
          ((inPlayMode && p.playerId === localPlayerIdRef.current) ||
            (!inPlayMode && sel?.type === 'player' && sel.id === p.playerId));

        if (
          p.activity === 'arriving_car' ||
          p.activity === 'riding_bus' ||
          p.activity === 'inside_building' ||
          p.activity === 'driving_car' ||
          p.activity === 'riding_bike' ||
          isSelfInFpv
        ) {
          pv.rig.root.visible = false;
          pv.hitProxy.position.set(0, -100, 0);
          continue;
        }

        pv.rig.root.visible = true;
        const groundY = getTerrainHeightAt(p.x, p.z);
        const jumpOffset = p.jumpY || 0;
        pv.rig.root.position.set(p.x, groundY + jumpOffset, p.z);
        pv.rig.root.rotation.y = p.facing;
        pv.hitProxy.position.set(p.x, groundY + jumpOffset + 1.0, p.z);

        // Obvious special Play Mode halo + star/crown ONLY when actively controlled by human player
        pv.rig.playerCrownGroup.visible = p.isHumanControlled;
        if (p.isHumanControlled) {
          pv.rig.playerCrownGroup.children[2].rotation.y = elapsedSec * 2.5;
          pv.rig.playerCrownGroup.children[2].position.y = 2.48 + Math.sin(elapsedSec * 3.2) * 0.08;
          pv.rig.playerCrownGroup.children[3].position.y = 2.48 + Math.sin(elapsedSec * 3.2) * 0.08;
        }

        const isMoving =
          (p.activity === 'walking' || p.activity === 'npc_takeover') &&
          (Math.abs(p.vx) > 0.05 || Math.abs(p.vz) > 0.05);
        const swing = isMoving ? Math.sin(p.walkDist * 3.1) * 0.55 : 0;

        if (jumpOffset > 0.08) {
          pv.rig.leftLeg.rotation.x = 0.45;
          pv.rig.rightLeg.rotation.x = -0.35;
          pv.rig.leftArm.rotation.x = -0.75;
          pv.rig.rightArm.rotation.x = -0.75;
          pv.rig.bodyGroup.position.y = 0.04;
        } else if (p.activity === 'sitting') {
          pv.rig.leftLeg.rotation.x = -1.25;
          pv.rig.rightLeg.rotation.x = -1.25;
          pv.rig.leftArm.rotation.x = -0.3;
          pv.rig.rightArm.rotation.x = -0.3;
          pv.rig.bodyGroup.position.y = -0.25;
        } else if (p.activity === 'drinking_coffee' || p.activity === 'using_vending') {
          pv.rig.leftLeg.rotation.x = 0;
          pv.rig.rightLeg.rotation.x = 0;
          pv.rig.leftArm.rotation.x = 0.1;
          pv.rig.rightArm.rotation.x = -1.45 + Math.sin(elapsedSec * 7.0) * 0.28;
          pv.rig.bodyGroup.position.y = 0;
        } else if (p.activity === 'playing_ping_pong') {
          pv.rig.leftLeg.rotation.x = 0.18;
          pv.rig.rightLeg.rotation.x = -0.18;
          pv.rig.leftArm.rotation.x = -0.25;
          pv.rig.rightArm.rotation.x = -0.8 + Math.sin(elapsedSec * 9.0) * 0.85;
          pv.rig.bodyGroup.position.y = Math.abs(Math.sin(elapsedSec * 4.5)) * 0.04;
        } else {
          pv.rig.leftLeg.rotation.x = swing;
          pv.rig.rightLeg.rotation.x = -swing;
          pv.rig.leftArm.rotation.x = -swing * 0.75;
          pv.rig.rightArm.rotation.x = swing * 0.75;
          pv.rig.bodyGroup.position.y = isMoving ? Math.abs(Math.sin(p.walkDist * 6.2)) * 0.06 : 0;
        }
      }

      // Switch mobile touch gestures cleanly: Creator (1-finger Pan, 2-finger Pinch) vs Play (1-finger Orbit, 2-finger Pinch)
      if (inPlayMode && !wasPlayMode && localPlayer) {
        wasPlayMode = true;
        controls.enablePan = false;
        controls.touches = {
          ONE: THREE.TOUCH.ROTATE,
          TWO: THREE.TOUCH.DOLLY_PAN,
        };
        controls.target.set(localPlayer.x, 1.3, localPlayer.z);
        camera.position.set(localPlayer.x - 26, 20, localPlayer.z + 28);
      } else if (!inPlayMode && wasPlayMode) {
        wasPlayMode = false;
        controls.enablePan = true;
        controls.touches = {
          ONE: THREE.TOUCH.PAN,
          TWO: THREE.TOUCH.DOLLY_PAN,
        };
      }

      // Camera Choreography: Title flyover, Non-Janky YXZ 1st-Person POV, Play Mode Follow, OR Creator Follow
      if (!isPlayingRef.current) {
        flyoverAngle += dt * 0.065;
        const baseAngle = -Math.PI * 0.75 + Math.sin(flyoverAngle) * 0.16;
        const dist = 385;
        camera.position.set(Math.cos(baseAngle) * dist, 215, -Math.sin(baseAngle) * dist);
        controls.target.set(0, -6, 6);
      } else if (fpvActive) {
        const subjectKey = inPlayMode && localPlayer ? `p:${localPlayer.playerId}` : sel ? `${sel.type}:${sel.id}` : '';
        if (!savedIsoCam) {
          savedIsoCam = {
            pos: camera.position.clone(),
            target: controls.target.clone(),
          };
          camera.fov = 60;
          camera.updateProjectionMatrix();
        }
        controls.enabled = false;

        let ex = controls.target.x;
        let ez = controls.target.z;
        let ey = 1.65;
        let defaultYaw = 0;

        if (inPlayMode && localPlayer) {
          ex = localPlayer.x;
          ez = localPlayer.z;
          const gy = getTerrainHeightAt(ex, ez);
          const bob =
            localPlayer.activity === 'walking'
              ? Math.abs(Math.sin(localPlayer.walkDist * 6.2)) * 0.03
              : 0;
          ey =
            localPlayer.activity === 'riding_bus'
              ? 2.4
              : localPlayer.activity === 'driving_car' || localPlayer.activity === 'arriving_car'
                ? 1.35
                : gy + (localPlayer.jumpY || 0) + 1.64 + bob;
          const faceX =
            localPlayer.activity === 'arriving_car'
              ? Math.cos(localPlayer.arrivalCarAngle)
              : Math.sin(localPlayer.facing);
          const faceZ =
            localPlayer.activity === 'arriving_car'
              ? Math.sin(localPlayer.arrivalCarAngle)
              : Math.cos(localPlayer.facing);
          defaultYaw = Math.atan2(-faceX, -faceZ);
        } else if (sel?.type === 'npc') {
          const targetNpc = s.npcs.find((n) => n.id === sel.id);
          if (targetNpc) {
            ex = targetNpc.x;
            ez = targetNpc.z;
            const gy = getTerrainHeightAt(ex, ez);
            ey =
              targetNpc.state === 'riding_bus'
                ? 2.35
                : targetNpc.state === 'driving_car'
                  ? 1.28
                  : gy + 1.62;
            defaultYaw = Math.atan2(-Math.sin(targetNpc.facing), -Math.cos(targetNpc.facing));
          }
        } else if (sel?.type === 'bus') {
          const b = s.buses.find((x) => x.id === sel.id);
          if (b) {
            const dx = Math.cos(b.angle);
            const dz = Math.sin(b.angle);
            ex = b.x + dx * 4.5;
            ez = b.z + dz * 4.5;
            ey = 2.4;
            defaultYaw = Math.atan2(-dx, -dz);
          }
        } else if (sel?.type === 'car') {
          const c = s.cars.find((x) => x.id === sel.id);
          if (c) {
            const dx = Math.cos(c.angle);
            const dz = Math.sin(c.angle);
            ex = c.x + dx * 1.0;
            ez = c.z + dz * 1.0;
            ey = 1.34;
            defaultYaw = Math.atan2(-dx, -dz);
          }
        } else if (sel?.type === 'bike') {
          const bk = s.bikes.find((x) => x.id === sel.id);
          if (bk) {
            const dx = Math.cos(bk.angle);
            const dz = Math.sin(bk.angle);
            ex = bk.x;
            ez = bk.z;
            ey = 1.72;
            defaultYaw = Math.atan2(-dx, -dz);
          }
        }

        if (lastFpvSubjectKey !== subjectKey) {
          lastFpvSubjectKey = subjectKey;
          fpvYaw = defaultYaw;
          fpvPitch = -0.05;
        } else if (!fpvLookActive && !(inPlayMode && localPlayer?.activity === 'walking')) {
          // Gently steer camera forward inside moving cars/buses/NPCs unless user is looking around manually
          let dYaw = defaultYaw - fpvYaw;
          while (dYaw > Math.PI) dYaw -= Math.PI * 2;
          while (dYaw < -Math.PI) dYaw += Math.PI * 2;
          fpvYaw += dYaw * Math.min(1, dt * 4.0);
        }

        const posAlpha = 1 - Math.exp(-18.0 * dt);
        camera.position.x = THREE.MathUtils.lerp(camera.position.x, ex, posAlpha);
        camera.position.y = THREE.MathUtils.lerp(camera.position.y, ey, posAlpha);
        camera.position.z = THREE.MathUtils.lerp(camera.position.z, ez, posAlpha);
        camera.rotation.order = 'YXZ';
        camera.rotation.y = fpvYaw;
        camera.rotation.x = fpvPitch;
        camera.rotation.z = 0;

        // Keep controls.target in front of eye so overlay distance/focus stays consistent
        controls.target.set(
          camera.position.x - Math.sin(fpvYaw) * 14,
          camera.position.y - 0.5,
          camera.position.z - Math.cos(fpvYaw) * 14,
        );
      } else {
        lastFpvSubjectKey = '';
        if (savedIsoCam) {
          camera.position.copy(savedIsoCam.pos);
          controls.target.copy(savedIsoCam.target);
          camera.rotation.order = 'XYZ';
          savedIsoCam = null;
          camera.fov = 28;
          camera.updateProjectionMatrix();
        }
        if (!draggingRef) {
          controls.enabled = true;
        }
        controls.enablePan = !inPlayMode;

        // Play Mode: Camera ALWAYS follows the human player!
        if (inPlayMode && localPlayer) {
          const gy = getTerrainHeightAt(localPlayer.x, localPlayer.z);
          const dx = localPlayer.x - controls.target.x;
          const dy = gy + 1.25 - controls.target.y;
          const dz = localPlayer.z - controls.target.z;
          const alpha = 1 - Math.exp(-8.5 * dt);
          controls.target.x += dx * alpha;
          controls.target.y += dy * alpha;
          controls.target.z += dz * alpha;
          camera.position.x += dx * alpha;
          camera.position.y += dy * alpha;
          camera.position.z += dz * alpha;
        } else if (followRef.current && sel) {
          // Creator Mode: Follow Selected NPC, Bus, Car, Bike, or Player
          let fx: number | null = null;
          let fz: number | null = null;
          if (sel.type === 'npc') {
            const targetNpc = s.npcs.find((n) => n.id === sel.id);
            if (targetNpc) {
              fx = targetNpc.x;
              fz = targetNpc.z;
            }
          } else if (sel.type === 'bus') {
            const targetBus = s.buses.find((b) => b.id === sel.id);
            if (targetBus) {
              fx = targetBus.x;
              fz = targetBus.z;
            }
          } else if (sel.type === 'car') {
            const targetCar = s.cars.find((c) => c.id === sel.id);
            if (targetCar) {
              fx = targetCar.x;
              fz = targetCar.z;
            }
          } else if (sel.type === 'bike') {
            const targetBike = s.bikes.find((bk) => bk.id === sel.id);
            if (targetBike) {
              fx = targetBike.x;
              fz = targetBike.z;
            }
          } else if (sel.type === 'player') {
            const targetP = s.players.find((p) => p.playerId === sel.id);
            if (targetP) {
              fx = targetP.x;
              fz = targetP.z;
            }
          }
          if (fx !== null && fz !== null) {
            const dx = fx - controls.target.x;
            const dz = fz - controls.target.z;
            const alpha = 1 - Math.exp(-5.5 * dt);
            controls.target.x += dx * alpha;
            controls.target.z += dz * alpha;
            camera.position.x += dx * alpha;
            camera.position.z += dz * alpha;
          }
        }

        // Smooth preset glide (Creator Mode only)
        if (!inPlayMode && cameraGoalPosRef.current && cameraGoalTargetRef.current) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoalPosRef.current.x, 4.5, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoalPosRef.current.y, 4.5, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoalPosRef.current.z, 4.5, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraGoalTargetRef.current.x, 4.5, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraGoalTargetRef.current.y, 4.5, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraGoalTargetRef.current.z, 4.5, dt);
          if (
            camera.position.distanceTo(cameraGoalPosRef.current) < 0.6 &&
            controls.target.distanceTo(cameraGoalTargetRef.current) < 0.4
          ) {
            cameraGoalPosRef.current = null;
            cameraGoalTargetRef.current = null;
          }
        }

        controls.target.x = Math.max(-140, Math.min(140, controls.target.x));
        controls.target.z = Math.max(-140, Math.min(140, controls.target.z));
      }

      // Sync Minimal 3D Selection Highlight (simple ring below + soft translucent box only!)
      if (!sel || fpvActive || inPlayMode) {
        selectionHighlightGroup.visible = false;
      } else {
        const pulse = 1 + Math.sin(elapsedSec * 3.8) * 0.04;
        let showHighlight = false;

        if (sel.type === 'npc') {
          const targetNpc = s.npcs.find((n) => n.id === sel.id);
          if (
            targetNpc &&
            targetNpc.state !== 'riding_bus' &&
            targetNpc.state !== 'inside_building' &&
            targetNpc.state !== 'driving_car'
          ) {
            const gy = getTerrainHeightAt(targetNpc.x, targetNpc.z);
            showHighlight = true;
            selectionHighlightGroup.position.set(targetNpc.x, gy, targetNpc.z);
            selectionHighlightGroup.rotation.y = 0;
            selBoxAura.visible = false;
            selWireMesh.visible = false;
            selCylAura.visible = true;
            selCylAura.scale.set(0.65, 2.0, 0.65);
            selCylAura.position.y = 1.0;
            selRingMesh.visible = true;
            selRingMesh.scale.setScalar(0.85 * pulse);
            selRingMesh.position.y = 0.08;
          }
        } else if (sel.type === 'player') {
          const targetP = s.players.find((p) => p.playerId === sel.id);
          if (targetP) {
            const gy = getTerrainHeightAt(targetP.x, targetP.z);
            showHighlight = true;
            selectionHighlightGroup.position.set(targetP.x, gy, targetP.z);
            selectionHighlightGroup.rotation.y = 0;
            selBoxAura.visible = false;
            selWireMesh.visible = false;
            selCylAura.visible = true;
            selCylAura.scale.set(0.7, 2.0, 0.7);
            selCylAura.position.y = 1.0;
            selRingMesh.visible = true;
            selRingMesh.scale.setScalar(0.95 * pulse);
            selRingMesh.position.y = 0.08;
          }
        } else if (sel.type === 'bus') {
          const targetBus = s.buses.find((b) => b.id === sel.id);
          if (targetBus) {
            showHighlight = true;
            selectionHighlightGroup.position.set(targetBus.x, 0.08, targetBus.z);
            selectionHighlightGroup.rotation.y = -targetBus.angle;
            selCylAura.visible = false;
            selRingMesh.visible = true;
            selRingMesh.scale.setScalar(6.5 * pulse);
            selRingMesh.position.y = 0.06;
            selBoxAura.visible = true;
            selWireMesh.visible = true;
            selBoxAura.scale.set(targetBus.length + 0.5, 3.25, targetBus.width + 0.5);
            selBoxAura.position.y = 1.62;
            selWireMesh.scale.set(targetBus.length + 0.6, 3.3, targetBus.width + 0.6);
            selWireMesh.position.y = 1.65;
          }
        } else if (sel.type === 'car') {
          const targetCar = s.cars.find((c) => c.id === sel.id);
          if (targetCar) {
            showHighlight = true;
            selectionHighlightGroup.position.set(targetCar.x, 0.08, targetCar.z);
            selectionHighlightGroup.rotation.y = -targetCar.angle;
            selCylAura.visible = false;
            selRingMesh.visible = true;
            selRingMesh.scale.setScalar(2.6 * pulse);
            selRingMesh.position.y = 0.06;
            selBoxAura.visible = true;
            selWireMesh.visible = true;
            selBoxAura.scale.set(targetCar.length + 0.4, 1.75, targetCar.width + 0.4);
            selBoxAura.position.y = 0.88;
            selWireMesh.scale.set(targetCar.length + 0.48, 1.8, targetCar.width + 0.48);
            selWireMesh.position.y = 0.9;
          }
        } else if (sel.type === 'bike') {
          const targetBike = s.bikes.find((bk) => bk.id === sel.id);
          if (targetBike) {
            showHighlight = true;
            selectionHighlightGroup.position.set(targetBike.x, 0.06, targetBike.z);
            selectionHighlightGroup.rotation.y = -targetBike.angle;
            selBoxAura.visible = false;
            selWireMesh.visible = false;
            selCylAura.visible = true;
            selCylAura.scale.set(0.95, 1.9, 0.95);
            selCylAura.position.y = 0.95;
            selRingMesh.visible = true;
            selRingMesh.scale.setScalar(1.1 * pulse);
            selRingMesh.position.y = 0.08;
          }
        } else if (sel.type === 'hitbox') {
          const hb = s.hitboxes.find((h) => h.id === sel.id);
          if (hb) {
            const gy = hb.kind === 'boat' ? -1.1 : getTerrainHeightAt(hb.x, hb.z);
            const rotY = hb.id.startsWith('build_') ? hb.angle : -hb.angle;
            showHighlight = true;
            selectionHighlightGroup.position.set(hb.x, gy, hb.z);
            selectionHighlightGroup.rotation.y = rotY;
            if (hb.shape === 'circle') {
              const r = Math.max(1.0, hb.radius + 0.25);
              selBoxAura.visible = false;
              selWireMesh.visible = false;
              selCylAura.visible = true;
              selCylAura.scale.set(r, Math.max(1.1, hb.height), r);
              selCylAura.position.y = Math.max(0.55, hb.height * 0.5);
              selRingMesh.visible = true;
              selRingMesh.scale.setScalar(r * pulse);
              selRingMesh.position.y = 0.1;
            } else {
              const bw = Math.max(1.6, hb.halfW * 2 + 0.5);
              const bd = Math.max(1.6, hb.halfD * 2 + 0.5);
              const bh = Math.max(1.2, hb.height + 0.25);
              const ringR = Math.min(28, Math.hypot(hb.halfW, hb.halfD) + 0.6);
              selCylAura.visible = false;
              selRingMesh.visible = true;
              selRingMesh.scale.setScalar(ringR * pulse);
              selRingMesh.position.y = 0.1;
              selBoxAura.visible = true;
              selWireMesh.visible = true;
              selBoxAura.scale.set(bw, bh, bd);
              selBoxAura.position.y = bh * 0.5;
              selWireMesh.scale.set(bw + 0.1, bh + 0.08, bd + 0.1);
              selWireMesh.position.y = bh * 0.5;
            }
          }
        }
        selectionHighlightGroup.visible = showHighlight;
      }

      if (!fpvActive) {
        controls.update();
      }
      shadowFrameCounter++;
      if (!isSoftwareGl && (shadowFrameCounter % 4 === 0 || builtChanged)) {
        renderer.shadowMap.needsUpdate = true;
      }
      renderer.render(scene, camera);

      const cw = container?.clientWidth || width;
      const ch = container?.clientHeight || height;
      const camDist = camera.position.distanceTo(controls.target);
      syncBubbleOverlays(camDist, cw, ch);
      syncPlayerOverlays(camDist, cw, ch);

      hudSyncAccum += dt;
      if (hudSyncAccum >= 0.25) {
        hudSyncAccum = 0;
        onHudTickRef.current();
        if (inPlayMode) {
          onPlayerSyncTickRef.current?.();
        }
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    // Draw first frame immediately on mount so title screen shows live 3D diorama right away
    controls.update();
    renderer.render(scene, camera);
    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      clearPendingHold();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', clearPendingHold);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material.dispose();
        }
      });
      Object.values(textures).forEach((t) => t.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [simRef]);

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Dedicated isolated WebGL canvas container */}
      <div
        ref={mountRef}
        data-testid="campus-webgl-mount"
        className={`w-full h-full ${
          buildTool || demolishMode
            ? 'cursor-crosshair'
            : moveMode
              ? 'cursor-move'
              : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Projected 3D-to-Screen Play Mode Badges & Special Human Chat Bubbles */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-10">
        {Array.from({ length: MAX_PLAYER_OVERLAYS }).map((_, idx) => (
          <button
            key={`pl_${idx}`}
            ref={(el) => {
              playerDomRefs.current[idx] = el;
            }}
            type="button"
            style={{ left: 0, top: 0, opacity: 0, pointerEvents: 'none' }}
            onClick={(e) => {
              const pid = e.currentTarget.dataset.playerId;
              if (pid) onSelectEntity({ type: 'player', id: pid });
            }}
            aria-label="Inspect human player avatar"
            className="absolute flex flex-col items-center gap-1 cursor-pointer"
          >
            <div
              data-p-chat=""
              style={{ display: 'none' }}
              className="max-w-[210px] px-3 py-1.5 rounded-2xl bg-[#0F2F3C]/95 text-[#F0FDFA] border-2 border-[#38BDF8] shadow-[0_6px_18px_rgba(6,182,212,0.28)] text-xs font-extrabold leading-snug text-center break-words"
            />
            <div
              data-p-badge=""
              className="px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold text-white shadow-md whitespace-nowrap"
            />
          </button>
        ))}

        {/* Projected 3D-to-Screen NPC Thought & Speech Bubbles */}
        {Array.from({ length: MAX_THOUGHT_SPEECH_BUBBLES }).map((_, idx) => (
          <button
            key={`ts_${idx}`}
            ref={(el) => {
              bubbleDomRefs.current[idx] = el;
            }}
            type="button"
            style={{ left: 0, top: 0, pointerEvents: 'none' }}
            onClick={(e) => {
              const npcId = e.currentTarget.dataset.npcId;
              if (npcId) onSelectEntity({ type: 'npc', id: npcId });
            }}
            aria-label="Inspect citizen bubble"
            className="absolute max-w-[195px] cursor-pointer group"
          >
            <div
              data-b-anim=""
              style={{
                opacity: 0,
                transform: 'translateY(12px) scale(0.55)',
                transition:
                  'opacity 360ms ease, transform 480ms cubic-bezier(0.22, 1.28, 0.5, 1)',
              }}
              className="flex flex-col items-center will-change-[opacity,transform]"
            >
              <div
                data-b-box=""
                className="px-3 py-1.5 border text-center transition-colors"
              >
                <div data-b-no="" className="text-[11px] font-bold leading-tight" />
                <div data-b-en="" className="text-[10px] leading-tight italic mt-0.5" />
              </div>

              {/* Speech bubble gentle pointer */}
              <div
                data-tail="speech"
                style={{ display: 'none' }}
                className="-mt-[5px] w-2.5 h-2.5 rotate-45 border-r border-b"
              />

              {/* Thought bubble soft cloud dots */}
              <div
                data-tail="thought"
                style={{ display: 'none' }}
                className="flex flex-col items-center gap-0.5 mt-0.5"
              >
                <span className="w-2.5 h-2.5 rounded-full border" />
                <span className="w-1.5 h-1.5 rounded-full border" />
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};
