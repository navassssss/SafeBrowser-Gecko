# SafeBrowser Remote Viewing System

A high-performance, real-time screen streaming and fleet viewing system for Android tablets, powered by **Android `PixelCopy`**, **WebSockets**, and a **Node.js** dashboard.

Designed specifically for fleets of ~20 Android tablets (e.g. classroom or enterprise kiosk use), streaming live screen frames without requiring Android's intrusive `MediaProjection` dialogs or background service screen capture permissions.

---

- **Default Port**: `38840` (high unassigned dynamic range to avoid conflicts with 38840/3000/5000/8000).
- **Android Emulator Hardcoded URL**: `ws://10.0.2.2:38840/ws`
- **Dashboard URL**: `http://localhost:38840`

- **No MediaProjection Permission Dialog**: Uses Android's native hardware `PixelCopy` API to capture the app window directly without prompting the user on every app launch.
- **Double-Buffered Zero-GC Frame Capture**: Bitmaps are pre-allocated and reused on a dedicated `HandlerThread`, keeping the main Android UI thread completely smooth (60/120 Hz).
- **Fast Binary WebSocket Protocol**: Zero base64 encoding overhead. Transmits raw JPEG compressed frames with an 11-byte binary header directly over WebSockets.
- **Dynamic Fleet Dashboard**:
  - Live 20-tablet grid view with real-time screen previews, FPS indicators, and frame bitrate.
  - Focus modal for deep inspection of any tablet with high-fps expanded preview.
  - Live tablet renaming (persisted on server and updated on device).
  - Search & filter by Tablet Name, Device ID, Model, or Active URL.
  - Active tab telemetry (displays currently viewed URL and page title).
  - Stream quality controls (adjust FPS from 1–30 and JPEG quality from 20–100% on the fly).
  - One-click screenshot capture.
- **Built-in Fleet Simulator**: Includes `simulate-tablets.js` which simulates 20 distinct tablets streaming simultaneously for testing without needing 20 physical devices in hand.

---

## 📁 System Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    20x Android Tablets                  │
│                                                         │
│  [MainActivity]                                         │
│        │                                                │
│  [PixelCopyScreenCapturer]                              │
│   • Background HandlerThread                            │
│   • PixelCopy.request(window, ...)                      │
│   • Double-buffered Bitmap pool                         │
│   • Downscale to configurable target (e.g., 960x600)    │
│   • JPEG compression (Quality 60-75)                    │
│        │                                                │
│  [RemoteViewingClient]                                  │
│   • WebSocket connection to ws://<server>:38840/ws       │
│   • Binary frame streaming (device metadata + JPEG)     │
│   • Backpressure handling (drops frames if network lag) │
│   • Device identification: unique ID, tablet name,      │
│     model, battery %, active URL, screen dimensions     │
└────────────────────────────┬────────────────────────────┘
                             │ WebSocket
                             ▼
┌─────────────────────────────────────────────────────────┐
│                  Node.js Server (:38840)                 │
│                                                         │
│  • HTTP Server: Serves Web Dashboard (HTML/CSS/JS)      │
│  • WebSocket Server (/ws):                              │
│    - Tablet Endpoint: receives registration & frames    │
│    - Dashboard Endpoint: broadcasts tablet list &       │
│      streams frames to viewing dashboards               │
│  • Device Registry: in-memory state of all tablets      │
│    (id, name, model, ip, status, fps, currentUrl, etc.) │
│  • Multiplexing: Direct binary forwarding               │
│  • Persistence: data/tablets-meta.json (custom names)   │
└────────────────────────────┬────────────────────────────┘
                             │ WebSocket & HTTP
                             ▼
┌─────────────────────────────────────────────────────────┐
│                  Admin Web Dashboard                    │
│                                                         │
│  • Responsive Grid View (All 20 tablets in real-time)   │
│  • Focus Modal (Large preview + Tuning + Screenshot)    │
│  • Live Telemetry (Battery %, URL, IP, FPS, Bitrate)    │
└─────────────────────────────────────────────────────────┘
```

---

## ⚡ Quick Start

### 1. Start the Node.js Server
From the project root:
```bash
cd server
npm install
npm start
```
The server will output:
```
🚀 SafeBrowser Remote Viewing Server running on port 38840
📱 Web Dashboard: http://localhost:38840
🔗 WebSocket Endpoints for Tablets:
   ws://192.168.1.xxx:38840/ws
```

Open your browser at **`http://localhost:38840`** to view the live dashboard.

