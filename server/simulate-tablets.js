/**
 * 20-Tablet Fleet Simulator for SafeBrowser Remote Viewing
 * Simulates 20 Android tablets streaming their screens simultaneously.
 */

const { WebSocket } = require('ws');
const jpeg = require('jpeg-js');

const SERVER_URL = process.env.WS_URL || 'ws://localhost:38840/ws';
const NUM_TABLETS = 20;
const FRAME_WIDTH = 480;
const FRAME_HEIGHT = 300;

const SAMPLE_SITES = [
  { url: 'https://en.wikipedia.org/wiki/Quantum_physics', title: 'Quantum mechanics - Wikipedia', color: [30, 41, 59] },
  { url: 'https://khanacademy.org/math/calculus-1', title: 'Differential Calculus | Khan Academy', color: [16, 78, 139] },
  { url: 'https://nationalgeographic.com/animals', title: 'Animals & Wildlife | Nat Geo', color: [194, 120, 3] },
  { url: 'https://code.org/learn', title: 'Hour of Code & Computer Science', color: [0, 136, 145] },
  { url: 'https://nasa.gov/missions/james-webb', title: 'James Webb Space Telescope - NASA', color: [15, 23, 42] },
  { url: 'https://britannica.com/topic/solar-system', title: 'Solar system | Planets, Formation & Order', color: [74, 20, 140] },
  { url: 'https://coursera.org/learn/data-science', title: 'Introduction to Data Science | Coursera', color: [24, 60, 120] },
  { url: 'https://smithsonianmag.com/history', title: 'History & Culture - Smithsonian Magazine', color: [130, 35, 35] },
  { url: 'https://duolingo.com/course/es/en', title: 'Learn Spanish in just 5 mins a day', color: [46, 125, 50] },
  { url: 'https://ted.com/talks/inspiring_ideas', title: 'Ideas Worth Spreading | TED Talks', color: [180, 20, 20] }
];

const MODELS = [
  'OnePlus Pad 2',
  'OnePlus Pad',
  'Samsung Galaxy Tab S9',
  'Lenovo Tab P12 Pro',
  'Xiaomi Pad 6',
  'Google Pixel Tablet'
];

console.log(`Starting Fleet Simulator: ${NUM_TABLETS} tablets connecting to ${SERVER_URL}...`);

const simulatedTablets = [];

for (let i = 1; i <= NUM_TABLETS; i++) {
  const padIndex = i.toString().padStart(2, '0');
  const deviceId = `tablet-op${padIndex}`;
  const site = SAMPLE_SITES[(i - 1) % SAMPLE_SITES.length];
  const model = MODELS[(i - 1) % MODELS.length];

  const tabletState = {
    index: i,
    deviceId,
    name: `Tablet ${padIndex} - ${getRoomName(i)}`,
    model,
    os: 'Android 14 (API 34)',
    ip: `192.168.1.${100 + i}`,
    battery: 50 + ((i * 7) % 50),
    charging: i % 3 === 0,
    activeUrl: site.url,
    activeTitle: site.title,
    baseColor: site.color,
    fps: 10,
    quality: 65,
    frameCount: 0,
    ws: null,
    streamTimer: null,
    heartbeatTimer: null,
    animOffset: (i * 20) % 200
  };

  simulatedTablets.push(tabletState);
  // Stagger connections slightly
  setTimeout(() => connectTablet(tabletState), i * 150);
}

function getRoomName(index) {
  if (index <= 5) return 'Science Lab A';
  if (index <= 10) return 'Math Lab B';
  if (index <= 15) return 'Coding Center';
  return 'Library Row 3';
}

function connectTablet(tablet) {
  const ws = new WebSocket(SERVER_URL);
  tablet.ws = ws;

  ws.on('open', () => {
    // 1. Send registration
    ws.send(JSON.stringify({
      type: 'register',
      role: 'tablet',
      deviceId: tablet.deviceId,
      name: tablet.name,
      model: tablet.model,
      os: tablet.os,
      ip: tablet.ip,
      battery: tablet.battery,
      charging: tablet.charging,
      targetWidth: FRAME_WIDTH,
      fps: tablet.fps,
      quality: tablet.quality,
      activeUrl: tablet.activeUrl,
      activeTitle: tablet.activeTitle
    }));

    console.log(`[Simulator] ${tablet.deviceId} connected (${tablet.name})`);

    // 2. Start screen streaming loop
    startStreaming(tablet);

    // 3. Start heartbeats
    tablet.heartbeatTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        // Slowly update battery
        tablet.battery = Math.max(10, Math.min(100, tablet.battery + (tablet.charging ? 1 : -1)));
        ws.send(JSON.stringify({
          type: 'heartbeat',
          deviceId: tablet.deviceId,
          battery: tablet.battery,
          charging: tablet.charging,
          activeUrl: tablet.activeUrl,
          activeTitle: tablet.activeTitle,
          timestamp: Date.now()
        }));
      }
    }, 5000);
  });

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'rename') {
        tablet.name = msg.name;
        console.log(`[Simulator] ${tablet.deviceId} renamed to: ${msg.name}`);
      } else if (msg.type === 'set_config') {
        if (msg.fps) tablet.fps = msg.fps;
        if (msg.quality) tablet.quality = msg.quality;
        startStreaming(tablet); // restart with new FPS
        console.log(`[Simulator] ${tablet.deviceId} new config: ${tablet.fps} FPS, Q=${tablet.quality}`);
      }
    } catch (e) {}
  });

  ws.on('close', () => {
    clearInterval(tablet.streamTimer);
    clearInterval(tablet.heartbeatTimer);
    console.warn(`[Simulator] ${tablet.deviceId} disconnected. Reconnecting in 3s...`);
    setTimeout(() => connectTablet(tablet), 3000);
  });

  ws.on('error', () => {});
}

