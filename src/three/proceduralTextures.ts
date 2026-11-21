import * as THREE from 'three';

export interface CampusTextureSet {
  soilCutaway: THREE.CanvasTexture;
  grassTop: THREE.CanvasTexture;
  asphalt: THREE.CanvasTexture;
  plazaStone: THREE.CanvasTexture;
  facadeModern: THREE.CanvasTexture;
  facadeWood: THREE.CanvasTexture;
  waterBump: THREE.CanvasTexture;
  shadowDisc: THREE.CanvasTexture;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export function createCampusTextures(maxAnisotropy: number): CampusTextureSet {
  // 1. Stratified Earthy/Rocky Diorama Cutaway Skirt Texture
  const [soilCanvas, sCtx] = makeCanvas(512, 256);
  const grad = sCtx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#4a6b2f'); // turf rim
  grad.addColorStop(0.08, '#5d4732'); // topsoil
  grad.addColorStop(0.28, '#7a5c3e'); // sandy loam
  grad.addColorStop(0.62, '#4e453e'); // coastal bedrock
  grad.addColorStop(1.0, '#2c2927'); // deep slate base
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 512, 256);

  // Add sedimentary striations and gravel speckles
  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % 512;
    const y = 14 + ((i * 137) % 240);
    const w = 4 + (i % 26);
    const h = 1 + (i % 4);
    sCtx.fillStyle =
      i % 3 === 0
        ? 'rgba(255, 232, 200, 0.08)'
        : i % 2 === 0
          ? 'rgba(20, 16, 12, 0.18)'
          : 'rgba(130, 105, 82, 0.12)';
    sCtx.fillRect(x, y, w, h);
  }
  const soilCutaway = new THREE.CanvasTexture(soilCanvas);
  soilCutaway.colorSpace = THREE.SRGBColorSpace;
  soilCutaway.wrapS = THREE.RepeatWrapping;
  soilCutaway.wrapT = THREE.ClampToEdgeWrapping;
  soilCutaway.anisotropy = maxAnisotropy;

  // 2. Lush Sunnmøre Grass Top Texture
  const [grassCanvas, gCtx] = makeCanvas(512, 512);
  gCtx.fillStyle = '#5c8a3c';
  gCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4000; i++) {
    const x = (i * 97) % 512;
    const y = (i * 193) % 512;
    const r = 1 + (i % 3);
    gCtx.fillStyle = i % 2 === 0 ? 'rgba(116, 164, 72, 0.22)' : 'rgba(58, 98, 36, 0.2)';
    gCtx.fillRect(x, y, r, r);
  }
  const grassTop = new THREE.CanvasTexture(grassCanvas);
  grassTop.colorSpace = THREE.SRGBColorSpace;
  grassTop.wrapS = THREE.RepeatWrapping;
  grassTop.wrapT = THREE.RepeatWrapping;
  grassTop.repeat.set(14, 14);
  grassTop.anisotropy = maxAnisotropy;

  // 3. Asphalt Road & Parking Surface
  const [asphCanvas, aCtx] = makeCanvas(256, 256);
  aCtx.fillStyle = '#383d46';
  aCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2000; i++) {
    const x = (i * 61) % 256;
    const y = (i * 113) % 256;
    aCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
    aCtx.fillRect(x, y, 2, 2);
  }
  const asphalt = new THREE.CanvasTexture(asphCanvas);
  asphalt.colorSpace = THREE.SRGBColorSpace;
  asphalt.wrapS = THREE.RepeatWrapping;
  asphalt.wrapT = THREE.RepeatWrapping;
  asphalt.repeat.set(8, 8);
  asphalt.anisotropy = maxAnisotropy;

  // 4. Warm Stone Courtyard Paver Texture
  const [plazaCanvas, pCtx] = makeCanvas(256, 256);
  pCtx.fillStyle = '#c8c2b4';
  pCtx.fillRect(0, 0, 256, 256);
  pCtx.strokeStyle = 'rgba(90, 86, 78, 0.22)';
  pCtx.lineWidth = 2;
  for (let y = 0; y <= 256; y += 32) {
    pCtx.beginPath();
    pCtx.moveTo(0, y);
    pCtx.lineTo(256, y);
    pCtx.stroke();
  }
  for (let x = 0; x <= 256; x += 32) {
    pCtx.beginPath();
    pCtx.moveTo(x, 0);
    pCtx.lineTo(x, 256);
    pCtx.stroke();
  }
  const plazaStone = new THREE.CanvasTexture(plazaCanvas);
  plazaStone.colorSpace = THREE.SRGBColorSpace;
  plazaStone.wrapS = THREE.RepeatWrapping;
  plazaStone.wrapT = THREE.RepeatWrapping;
  plazaStone.repeat.set(6, 6);
  plazaStone.anisotropy = maxAnisotropy;

  // 5. Modern Nordic Academic Facade (Horizontal Window Ribbons)
  const [facCanvas, fCtx] = makeCanvas(256, 256);
  fCtx.fillStyle = '#dfe2e6';
  fCtx.fillRect(0, 0, 256, 256);
  // 4 floors of sleek dark-blue-grey ribbon windows
  for (let floor = 0; floor < 4; floor++) {
    const wy = 16 + floor * 62;
    fCtx.fillStyle = '#253547';
    fCtx.fillRect(0, wy, 256, 30);
    // Subtle sky reflection gradient & mullions
    fCtx.fillStyle = 'rgba(130, 175, 210, 0.28)';
    fCtx.fillRect(0, wy + 2, 256, 10);
    fCtx.fillStyle = '#aeb5be';
    for (let mx = 0; mx < 256; mx += 32) {
      fCtx.fillRect(mx, wy, 4, 30);
    }
  }
  const facadeModern = new THREE.CanvasTexture(facCanvas);
  facadeModern.colorSpace = THREE.SRGBColorSpace;
  facadeModern.wrapS = THREE.RepeatWrapping;
  facadeModern.wrapT = THREE.RepeatWrapping;
  facadeModern.anisotropy = maxAnisotropy;

  // 6. Historic Norwegian Clapboard Timber Facade
  const [woodCanvas, wCtx] = makeCanvas(256, 256);
  wCtx.fillStyle = '#f2efe6';
  wCtx.fillRect(0, 0, 256, 256);
  wCtx.fillStyle = 'rgba(120, 110, 95, 0.14)';
  for (let y = 0; y < 256; y += 12) {
    wCtx.fillRect(0, y, 256, 2);
  }
  // Traditional paned windows
  for (let wy of [44, 150]) {
    for (let wx of [34, 108, 182]) {
      wCtx.fillStyle = '#ffffff';
      wCtx.fillRect(wx - 3, wy - 3, 40, 56);
      wCtx.fillStyle = '#243442';
      wCtx.fillRect(wx, wy, 34, 50);
      wCtx.fillStyle = '#e5e7eb';
      wCtx.fillRect(wx + 16, wy, 2, 50);
      wCtx.fillRect(wx, wy + 24, 34, 2);
    }
  }
  const facadeWood = new THREE.CanvasTexture(woodCanvas);
  facadeWood.colorSpace = THREE.SRGBColorSpace;
  facadeWood.wrapS = THREE.RepeatWrapping;
  facadeWood.wrapT = THREE.ClampToEdgeWrapping;
  facadeWood.anisotropy = maxAnisotropy;

  // 7. Fjord Water Ripple Bump Map (Linear space)
  const [waterCanvas, waCtx] = makeCanvas(256, 256);
  waCtx.fillStyle = '#808080';
  waCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 8) {
    for (let x = 0; x < 256; x += 16) {
      const v = Math.floor(128 + Math.sin(x * 0.15 + y * 0.25) * 45);
      waCtx.fillStyle = `rgb(${v},${v},${v})`;
      waCtx.fillRect(x, y, 16, 8);
    }
  }
  const waterBump = new THREE.CanvasTexture(waterCanvas);
  waterBump.wrapS = THREE.RepeatWrapping;
  waterBump.wrapT = THREE.RepeatWrapping;
  waterBump.repeat.set(8, 8);

  // 8. Soft Radial Contact Shadow Disc
  const [shCanvas, shCtx] = makeCanvas(64, 64);
  const shGrad = shCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
  shGrad.addColorStop(0, 'rgba(10, 14, 20, 0.55)');
  shGrad.addColorStop(0.65, 'rgba(10, 14, 20, 0.22)');
  shGrad.addColorStop(1, 'rgba(10, 14, 20, 0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 64, 64);
  const shadowDisc = new THREE.CanvasTexture(shCanvas);
  shadowDisc.colorSpace = THREE.SRGBColorSpace;

  return {
    soilCutaway,
    grassTop,
    asphalt,
    plazaStone,
    facadeModern,
    facadeWood,
    waterBump,
    shadowDisc,
  };
}