### 2. Run the 20-Tablet Fleet Simulator
To immediately test the dashboard with 20 animated, simulated tablets:
```bash
cd server
npm run simulate
```
You will see 20 tablets connect simultaneously to the dashboard, stream live animated screens, report battery levels, and display active educational browsing URLs.

---

## 📱 Android Tablet Configuration

### Automatic Connection
By default, the Android app is configured to connect to:
- Emulator: `ws://10.0.2.2:38840/ws`
- Or your configured local network server IP: `ws://192.168.1.xxx:38840/ws`

## 🔒 Tamper-Proof & Silent Administration

To prevent students and users from disabling, interrupting, or tampering with screen streaming:
1. **Zero User-Facing UI**: There are no menus, settings, toasts, or indicators in the browser app for remote viewing. End users cannot see or access it.
2. **Locked-On Background Operation**: Streaming automatically starts on app launch and stays active whenever the browser is foregrounded. It cannot be toggled off on the device.
3. **Persistent Enterprise Storage**: Tablet identity and configuration are stored in dedicated `RemoteViewSettings`, preventing student logout or browsing data wipes from resetting device identity or connection parameters.
4. **Administrative Central Control**:
   - **Over-The-Air Policy (Central)**: The remote policy server (`REMOTE_CONFIG_URL`) can broadcast `"stream_server_url"` to all tablets automatically.
   - **ADB / MDM Command (IT Setup)**: IT administrators can configure or change the server URL via ADB or MDM broadcast without touching device menus:
     ```bash
     adb shell am broadcast -a com.yourcompany.safebrowser.SET_STREAM_SERVER --es url "ws://192.168.1.200:38840/ws"
     ```
   - **Remote Dashboard Control**: Administrators can rename tablets, tune FPS, or change quality directly from the **Node.js Web Dashboard**; tablets receive and apply these changes silently in real time.

---

## 📡 Protocol Specification

### 1. Tablet Registration (JSON)
Sent upon WebSocket connection:
```json
{
  "type": "register",
  "role": "tablet",
  "deviceId": "tablet-op01",
  "name": "Tablet 01 - Science Lab",
  "model": "OnePlus Pad 2",
  "os": "Android 14 (API 34)",
  "ip": "192.168.1.101",
  "battery": 85,
  "charging": true,
  "targetWidth": 960,
  "fps": 10,
  "quality": 70,
  "activeUrl": "https://en.wikipedia.org/wiki/Quantum_physics",
  "activeTitle": "Quantum mechanics - Wikipedia"
}
```

### 2. High-Performance Screen Frame (Binary)
Zero base64 overhead. Sent as a raw WebSocket binary message:
```
[Byte 0]         : 0x01 (Magic Frame Marker)
[Bytes 1..2]     : Device ID length L (UInt16 Big Endian)
[Bytes 3..3+L-1] : Device ID string (UTF-8)
[Bytes 3+L..3+L+7]: Timestamp (Int64 Big Endian, milliseconds)
[Bytes 3+L+8..End]: Raw JPEG image byte stream
```

### 3. Heartbeat & Telemetry (JSON)
Sent every 5 seconds by the tablet:
```json
{
  "type": "heartbeat",
  "deviceId": "tablet-op01",
  "battery": 84,
  "charging": true,
  "activeUrl": "https://en.wikipedia.org/wiki/Quantum_physics",
  "activeTitle": "Quantum mechanics - Wikipedia",
  "timestamp": 1729514000000
}
```

### 4. Server to Tablet Commands (JSON)
- **Rename**: `{"type": "rename", "name": "Tablet #01 - Updated"}`
- **Configure Stream**: `{"type": "set_config", "fps": 15, "quality": 75}`

---

## 📊 Bandwidth & Scalability Analysis (20 Tablets)

- **Target Resolution**: 960 x 600 (scaled from 2560 x 1600 tablet display).
- **Average JPEG Frame Size**: ~35 KB at Quality 65-70%.
- **Framerate**: 10 FPS per tablet.
- **Bandwidth Per Tablet**: 35 KB * 10 FPS = **350 KB/s** (~2.8 Mbps).
- **Total Fleet Bandwidth (20 Tablets)**: 350 KB/s * 20 = **~7.0 MB/s** (~56 Mbps).
- **Conclusion**: Perfectly fits within a standard 100/1000 Mbps local Wi-Fi / LAN network with plenty of headroom.
- **Backpressure Protection**: If Wi-Fi bandwidth fluctuates, `RemoteViewingClient` checks WebSocket queue size (`queueSize > 256 KB`) and drops late frames rather than buffering them, guaranteeing lowest possible latency with zero memory growth.