function startStreaming(tablet) {
  if (tablet.streamTimer) clearInterval(tablet.streamTimer);

  const intervalMs = Math.floor(1000 / tablet.fps);
  tablet.streamTimer = setInterval(() => {
    if (!tablet.ws || tablet.ws.readyState !== WebSocket.OPEN) return;

    tablet.frameCount++;
    tablet.animOffset = (tablet.animOffset + 4) % (FRAME_WIDTH - 60);

    const jpegBuffer = generateFrameJpeg(tablet);
    sendBinaryFrame(tablet, jpegBuffer);
  }, intervalMs);
}

/**
 * Packs frame into binary protocol:
 * [0x01 (1B)][idLen (2B)][deviceId (L B)][timestamp (8B)][JPEG...]
 */
function sendBinaryFrame(tablet, jpegBuffer) {
  const idBuf = Buffer.from(tablet.deviceId, 'utf8');
  const header = Buffer.alloc(1 + 2 + idBuf.length + 8);

  header.writeUInt8(0x01, 0);
  header.writeUInt16BE(idBuf.length, 1);
  idBuf.copy(header, 3);
  header.writeBigInt64BE(BigInt(Date.now()), 3 + idBuf.length);

  const packet = Buffer.concat([header, jpegBuffer]);
  tablet.ws.send(packet);
}

/**
 * Generates an RGBA frame and encodes to JPEG using jpeg-js
 */
function generateFrameJpeg(tablet) {
  const width = FRAME_WIDTH;
  const height = FRAME_HEIGHT;
  const rawData = Buffer.alloc(width * height * 4);

  const [bgR, bgG, bgB] = tablet.baseColor;
  const ballX = 30 + tablet.animOffset;
  const ballY = 160 + Math.floor(Math.sin(tablet.frameCount * 0.15) * 40);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;

      if (y < 36) {
        // Browser Address Bar / Top Chrome
        if (y < 6) {
          rawData[idx] = 20; rawData[idx+1] = 24; rawData[idx+2] = 33; rawData[idx+3] = 255;
        } else if (x > 60 && x < width - 60 && y > 8 && y < 30) {
          // URL box
          rawData[idx] = 240; rawData[idx+1] = 242; rawData[idx+2] = 245; rawData[idx+3] = 255;
        } else {
          rawData[idx] = 38; rawData[idx+1] = 44; rawData[idx+2] = 58; rawData[idx+3] = 255;
        }
      } else if (y >= height - 24) {
        // Bottom System Navigation Bar
        rawData[idx] = 15; rawData[idx+1] = 17; rawData[idx+2] = 23; rawData[idx+3] = 255;
      } else {
        // Webpage Content Body
        const dist = Math.hypot(x - ballX, y - ballY);
        if (dist < 22) {
          // Animated pulsating ball
          rawData[idx] = 255;
          rawData[idx+1] = 215;
          rawData[idx+2] = 0;
          rawData[idx+3] = 255;
        } else if (y > 45 && y < 75 && x > 20 && x < 260) {
          // Page header banner
          rawData[idx] = Math.min(255, bgR + 40);
          rawData[idx+1] = Math.min(255, bgG + 40);
          rawData[idx+2] = Math.min(255, bgB + 40);
          rawData[idx+3] = 255;
        } else if (y > 90 && y < 140 && x > 20 && x < width - 20) {
          // Content block
          rawData[idx] = Math.min(255, bgR + 15);
          rawData[idx+1] = Math.min(255, bgG + 15);
          rawData[idx+2] = Math.min(255, bgB + 15);
          rawData[idx+3] = 255;
        } else {
          // Background
          rawData[idx] = bgR;
          rawData[idx+1] = bgG;
          rawData[idx+2] = bgB;
          rawData[idx+3] = 255;
        }
      }
    }
  }

  const encoded = jpeg.encode({ data: rawData, width, height }, tablet.quality);
  return encoded.data;
}
