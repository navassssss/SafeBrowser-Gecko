// SafeBrowser Remote Viewing Client-Side Application

const state = {
  ws: null,
  tablets: new Map(), // deviceId -> tablet object
  focusedTabletId: null,
  activeFilter: 'all', // 'all', 'online', 'offline'
  searchQuery: '',
  totalBytesReceived: 0,
  bytesInLastSecond: 0,
  throughputInterval: null,
  serverIps: [],
  currentView: 'fleetView',

  // Fines state
  fines: [],
  finesFilter: 'all',
  finesSearch: '',

  // Students state
  students: [],
  studentsSearch: '',

  // Class policies state
  blockedClasses: [],
  classStats: null,
  exceptions: [],

  // AI Vision Audits state
  aiAudits: [],
  aiAuditsFilter: 'all',
  aiAuditsSearch: '',

  // Legalized Links (Whitelist) state
  whitelist: [],

  // Comprehensive Browsing History state
  browsingHistory: [],
  historyMode: 'all', // 'all', 'tablet', 'user'
  historyTabletFilter: 'all',
  historyStudentFilter: 'all',
  historyClassFilter: 'all',
  historyDateFilter: 'all',
  historySearch: '',
  historyStats: null
};

// DOM References
const grid = document.getElementById('tabletsGrid');
const emptyState = document.getElementById('emptyState');
const statOnline = document.getElementById('statOnline');
const statTotal = document.getElementById('statTotal');
const statThroughput = document.getElementById('statThroughput');
const statAvgFps = document.getElementById('statAvgFps');
const serverIpText = document.getElementById('serverIpText');
const serverIpPill = document.getElementById('serverIpPill');
const emptyServerUrl = document.getElementById('emptyServerUrl');

const countAll = document.getElementById('countAll');
const countOnline = document.getElementById('countOnline');
const countOffline = document.getElementById('countOffline');

const searchInput = document.getElementById('searchInput');
const clearSearchBtn = document.getElementById('clearSearchBtn');

// Modal DOM References
const focusModal = document.getElementById('focusModal');
const closeModalBtn = document.getElementById('closeModalBtn');
const modalCanvas = document.getElementById('modalCanvas');
const modalTabletName = document.getElementById('modalTabletName');
const modalDeviceId = document.getElementById('modalDeviceId');
const modalStatusDot = document.getElementById('modalStatusDot');
const modalFpsBadge = document.getElementById('modalFpsBadge');
const modalResBadge = document.getElementById('modalResBadge');
const modalModel = document.getElementById('modalModel');
const modalOs = document.getElementById('modalOs');
const modalIp = document.getElementById('modalIp');
const modalBattery = document.getElementById('modalBattery');
const modalActiveTitle = document.getElementById('modalActiveTitle');
const modalActiveUrl = document.getElementById('modalActiveUrl');
const renameInput = document.getElementById('renameInput');
const saveRenameBtn = document.getElementById('saveRenameBtn');
const fpsSlider = document.getElementById('fpsSlider');
const fpsVal = document.getElementById('fpsVal');
const qualitySlider = document.getElementById('qualitySlider');
const qualityVal = document.getElementById('qualityVal');
const applyConfigBtn = document.getElementById('applyConfigBtn');
const screenshotBtn = document.getElementById('screenshotBtn');

// Screen Lock References
const modalLockBadge = document.getElementById('modalLockBadge');
const lockMessageInput = document.getElementById('lockMessageInput');
const lockTabletBtn = document.getElementById('lockTabletBtn');
const unlockTabletBtn = document.getElementById('unlockTabletBtn');

// Student in Focus Modal
const modalStudentStatusBadge = document.getElementById('modalStudentStatusBadge');
const modalStudentName = document.getElementById('modalStudentName');
const modalStudentRoll = document.getElementById('modalStudentRoll');
const modalKickStudentBtn = document.getElementById('modalKickStudentBtn');
const modalBanStudentBtn = document.getElementById('modalBanStudentBtn');

// Remote Tab References
const openTabUrlInput = document.getElementById('openTabUrlInput');
const openTabBtn = document.getElementById('openTabBtn');
const closeActiveTabBtn = document.getElementById('closeActiveTabBtn');

// Custom Popup References
const popupTitleInput = document.getElementById('popupTitleInput');
const popupMessageInput = document.getElementById('popupMessageInput');
const sendPopupBtn = document.getElementById('sendPopupBtn');

// Fleet Action References
const fleetLockBtn = document.getElementById('fleetLockBtn');
const fleetUnlockBtn = document.getElementById('fleetUnlockBtn');
const fleetMessageBtn = document.getElementById('fleetMessageBtn');
const fleetOpenTabBtn = document.getElementById('fleetOpenTabBtn');
const curfewScheduleBtn = document.getElementById('curfewScheduleBtn');
const clearOfflineBtn = document.getElementById('clearOfflineBtn');

// Navigation Tabs
const navTabs = document.querySelectorAll('.nav-tab');
const viewPanels = {
  fleetView: document.getElementById('fleetView'),
  finesView: document.getElementById('finesView'),
  studentsView: document.getElementById('studentsView'),
  aiAuditView: document.getElementById('aiAuditView'),
  browsingHistoryView: document.getElementById('browsingHistoryView')
};
const navFinesCount = document.getElementById('navFinesCount');
const navAuditCount = document.getElementById('navAuditCount');
const navHistoryCount = document.getElementById('navHistoryCount');

// Browsing History Elements
const browsingHistoryTableBody = document.getElementById('browsingHistoryTableBody');
const browsingHistoryEmptyState = document.getElementById('browsingHistoryEmptyState');
const statHistTotalVisits = document.getElementById('statHistTotalVisits');
const statHistUniqueDomains = document.getElementById('statHistUniqueDomains');
const statHistActiveTablets = document.getElementById('statHistActiveTablets');
const statHistActiveStudents = document.getElementById('statHistActiveStudents');
const histModeAllBtn = document.getElementById('histModeAllBtn');
const histModeTabletBtn = document.getElementById('histModeTabletBtn');
const histModeUserBtn = document.getElementById('histModeUserBtn');
const histModeDomainsBtn = document.getElementById('histModeDomainsBtn');
const browsingDomainsByDayContainer = document.getElementById('browsingDomainsByDayContainer');
const browsingHistoryTableWrapper = document.getElementById('browsingHistoryTableWrapper');
const histTabletSelect = document.getElementById('histTabletSelect');
const histStudentSelect = document.getElementById('histStudentSelect');
const histClassSelect = document.getElementById('histClassSelect');
const histDateSelect = document.getElementById('histDateSelect');
const histSearchInput = document.getElementById('histSearchInput');
const histResetFiltersBtn = document.getElementById('histResetFiltersBtn');
const refreshHistoryBtn = document.getElementById('refreshHistoryBtn');
const exportHistoryCsvBtn = document.getElementById('exportHistoryCsvBtn');
const histScopeBanner = document.getElementById('histScopeBanner');
const histScopeIcon = document.getElementById('histScopeIcon');
const histScopeTitle = document.getElementById('histScopeTitle');
const histScopeBadge = document.getElementById('histScopeBadge');
const histScopeStats = document.getElementById('histScopeStats');
const modalViewTabletHistoryBtn = document.getElementById('modalViewTabletHistoryBtn');

// AI Audits Elements
const aiAuditsContainer = document.getElementById('aiAuditsContainer');
const aiAuditsEmptyState = document.getElementById('aiAuditsEmptyState');
const statAiTotalImages = document.getElementById('statAiTotalImages');
const statAiViolations = document.getElementById('statAiViolations');
const statAiClean = document.getElementById('statAiClean');
const statAiActiveEngine = document.getElementById('statAiActiveEngine');
const filterAiAllCount = document.getElementById('filterAiAllCount');
const filterAiFlaggedCount = document.getElementById('filterAiFlaggedCount');
const filterAiCleanCount = document.getElementById('filterAiCleanCount');
const aiAuditSearchInput = document.getElementById('aiAuditSearchInput');
const refreshAiAuditsBtn = document.getElementById('refreshAiAuditsBtn');

// Fines Elements
const finesContainer = document.getElementById('finesContainer');
const finesEmptyState = document.getElementById('finesEmptyState');
const statPendingFines = document.getElementById('statPendingFines');
const statVerifiedFines = document.getElementById('statVerifiedFines');
const statTotalFineAmount = document.getElementById('statTotalFineAmount');
const statFinesRecovery = document.getElementById('statFinesRecovery');
const filterPendingCount = document.getElementById('filterPendingCount');
const finesSearchInput = document.getElementById('finesSearchInput');

// Students Elements
const studentsTableBody = document.getElementById('studentsTableBody');
const statTotalStudents = document.getElementById('statTotalStudents');
const statBannedStudents = document.getElementById('statBannedStudents');
const studentsSearchInput = document.getElementById('studentsSearchInput');
const openAddStudentModalBtn = document.getElementById('openAddStudentModalBtn');
const addStudentModal = document.getElementById('addStudentModal');
const closeAddStudentBtn = document.getElementById('closeAddStudentBtn');
const cancelAddStudentBtn = document.getElementById('cancelAddStudentBtn');
const addStudentForm = document.getElementById('addStudentForm');

// Edit Student Elements
const editStudentModal = document.getElementById('editStudentModal');
const closeEditStudentBtn = document.getElementById('closeEditStudentBtn');
const cancelEditStudentBtn = document.getElementById('cancelEditStudentBtn');
const editStudentForm = document.getElementById('editStudentForm');
const editStudentDeleteBtn = document.getElementById('editStudentDeleteBtn');

// Temporary Student Pass (Exception) Elements
const grantPassModal = document.getElementById('grantPassModal');
const closeGrantPassBtn = document.getElementById('closeGrantPassBtn');
const cancelGrantPassBtn = document.getElementById('cancelGrantPassBtn');
const grantPassForm = document.getElementById('grantPassForm');
const passStudentSelect = document.getElementById('passStudentSelect');
const passStudentClassInfo = document.getElementById('passStudentClassInfo');
const passExistingNotice = document.getElementById('passExistingNotice');
const passExistingDetails = document.getElementById('passExistingDetails');
const revokeExistingPassBtn = document.getElementById('revokeExistingPassBtn');
const passDurationInput = document.getElementById('passDurationInput');
const passReasonInput = document.getElementById('passReasonInput');
const openGrantPassModalTopBtn = document.getElementById('openGrantPassModalTopBtn');
const activeExceptionsContainer = document.getElementById('activeExceptionsContainer');

// Proof Zoom Elements
const proofZoomModal = document.getElementById('proofZoomModal');
const closeZoomBtn = document.getElementById('closeZoomBtn');
const zoomImage = document.getElementById('zoomImage');
const zoomTitle = document.getElementById('zoomTitle');
const zoomMeta = document.getElementById('zoomMeta');

// ============================================================
// Navigation View Switcher
// ============================================================
navTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    const viewName = tab.dataset.view;
    switchView(viewName);
  });
});

function switchView(viewName) {
  state.currentView = viewName;
  navTabs.forEach(t => t.classList.toggle('active', t.dataset.view === viewName));
  Object.keys(viewPanels).forEach(key => {
    if (viewPanels[key]) {
      viewPanels[key].style.display = (key === viewName) ? (key === 'fleetView' ? 'flex' : 'block') : 'none';
    }
  });

  const titleEl = document.getElementById('mainPageTitle');
  const subtitleEl = document.getElementById('mainPageSubtitle');
  const viewMeta = {
    fleetView: ['Devices', 'Monitor and manage your Reading Hub tablets.'],
    studentsView: ['Students', 'Manage student accounts, class restrictions, and access passes.'],
    browsingHistoryView: ['Activity history', 'Review browsing logs, tablet timelines, and domains by day.'],
    aiAuditView: ['AI reviews', 'Review screenshots flagged by the AI proctor.'],
    finesView: ['Penalties', 'Manage disciplinary penalties and account enforcement.']
  };
  if (titleEl && viewMeta[viewName]) titleEl.textContent = viewMeta[viewName][0];
  if (subtitleEl && viewMeta[viewName]) subtitleEl.textContent = viewMeta[viewName][1];

  // Notify server of view change so tablets can enter low-power standby when not watching fleet
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'view_change', view: viewName }));
  }

  if (viewName === 'finesView') {
    loadFines();
  } else if (viewName === 'studentsView') {
    loadStudents();
    loadClasses();
  } else if (viewName === 'aiAuditView') {
    loadAiAudits();
  } else if (viewName === 'browsingHistoryView') {
    loadBrowsingHistory();
  }
}

// ============================================================
// WebSocket Connection
// ============================================================
function connectWebSocket() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${location.host}/ws`;

  state.ws = new WebSocket(wsUrl);
  state.ws.binaryType = 'arraybuffer';

  state.ws.onopen = () => {
    console.log('[WebSocket] Connected to Remote Viewing Server');
    state.ws.send(JSON.stringify({ type: 'dashboard_init' }));
  };

  state.ws.onmessage = (event) => {
    if (typeof event.data === 'string') {
      handleJsonMessage(JSON.parse(event.data));
    } else if (event.data instanceof ArrayBuffer) {
      handleBinaryFrame(event.data);
    }
  };

  state.ws.onclose = () => {
    console.warn('[WebSocket] Disconnected. Reconnecting in 2s...');
    setTimeout(connectWebSocket, 2000);
  };

  state.ws.onerror = (err) => {
    console.error('[WebSocket Error]', err);
  };
}

// Handle Control Messages from Server
function handleJsonMessage(msg) {
  switch (msg.type) {
    case 'initial_state':
      state.serverIps = msg.serverIps || [];
      if (msg.blockedClasses) state.blockedClasses = msg.blockedClasses;
      if (msg.exceptions) state.exceptions = msg.exceptions;
      renderExceptions();
      updateServerIpDisplay(msg.port);
      state.tablets.clear();
      (msg.tablets || []).forEach(t => state.tablets.set(t.id, t));
      renderGrid();
      updateStats();
      loadFinesQuickCount();
      loadAiAudits();
      loadStudents();
      if (msg.browsingHistoryCount !== undefined) {
        updateHistoryBadge(msg.browsingHistoryCount);
      } else {
        loadBrowsingHistoryQuickCount();
      }
      break;

    case 'tablet_joined':
      showToast(`📱 ${msg.tablet.name} connected`);
      state.tablets.set(msg.tablet.id, msg.tablet);
      renderGrid();
      updateStats();
      break;

    case 'tablet_updated':
      state.tablets.set(msg.tablet.id, msg.tablet);
      updateTabletCardData(msg.tablet);
      if (state.focusedTabletId === msg.tablet.id) {
        populateModalData(msg.tablet);
      }
      updateStats();
      break;

    case 'tablet_heartbeat': {
      const tablet = state.tablets.get(msg.deviceId);
      if (tablet) {
        tablet.battery = msg.battery;
        tablet.charging = msg.charging;
        tablet.activeUrl = msg.activeUrl;
        tablet.activeTitle = msg.activeTitle;
        if (msg.currentUser !== undefined) tablet.currentUser = msg.currentUser;
        if (msg.isLocked !== undefined) tablet.isLocked = msg.isLocked;
        tablet.lastSeen = msg.lastSeen;
        updateTabletCardData(tablet);
        if (state.focusedTabletId === msg.deviceId) {
          populateModalData(tablet);
        }
      }
      break;
    }

    case 'active_tab_changed': {
      const tablet = state.tablets.get(msg.deviceId);
      if (tablet) {
        tablet.activeUrl = msg.activeUrl;
        tablet.activeTitle = msg.activeTitle;
        if (msg.currentUser !== undefined) tablet.currentUser = msg.currentUser;
        updateTabletCardData(tablet);
        if (state.focusedTabletId === msg.deviceId) {
          populateModalData(tablet);
        }
      }
      break;
    }

    case 'tablet_offline': {
      const tablet = state.tablets.get(msg.deviceId);
      if (tablet) {
        tablet.status = 'offline';
        tablet.fps = 0;
        showToast(`⚠️ ${tablet.name} went offline`, 'warning');
        updateTabletCardData(tablet);
        if (state.focusedTabletId === msg.deviceId) {
          modalStatusDot.className = 'status-indicator offline';
          modalFpsBadge.textContent = '0 FPS';
        }
        updateStats();
      }
      break;
    }

    case 'new_disciplinary_incident': {
      const inc = msg.incident;
      showToast(`🚨 AI Flag: ${inc.fullName} (${inc.aiAnalysis?.category || 'VIOLATION'})!`, 'warning');
      loadFinesQuickCount();
      if (state.currentView === 'finesView') {
        loadFines();
      }
      break;
    }

    case 'fine_verified': {
      const inc = msg.incident;
      showToast(`⚖️ Fine Verified: ${inc.fullName} (${inc.fineAmount})`);
      loadFinesQuickCount();
      if (state.currentView === 'finesView') {
        loadFines();
      }
      break;
    }

    case 'new_ai_audit': {
      state.aiAudits.unshift(msg.audit);
      updateAiAuditsStats();
      if (state.currentView === 'aiAuditView') {
        renderAiAudits();
      }
      break;
    }

    case 'user_banned':
    case 'user_unbanned': {
      loadStudents();
      loadFines();
      if (state.currentView === 'finesView') renderFines();
      if (state.currentView === 'aiAuditView') renderAiAudits();
      break;
    }

    case 'curfew_schedule_updated': {
      updateCurfewButtonUI(msg);
      break;
    }

    case 'class_policy_updated': {
      if (msg.blockedClasses) state.blockedClasses = msg.blockedClasses;
      if (msg.classStats) state.classStats = msg.classStats.stats || msg.classStats;
      if (msg.exceptions) state.exceptions = msg.exceptions;
      renderClassPolicyBadges();
      renderExceptions();
      renderStudents();
      break;
    }

    case 'whitelist_updated': {
      if (msg.whitelist) {
        state.whitelist = msg.whitelist;
      } else {
        loadWhitelist();
      }
      renderWhitelistTable();
      updateLegalizedBadgeCount();
      if (state.currentView === 'aiAuditView') {
        renderAiAudits();
      }
      break;
    }

    case 'new_browsing_history': {
      if (msg.entry) {
        handleNewBrowsingHistoryEntry(msg.entry);
      }
      break;
    }
  }
}

// Handle High-Performance Binary Frame
function handleBinaryFrame(buffer) {
  state.bytesInLastSecond += buffer.byteLength;
  state.totalBytesReceived += buffer.byteLength;

  const view = new DataView(buffer);
  const magic = view.getUint8(0);
  if (magic !== 0x01) return;

  const idLen = view.getUint16(1);
  const decoder = new TextDecoder('utf-8');
  const deviceIdBytes = new Uint8Array(buffer, 3, idLen);
  const deviceId = decoder.decode(deviceIdBytes);

  const headerSize = 1 + 2 + idLen + 8;
  const jpegBytes = new Uint8Array(buffer, headerSize);

  const tablet = state.tablets.get(deviceId);
  if (tablet) {
    tablet.frameCount = (tablet.frameCount || 0) + 1;
    const now = performance.now();
    if (!tablet.lastFpsTime) tablet.lastFpsTime = now;
    if (now - tablet.lastFpsTime >= 1000) {
      tablet.fps = Math.round((tablet.frameCount * 1000) / (now - tablet.lastFpsTime));
      tablet.frameCount = 0;
      tablet.lastFpsTime = now;
      const fpsElem = document.getElementById(`fps-${deviceId}`);
      if (fpsElem) {
        fpsElem.textContent = 'Live';
        fpsElem.title = `${tablet.fps} FPS`;
      }
      if (state.focusedTabletId === deviceId) {
        modalFpsBadge.textContent = `${tablet.fps} FPS`;
      }
    }
  }

  const blob = new Blob([jpegBytes], { type: 'image/jpeg' });
  if (!state.lastFrames) state.lastFrames = new Map();
  state.lastFrames.set(deviceId, blob);
  paintBlobToDevice(deviceId, blob);
}

function paintBlobToDevice(deviceId, blob) {
  if (!blob) return;
  createImageBitmap(blob).then(imgBitmap => {
    const cardCanvas = document.getElementById(`canvas-${deviceId}`);
    if (cardCanvas) {
      if (cardCanvas.width !== imgBitmap.width || cardCanvas.height !== imgBitmap.height) {
        cardCanvas.width = imgBitmap.width;
        cardCanvas.height = imgBitmap.height;
      }
      const ctx = cardCanvas.getContext('2d');
      ctx.drawImage(imgBitmap, 0, 0);

      const placeholder = document.getElementById(`placeholder-${deviceId}`);
      if (placeholder && placeholder.style.display !== 'none') {
        placeholder.style.display = 'none';
      }
    }

    if (state.focusedTabletId === deviceId && modalCanvas) {
      if (modalCanvas.width !== imgBitmap.width || modalCanvas.height !== imgBitmap.height) {
        modalCanvas.width = imgBitmap.width;
        modalCanvas.height = imgBitmap.height;
        modalResBadge.textContent = `${imgBitmap.width} x ${imgBitmap.height}`;
      }
      const mCtx = modalCanvas.getContext('2d');
      mCtx.drawImage(imgBitmap, 0, 0);
    }
  }).catch(err => {
    console.error('Failed to decode frame image:', err);
  });
}

// ============================================================
// Fleet Monitor Rendering (Online Cards + Compact Offline Table)
// ============================================================
let showAllOfflineDevices = false;

document.getElementById('toggleShowAllOfflineBtn')?.addEventListener('click', () => {
  showAllOfflineDevices = !showAllOfflineDevices;
  renderGrid();
});

function renderGrid() {
  grid.innerHTML = '';
  const offlineBody = document.getElementById('offlineDevicesTableBody');
  const offlineSection = document.getElementById('offlineDevicesSection');
  const onlineEmptyNotice = document.getElementById('onlineEmptyNotice');
  const toggleOfflineBtn = document.getElementById('toggleShowAllOfflineBtn');
  if (offlineBody) offlineBody.innerHTML = '';

  const filtered = Array.from(state.tablets.values()).filter(t => {
    if (state.searchQuery) {
      const q = state.searchQuery.toLowerCase();
      const studentName = t.currentUser?.fullName?.toLowerCase() || '';
      const studentRoll = t.currentUser?.rollNo?.toLowerCase() || '';
      const name = (t.name || '').toLowerCase();
      const id = (t.id || '').toLowerCase();
      const model = (t.model || '').toLowerCase();
      const url = (t.activeUrl || '').toLowerCase();
      const title = (t.activeTitle || '').toLowerCase();
      return name.includes(q) || id.includes(q) || model.includes(q) || url.includes(q) || title.includes(q) || studentName.includes(q) || studentRoll.includes(q);
    }
    return true;
  });

  const onlineList = filtered
    .filter(t => t.status === 'online')
    .sort((a, b) => (b.currentUser ? 1 : 0) - (a.currentUser ? 1 : 0) || (b.lastSeen || 0) - (a.lastSeen || 0) || (a.name || '').localeCompare(b.name || ''));

  const offlineList = filtered
    .filter(t => t.status !== 'online')
    .sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0) || (a.name || '').localeCompare(b.name || ''));

  if (filtered.length === 0) {
    emptyState.style.display = 'flex';
    if (onlineEmptyNotice) onlineEmptyNotice.style.display = 'none';
    if (offlineSection) offlineSection.style.display = 'none';
    return;
  }
  emptyState.style.display = 'none';

  // Render Online Cards
  if (onlineList.length === 0) {
    if (onlineEmptyNotice) onlineEmptyNotice.style.display = 'block';
  } else {
    if (onlineEmptyNotice) onlineEmptyNotice.style.display = 'none';
    onlineList.forEach(tablet => {
      const card = createTabletCard(tablet);
      grid.appendChild(card);
      if (state.lastFrames && state.lastFrames.has(tablet.id)) {
        paintBlobToDevice(tablet.id, state.lastFrames.get(tablet.id));
      }
    });
  }

  // Render Offline Devices Table
  if (offlineSection && offlineBody) {
    if (offlineList.length === 0) {
      offlineSection.style.display = 'none';
    } else {
      offlineSection.style.display = 'block';
      const limit = showAllOfflineDevices ? offlineList.length : 5;
      const visibleOffline = offlineList.slice(0, limit);

      if (toggleOfflineBtn) {
        if (offlineList.length > 5) {
          toggleOfflineBtn.style.display = 'inline-block';
          toggleOfflineBtn.textContent = showAllOfflineDevices ? 'Show less' : 'Show all';
        } else {
          toggleOfflineBtn.style.display = 'none';
        }
      }

      visibleOffline.forEach(t => {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors';
        const studentName = t.currentUser ? (t.currentUser.fullName || t.currentUser.username) : '-';
        const lastSeenStr = t.lastSeen ? formatTimeAgo(t.lastSeen) : '-';
        const batteryNum = t.battery >= 0 ? `${t.battery}%` : '-';
        const batteryColor = t.battery >= 0 && t.battery <= 25 ? 'text-amber-600' : 'text-emerald-600';

        tr.innerHTML = `
          <td class="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">
            <span class="inline-flex items-center gap-2">
              <span class="text-slate-400">📱</span>
              <span>${escapeHtml(t.name)}</span>
            </span>
          </td>
          <td class="py-2.5 px-4 text-slate-700 dark:text-slate-300">${escapeHtml(studentName)}</td>
          <td class="py-2.5 px-4 text-slate-500">${escapeHtml(lastSeenStr)}</td>
          <td class="py-2.5 px-4 font-mono font-semibold ${batteryColor}">${batteryNum}</td>
          <td class="py-2.5 px-4 text-right">
            <button type="button" class="text-slate-400 hover:text-slate-700 dark:hover:text-white px-2 py-0.5 rounded font-bold" onclick="event.stopPropagation(); viewTabletHistory('${t.id}')" title="View History">•••</button>
          </td>
        `;
        tr.addEventListener('click', () => openFocusModal(t.id));
        offlineBody.appendChild(tr);
      });
    }
  }
}

/**
 * Formats tablet active tab details for clean, real-time display.
 * Normalizes internal URLs and infers readable titles when needed.
 */
function formatTabDisplay(url, title) {
  let rawUrl = (url || '').trim();
  let rawTitle = (title || '').trim();

  // Normalize data URLs / New Tab
  if (rawUrl.startsWith('data:') || rawUrl.includes('safebrowser://ntp') || rawUrl.includes('launcher.html') || rawUrl === 'safebrowser://newtab') {
    return {
      title: (!rawTitle || rawTitle.startsWith('data:') || rawTitle === rawUrl) ? 'New Tab' : rawTitle,
      displayUrl: 'safebrowser://newtab',
      fullUrl: 'safebrowser://newtab'
    };
  }

  // Normalize Digital Reading Hub Misuses / Notice Board
  if (rawUrl.includes(':38840/notice-board') || rawUrl.endsWith('/notice-board')) {
    return {
      title: (!rawTitle || rawTitle === 'New Tab' || rawTitle === rawUrl) ? 'Digital Reading Hub • Misuses' : rawTitle,
      displayUrl: 'notice-board',
      fullUrl: rawUrl
    };
  }

  if (!rawUrl || rawUrl === 'about:blank') {
    return {
      title: (!rawTitle || rawTitle === 'about:blank') ? 'New Tab' : rawTitle,
      displayUrl: 'about:blank',
      fullUrl: 'about:blank'
    };
  }

  // Clean web display URL
  let cleanDisplay = rawUrl.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  if (cleanDisplay.endsWith('/')) cleanDisplay = cleanDisplay.slice(0, -1);

  // Derive human-friendly title if empty or placeholder
  let cleanTitle = rawTitle;
  if (!cleanTitle || cleanTitle === rawUrl || cleanTitle === 'about:blank' || cleanTitle === 'Loading...') {
    try {
      const u = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
      const host = u.hostname.replace(/^www\./i, '');
      const known = {
        'chatgpt.com': 'ChatGPT',
        'openai.com': 'OpenAI',
        'google.com': 'Google',
        'wikipedia.org': 'Wikipedia',
        'youtube.com': 'YouTube',
        'github.com': 'GitHub',
        'archive.org': 'Internet Archive',
        'britannica.com': 'Encyclopaedia Britannica'
      };
      for (const [kDomain, kName] of Object.entries(known)) {
        if (host === kDomain || host.endsWith('.' + kDomain)) {
          cleanTitle = kName;
          break;
        }
      }
      if (!cleanTitle || cleanTitle === rawUrl) {
        const parts = host.split('.');
        const domainName = parts.length > 2 && ['en', 'm', 'mobile', 'api', 'app', 'www', 'web'].includes(parts[0]) ? parts[1] : parts[0];
        cleanTitle = domainName.charAt(0).toUpperCase() + domainName.slice(1);
      }
    } catch (e) {
      cleanTitle = cleanDisplay;
    }
  }

  return {
    title: cleanTitle,
    displayUrl: cleanDisplay,
    fullUrl: rawUrl
  };
}

function createTabletCard(t) {
  const card = document.createElement('div');
  card.className = `tablet-card ${t.status}`;
  card.id = `card-${t.id}`;
  card.dataset.id = t.id;

  const batteryIcon = t.charging ? '⚡' : '🔋';
  const batteryNum = t.battery >= 0 ? `${t.battery}%` : '-';
  const batteryColorClass = t.battery >= 0 && t.battery <= 20 ? 'text-rose-600 dark:text-rose-400 font-bold' : (t.battery >= 0 && t.battery <= 40 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400 font-semibold');
  const tabInfo = formatTabDisplay(t.activeUrl, t.activeTitle);

  const studentName = t.currentUser ? (t.currentUser.fullName || t.currentUser.username) : 'No student logged in';
  const studentSub = t.currentUser
    ? [t.currentUser.studentClass ? `Class ${t.currentUser.studentClass}` : '', t.currentUser.rollNo ? `Roll ${String(t.currentUser.rollNo).replace(/^#/, '')}` : ''].filter(Boolean).join(' · ')
    : 'Awaiting sign-in';

  const offlineAgo = (t.status !== 'online' && t.lastSeen) ? formatTimeAgo(t.lastSeen) : '';
  const isOnline = t.status === 'online';

  card.innerHTML = `
    <div class="card-header">
      <div class="card-title-group min-w-0">
        <span class="text-slate-400 text-sm flex-shrink-0">📱</span>
        <span class="card-title" id="title-${t.id}" title="${t.name}">${escapeHtml(t.name)}</span>
        <span class="inline-flex items-center gap-1 text-[11px] font-semibold flex-shrink-0 ${isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}" id="status-pill-${t.id}">
          <span class="status-dot ${t.status}" id="dot-${t.id}"></span>
          <span>${isOnline ? 'Online' : 'Offline'}</span>
        </span>
      </div>
      <button type="button" class="text-slate-400 hover:text-slate-700 dark:hover:text-white px-1.5 py-0.5 rounded-md text-xs font-bold flex-shrink-0" onclick="event.stopPropagation(); toggleQuickLockTablet('${t.id}', ${Boolean(t.isLocked)})" title="${t.isLocked ? 'Unlock device' : 'Lock device'}">•••</button>
    </div>

    <div class="card-screen">
      <canvas class="card-canvas" id="canvas-${t.id}"></canvas>
      <div class="no-signal-placeholder" id="placeholder-${t.id}">
        <div class="w-9 h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 flex items-center justify-center text-lg shadow-2xs">${isOnline ? '📡' : '📱'}</div>
        <span class="font-semibold text-xs text-slate-700 dark:text-slate-300">${isOnline ? 'Waiting for live screen...' : 'Device offline'}</span>
        ${!isOnline && offlineAgo ? `<span class="text-[11px] text-slate-500">Last seen ${offlineAgo}</span>` : ''}
      </div>
      <div class="screen-badges" style="left:8px; right:auto;">
        <span class="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500 text-white shadow-sm" id="fps-${t.id}" style="${isOnline ? '' : 'display:none;'}">Live</span>
        <span class="badge lock-badge" id="lock-badge-${t.id}" style="${t.isLocked ? '' : 'display:none;'}">🔒 LOCKED</span>
        <span class="badge tab-lock-badge" id="tab-lock-badge-${t.id}" style="background:rgba(99,102,241,0.9);color:#fff;font-size:10px;padding:2px 6px;border-radius:4px;font-weight:700;${(t.isTabLocked || t.isAllTabsLocked) ? '' : 'display:none;'}">${t.isAllTabsLocked ? '🔒 ALL TABS' : '🔒 TAB LOCKED'}</span>
      </div>
    </div>

    <div class="card-footer">
      <div class="flex items-start justify-between gap-2 py-1">
        <div class="flex items-start gap-2 min-w-0">
          <span class="text-slate-400 text-xs mt-0.5 flex-shrink-0">👤</span>
          <div class="min-w-0">
            <div class="text-xs font-semibold ${t.currentUser ? 'text-slate-900 dark:text-white' : 'text-slate-400'} truncate" id="student-${t.id}" title="${escapeHtml(studentName)}">${escapeHtml(studentName)}</div>
            <div class="text-[11px] text-slate-500 truncate" id="student-sub-${t.id}">${escapeHtml(studentSub)}</div>
          </div>
        </div>
        <span class="battery-tag ${batteryColorClass} flex-shrink-0 mt-0.5" id="battery-${t.id}">${batteryIcon} ${batteryNum}</span>
      </div>

      <div class="flex items-start gap-2 py-1.5 border-t border-slate-100 dark:border-slate-800/70">
        <span class="text-slate-400 text-xs mt-0.5 flex-shrink-0">📄</span>
        <div class="min-w-0 flex-1">
          <div class="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate" id="tabtitle-${t.id}" title="${escapeHtml(tabInfo.title)}">${escapeHtml(tabInfo.title)}</div>
          <div class="text-[11px] text-slate-500 truncate font-mono" id="taburl-${t.id}" title="${escapeHtml(tabInfo.fullUrl)}">${escapeHtml(tabInfo.displayUrl)}</div>
        </div>
      </div>
    </div>

    <div class="card-split-actions grid grid-cols-3 text-xs font-semibold mt-1">
      <button type="button" class="py-2.5 flex items-center justify-center gap-1 text-blue-600 hover:bg-blue-50/60 dark:hover:bg-slate-800/60 transition-colors border-r border-slate-100 dark:border-slate-800" onclick="event.stopPropagation(); openFocusModal('${t.id}')">
        <span>View screen</span>
      </button>
      <button type="button" class="py-2.5 flex items-center justify-center gap-1 text-amber-600 dark:text-amber-400 hover:bg-amber-50/70 dark:hover:bg-slate-800/60 transition-colors border-r border-slate-100 dark:border-slate-800" onclick="event.stopPropagation(); openManualFineModal('${t.id}')">
        <span>⚖️</span> <span>Fine</span>
      </button>
      <button type="button" class="py-2.5 flex items-center justify-center gap-1 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 transition-colors" onclick="event.stopPropagation(); viewTabletHistory('${t.id}')">
        <span>🕒</span> <span>History</span>
      </button>
    </div>
  `;

  card.addEventListener('click', () => openFocusModal(t.id));
  return card;
}

function updateTabletCardData(t) {
  let card = document.getElementById(`card-${t.id}`);
  if (!card || t.status !== 'online') {
    renderGrid();
    return;
  }

  card.className = `tablet-card ${t.status}`;
  const isOnline = t.status === 'online';
  const statusPill = document.getElementById(`status-pill-${t.id}`);
  if (statusPill) {
    statusPill.className = `inline-flex items-center gap-1 text-[11px] font-semibold flex-shrink-0 ${isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`;
    statusPill.innerHTML = `<span class="status-dot ${t.status}" id="dot-${t.id}"></span><span>${isOnline ? 'Online' : 'Offline'}</span>`;
  }

  const title = document.getElementById(`title-${t.id}`);
  if (title) title.textContent = t.name;

  const batteryTag = document.getElementById(`battery-${t.id}`);
  if (batteryTag) {
    const batteryIcon = t.charging ? '⚡' : '🔋';
    const batteryNum = t.battery >= 0 ? `${t.battery}%` : '-';
    const batteryColorClass = t.battery >= 0 && t.battery <= 20 ? 'text-rose-600 dark:text-rose-400 font-bold' : (t.battery >= 0 && t.battery <= 40 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400 font-semibold');
    batteryTag.className = `battery-tag ${batteryColorClass} flex-shrink-0 mt-0.5`;
    batteryTag.textContent = `${batteryIcon} ${batteryNum}`;
  }

  const fpsBadge = document.getElementById(`fps-${t.id}`);
  if (fpsBadge) {
    fpsBadge.style.display = isOnline ? '' : 'none';
    fpsBadge.textContent = 'Live';
  }

  const studentTag = document.getElementById(`student-${t.id}`);
  const studentSubTag = document.getElementById(`student-sub-${t.id}`);
  const studentName = t.currentUser ? (t.currentUser.fullName || t.currentUser.username) : 'No student logged in';
  const studentSub = t.currentUser
    ? [t.currentUser.studentClass ? `Class ${t.currentUser.studentClass}` : '', t.currentUser.rollNo ? `Roll ${String(t.currentUser.rollNo).replace(/^#/, '')}` : ''].filter(Boolean).join(' · ')
    : 'Awaiting sign-in';
  if (studentTag) {
    studentTag.className = `text-xs font-semibold ${t.currentUser ? 'text-slate-900 dark:text-white' : 'text-slate-400'} truncate`;
    studentTag.textContent = studentName;
    studentTag.setAttribute('title', studentName);
  }
  if (studentSubTag) {
    studentSubTag.textContent = studentSub;
  }

  // Real-time Active Tab synchronization
  const tabInfo = formatTabDisplay(t.activeUrl, t.activeTitle);
  const tabTitleEl = document.getElementById(`tabtitle-${t.id}`);
  if (tabTitleEl) {
    tabTitleEl.textContent = tabInfo.title;
    if (tabTitleEl.parentElement) tabTitleEl.parentElement.setAttribute('title', tabInfo.title);
  }
  const tabUrlEl = document.getElementById(`taburl-${t.id}`);
  if (tabUrlEl) {
    tabUrlEl.textContent = tabInfo.displayUrl;
    if (tabUrlEl.parentElement) tabUrlEl.parentElement.setAttribute('title', tabInfo.fullUrl);
  }
  const tabDotEl = document.getElementById(`tabdot-${t.id}`);
  if (tabDotEl) {
    tabDotEl.className = `tab-live-dot ${t.status === 'online' ? 'online' : ''}`;
  }

  // Legacy fallback if url-${t.id} still present
  const urlTag = document.getElementById(`url-${t.id}`);
  if (urlTag) {
    urlTag.innerHTML = `<span>🌐</span><span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(tabInfo.displayUrl)}</span>`;
  }

  const lockBadge = document.getElementById(`lock-badge-${t.id}`);
  if (lockBadge) {
    lockBadge.style.display = t.isLocked ? '' : 'none';
  }

  const tabLockBadge = document.getElementById(`tab-lock-badge-${t.id}`);
  if (tabLockBadge) {
    const isLocked = t.isTabLocked || t.isAllTabsLocked;
    tabLockBadge.style.display = isLocked ? '' : 'none';
    tabLockBadge.textContent = t.isAllTabsLocked ? '🔒 ALL TABS' : '🔒 TAB LOCKED';
  }
}

// ============================================================
// Focus / Expanded Tablet Modal
// ============================================================
function openFocusModal(deviceId) {
  state.focusedTabletId = deviceId;
  const t = state.tablets.get(deviceId);
  if (!t) return;

  // Signal server to stream this focused tablet at full frame rate (8 FPS)
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'focus_tablet', deviceId }));
  }

  populateModalData(t);
  focusModal.style.display = 'flex';
  if (state.lastFrames && state.lastFrames.has(deviceId)) {
    paintBlobToDevice(deviceId, state.lastFrames.get(deviceId));
  }
}

function formatTimeAgo(ts) {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

window.toggleQuickLockTablet = function(deviceId, currentlyLocked) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
  if (currentlyLocked) {
    state.ws.send(JSON.stringify({ type: 'unlock_tablet', deviceId }));
    showToast('🔓 Tablet unlocked');
  } else {
    state.ws.send(JSON.stringify({ type: 'lock_tablet', deviceId, message: 'This device screen has been locked by the administrator.' }));
    showToast('🔒 Tablet locked');
  }
};

function closeFocusModal() {
  // Signal server that tablet is unfocused (restore low-power grid mode / standby)
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'unfocus_tablet' }));
  }

  state.focusedTabletId = null;
  focusModal.style.display = 'none';
  const ctx = modalCanvas.getContext('2d');
  ctx.clearRect(0, 0, modalCanvas.width, modalCanvas.height);
}

function populateModalData(t) {
  modalTabletName.textContent = t.name;
  modalDeviceId.textContent = t.id;
  renameInput.value = t.name;
  modalStatusDot.className = `status-indicator ${t.status}`;
  modalFpsBadge.textContent = `${t.fps || 0} FPS`;
  modalModel.textContent = t.model || '-';
  modalOs.textContent = t.os || '-';
  modalIp.textContent = t.ip || '-';
  const bIcon = t.charging ? '⚡ Charging ' : '';
  modalBattery.textContent = t.battery >= 0 ? `${bIcon}${t.battery}%` : '-';
  const tabInfo = formatTabDisplay(t.activeUrl, t.activeTitle);
  modalActiveTitle.textContent = tabInfo.title;
  modalActiveUrl.textContent = tabInfo.displayUrl;
  modalActiveUrl.href = tabInfo.fullUrl;

  // Active student info
  const modalStudentClass = document.getElementById('modalStudentClass');
  if (t.currentUser) {
    modalStudentStatusBadge.textContent = 'Authenticated';
    modalStudentStatusBadge.className = 'badge badge-active';
    modalStudentName.textContent = t.currentUser.fullName || t.currentUser.username;
    modalStudentRoll.textContent = t.currentUser.rollNo || '-';
    if (modalStudentClass) {
      modalStudentClass.textContent = t.currentUser.studentClass ? `Class ${t.currentUser.studentClass}` : '-';
    }
    modalKickStudentBtn.style.display = 'inline-block';
    modalBanStudentBtn.style.display = 'inline-block';
  } else {
    modalStudentStatusBadge.textContent = 'No Student';
    modalStudentStatusBadge.className = 'badge';
    modalStudentName.textContent = '-';
    modalStudentRoll.textContent = '-';
    if (modalStudentClass) modalStudentClass.textContent = '-';
    modalKickStudentBtn.style.display = 'none';
    modalBanStudentBtn.style.display = 'none';
  }

  if (modalLockBadge) {
    if (t.isLocked) {
      modalLockBadge.className = 'lock-status-badge locked';
      modalLockBadge.textContent = '🔒 Locked';
    } else {
      modalLockBadge.className = 'lock-status-badge unlocked';
      modalLockBadge.textContent = 'Unlocked';
    }
  }

  const modalTabLockBadge = document.getElementById('modalTabLockBadge');
  if (modalTabLockBadge) {
    if (t.isAllTabsLocked) {
      modalTabLockBadge.className = 'text-[10px] px-2 py-0.5 rounded font-bold bg-indigo-900/80 text-indigo-200 border border-indigo-500/50';
      modalTabLockBadge.textContent = '🔒 All Tabs Locked';
    } else if (t.isTabLocked) {
      modalTabLockBadge.className = 'text-[10px] px-2 py-0.5 rounded font-bold bg-indigo-900/80 text-indigo-200 border border-indigo-500/50';
      modalTabLockBadge.textContent = '🔒 Tab Locked';
    } else {
      modalTabLockBadge.className = 'text-[10px] px-2 py-0.5 rounded font-bold bg-slate-800 text-slate-400';
      modalTabLockBadge.textContent = 'Tab Unlocked';
    }
  }

  fpsSlider.value = t.targetFps || 10;
  fpsVal.textContent = fpsSlider.value;
  qualitySlider.value = t.quality || 70;
  qualityVal.textContent = qualitySlider.value;
}

// Student Modal Actions
modalKickStudentBtn?.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  const t = state.tablets.get(state.focusedTabletId);
  if (!t || !t.currentUser) return;
  const student = t.currentUser;
  if (!confirm(`Logout student ${student.fullName} (${student.rollNo}) from this workstation?`)) return;

  fetch(`/api/tablets/${t.id}/kick-student`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Logged out remotely by administrator.' })
  }).then(r => r.json()).then(res => {
    if (res.success) {
      showToast(`Logged out student session for ${student.fullName}`);
      t.currentUser = null;
      updateTabletCardData(t);
      populateModalData(t);
    } else {
      showToast(res.error || 'Failed to logout student', 'error');
    }
  }).catch(err => {
    showToast('Network error during remote logout', 'error');
  });
});

modalBanStudentBtn?.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  const t = state.tablets.get(state.focusedTabletId);
  if (!t || !t.currentUser) return;
  const student = t.currentUser;
  const reason = prompt(`Suspend account for ${student.fullName} (${student.rollNo})?\nEnter reason:`, 'Laboratory policy violation');
  if (reason === null) return;

  fetch(`/api/users/${student.username}/ban`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason })
  }).then(r => r.json()).then(res => {
    if (res.success) {
      showToast(`🚫 Suspended student ${student.fullName}`, 'warning');
      t.currentUser = null;
      updateTabletCardData(t);
      populateModalData(t);
      loadStudents();
    } else {
      showToast(res.error || 'Failed to suspend student', 'error');
    }
  }).catch(err => {
    showToast('Network error during student suspension', 'error');
  });
});

// Rename & Config
saveRenameBtn.addEventListener('click', () => {
  const newName = renameInput.value.trim();
  if (!newName || !state.focusedTabletId) return;

  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'rename_tablet',
      deviceId: state.focusedTabletId,
      name: newName
    }));
    showToast(`Saved name: ${newName}`);
  }
});

applyConfigBtn.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  const fps = parseInt(fpsSlider.value, 10);
  const quality = parseInt(qualitySlider.value, 10);

  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'set_tablet_config',
      deviceId: state.focusedTabletId,
      fps: fps,
      quality: quality
    }));
    showToast(`Applied stream settings: ${fps} FPS, ${quality}% Quality`);
  }
});

screenshotBtn.addEventListener('click', () => {
  if (!modalCanvas) return;
  const link = document.createElement('a');
  link.download = `${state.focusedTabletId || 'tablet'}-screen-${Date.now()}.png`;
  link.href = modalCanvas.toDataURL('image/png');
  link.click();
  showToast('📸 Screenshot saved');
});

// Screen Lock Actions
lockTabletBtn?.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  const message = lockMessageInput.value.trim() || 'This device screen has been locked by the administrator.';
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'lock_tablet',
      deviceId: state.focusedTabletId,
      message: message
    }));
    showToast(`🔒 Screen lock command sent`);
  }
});

unlockTabletBtn?.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'unlock_tablet',
      deviceId: state.focusedTabletId
    }));
    showToast(`🔓 Screen unlock command sent`);
  }
});

// Remote Tab Actions
openTabBtn?.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  let url = openTabUrlInput.value.trim();
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'open_tab',
      deviceId: state.focusedTabletId,
      url: url
    }));
    showToast(`🌐 Opening tab: ${url}`);
    openTabUrlInput.value = '';
  }
});

closeActiveTabBtn?.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'close_tab',
      deviceId: state.focusedTabletId
    }));
    showToast(`❌ Close tab command sent`);
  }
});

// Tab Lock Directives
document.getElementById('lockTabBtn')?.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'lock_tab',
      deviceId: state.focusedTabletId
    }));
    showToast(`🔒 Lock active tab command sent`);
  }
});

document.getElementById('unlockTabBtn')?.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'unlock_tab',
      deviceId: state.focusedTabletId
    }));
    showToast(`🔓 Unlock active tab command sent`);
  }
});

document.getElementById('lockAllTabsBtn')?.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'lock_all_tabs',
      deviceId: state.focusedTabletId
    }));
    showToast(`🔒 Lock all tabs command sent`);
  }
});

document.getElementById('unlockAllTabsBtn')?.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'unlock_all_tabs',
      deviceId: state.focusedTabletId
    }));
    showToast(`🔓 Unlock all tabs command sent`);
  }
});

sendPopupBtn?.addEventListener('click', () => {
  if (!state.focusedTabletId) return;
  const title = popupTitleInput.value.trim() || 'System Announcement';
  const message = popupMessageInput.value.trim();
  if (!message) {
    showToast('Please enter a message', 'warning');
    return;
  }
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'send_message',
      deviceId: state.focusedTabletId,
      title: title,
      message: message
    }));
    showToast(`📢 Announcement sent to tablet`);
    popupMessageInput.value = '';
  }
});

// Fleet Actions
fleetLockBtn?.addEventListener('click', () => {
  const msg = prompt('Enter lock message (optional):\nNote: Devices will remain locked even if restarted.', 'This device screen has been locked by the administrator.');
  if (msg === null) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'fleet_lock', message: msg }));
    showToast(`🔒 Fleet lock command sent (All devices locked & persistent)`);
  }
});

fleetUnlockBtn?.addEventListener('click', () => {
  if (!confirm('Unlock all workstation screens?')) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'fleet_unlock' }));
    showToast(`🔓 Fleet unlock command sent`);
  }
});

document.getElementById('fleetLockTabsBtn')?.addEventListener('click', () => {
  if (!confirm('Lock all tabs on all workstations? Tabs cannot be closed or navigated away from.')) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'fleet_lock_all_tabs' }));
    showToast(`🔒 Fleet lock all tabs command sent`);
  }
});

document.getElementById('fleetUnlockTabsBtn')?.addEventListener('click', () => {
  if (!confirm('Unlock all tabs across all workstations?')) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'fleet_unlock_all_tabs' }));
    showToast(`🔓 Fleet unlock all tabs command sent`);
  }
});

fleetMessageBtn?.addEventListener('click', () => {
  const message = prompt('Enter announcement for all tablets:');
  if (!message || !message.trim()) return;
  const title = prompt('Enter announcement title:', 'Campus Alert') || 'Campus Alert';
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({
      type: 'fleet_message',
      title: title,
      message: message.trim()
    }));
    showToast(`📢 Announcement sent to fleet`);
  }
});

fleetOpenTabBtn?.addEventListener('click', () => {
  let url = prompt('Enter URL to open on all tablets:', 'http://localhost:38840/notice-board');
  if (!url || !url.trim()) return;
  url = url.trim();
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'fleet_open_tab', url: url }));
    showToast(`🌐 Opening ${url} on all tablets`);
  }
});

document.getElementById('fleetPushUpdateBtn')?.addEventListener('click', () => {
  if (!confirm('Prompt all online tablets to download & install the latest SafeBrowser APK now?')) return;
  fetch('/api/fleet/push-update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({})
  })
    .then(r => r.json())
    .then(data => {
      if (data.success) {
        showToast(`⬆️ Update check sent to ${data.count} online tablet(s) (v${data.versionName})`);
      } else {
        showToast(data.error || 'Failed to push update', 'error');
      }
    })
    .catch(() => showToast('Failed to push update', 'error'));
});

document.getElementById('syncGithubApkBtn')?.addEventListener('click', () => {
  showToast('🔄 Downloading latest APK from GitHub Actions...');
  fetch('/api/app/sync-github', { method: 'POST' })
    .then(r => r.json())
    .then(data => {
      if (data.success) {
        showToast(`✅ Synced SafeBrowser v${data.versionName} (Run #${data.runId}) from GitHub!`);
      } else {
        showToast(data.error || 'GitHub sync failed', 'error');
      }
    })
    .catch(() => showToast('Network error syncing from GitHub', 'error'));
});

let currentCurfewState = { enabled: true, startTime: '22:25', endTime: '06:00', extraWindows: [], message: '', isActive: false };

function formatHhmm12h(hhmm) {
  const [hStr, mStr] = String(hhmm || '00:00').split(':');
  const h = parseInt(hStr, 10);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${ampm}`;
}

function updateCurfewButtonUI(data) {
  if (!data || !curfewScheduleBtn) return;
  const sched = data.schedule || data;
  currentCurfewState = { ...sched, extraWindows: sched.extraWindows || [], isActive: Boolean(data.isActive) };
  const label = `${formatHhmm12h(sched.startTime)} - ${formatHhmm12h(sched.endTime)}`;
  const extraCount = (sched.extraWindows || []).filter(w => w.enabled !== false).length;
  const extraTag = extraCount > 0 ? ` (+${extraCount} window${extraCount > 1 ? 's' : ''})` : '';
  if (sched.enabled) {
    curfewScheduleBtn.innerHTML = data.isActive
      ? `<span>🌙</span> <span class="font-semibold text-rose-600">Block ACTIVE · ${label}${extraTag}</span> <span class="text-blue-600 font-semibold ml-1">Edit</span>`
      : `<span>🌙</span> <span>Night lock enabled · ${label}${extraTag}</span> <span class="text-blue-600 dark:text-blue-400 font-semibold ml-1">Edit</span>`;
    curfewScheduleBtn.className = 'inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer';
  } else {
    curfewScheduleBtn.innerHTML = `<span>🌙</span> <span>Night lock disabled${extraTag}</span> <span class="text-blue-600 dark:text-blue-400 font-semibold ml-1">Edit</span>`;
    curfewScheduleBtn.className = 'inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer';
  }
}

function loadCurfewSchedule() {
  fetch('/api/schedule/curfew')
    .then(r => r.json())
    .then(data => { if (data.success) updateCurfewButtonUI(data); })
    .catch(() => {});
}

// Custom Timing / Scheduled Block Modal
const curfewScheduleModal = document.getElementById('curfewScheduleModal');
const curfewScheduleForm = document.getElementById('curfewScheduleForm');
const curfewEnabledCheckbox = document.getElementById('curfewEnabledCheckbox');
const curfewStartTimeInput = document.getElementById('curfewStartTime');
const curfewEndTimeInput = document.getElementById('curfewEndTime');
const curfewMessageInput = document.getElementById('curfewMessageInput');
const extraBlockWindowsList = document.getElementById('extraBlockWindowsList');

function addExtraWindowRow(win = { label: 'Break Lock', startTime: '12:30', endTime: '13:30', enabled: true }) {
  if (!extraBlockWindowsList) return;
  const row = document.createElement('div');
  row.className = 'extra-window-row flex flex-wrap items-center gap-2 bg-slate-950 border border-slate-800 p-2 rounded-lg';
  row.innerHTML = `
    <input type="checkbox" class="extra-win-enabled accent-blue-600 w-4 h-4" ${win.enabled !== false ? 'checked' : ''} title="Enable this window">
    <input type="text" class="extra-win-label flex-1 min-w-[110px] bg-slate-900 border border-slate-700 text-white px-2 py-1 rounded text-xs outline-none" value="${escapeHtml(win.label || 'Scheduled Block')}" placeholder="Label">
    <input type="time" class="extra-win-start bg-slate-900 border border-slate-700 text-white px-2 py-1 rounded text-xs font-mono outline-none" value="${win.startTime || '12:30'}" required>
    <span class="text-slate-500">to</span>
    <input type="time" class="extra-win-end bg-slate-900 border border-slate-700 text-white px-2 py-1 rounded text-xs font-mono outline-none" value="${win.endTime || '13:30'}" required>
    <button type="button" class="remove-extra-win text-rose-400 hover:text-rose-300 px-2 py-1 font-bold" title="Remove">&times;</button>
  `;
  row.querySelector('.remove-extra-win')?.addEventListener('click', () => row.remove());
  extraBlockWindowsList.appendChild(row);
}

function openCurfewScheduleModal() {
  if (!curfewScheduleModal) return;
  if (curfewEnabledCheckbox) curfewEnabledCheckbox.checked = Boolean(currentCurfewState.enabled);
  if (curfewStartTimeInput) curfewStartTimeInput.value = currentCurfewState.startTime || '22:25';
  if (curfewEndTimeInput) curfewEndTimeInput.value = currentCurfewState.endTime || '06:00';
  if (curfewMessageInput) curfewMessageInput.value = currentCurfewState.message || '';
  if (extraBlockWindowsList) {
    extraBlockWindowsList.innerHTML = '';
    (currentCurfewState.extraWindows || []).forEach(w => addExtraWindowRow(w));
  }
  curfewScheduleModal.style.display = 'flex';
}

function closeCurfewScheduleModal() {
  if (curfewScheduleModal) curfewScheduleModal.style.display = 'none';
}

curfewScheduleBtn?.addEventListener('click', openCurfewScheduleModal);
document.getElementById('closeCurfewModalBtn')?.addEventListener('click', closeCurfewScheduleModal);
document.getElementById('cancelCurfewModalBtn')?.addEventListener('click', closeCurfewScheduleModal);
document.getElementById('addExtraWindowBtn')?.addEventListener('click', () => addExtraWindowRow());
curfewScheduleModal?.addEventListener('click', (e) => {
  if (e.target === curfewScheduleModal) closeCurfewScheduleModal();
});

curfewScheduleForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const extraWindows = Array.from(document.querySelectorAll('.extra-window-row')).map((row, idx) => ({
    id: `win-${idx + 1}`,
    enabled: Boolean(row.querySelector('.extra-win-enabled')?.checked),
    label: row.querySelector('.extra-win-label')?.value?.trim() || 'Scheduled Block',
    startTime: row.querySelector('.extra-win-start')?.value || '12:30',
    endTime: row.querySelector('.extra-win-end')?.value || '13:30'
  }));

  fetch('/api/schedule/curfew', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      enabled: Boolean(curfewEnabledCheckbox?.checked),
      startTime: curfewStartTimeInput?.value || '22:25',
      endTime: curfewEndTimeInput?.value || '06:00',
      message: curfewMessageInput?.value || '',
      extraWindows
    })
  })
    .then(r => r.json())
    .then(data => {
      if (data.success) {
        updateCurfewButtonUI(data);
        closeCurfewScheduleModal();
        showToast('🌙 Block timing schedule saved & applied');
      } else {
        showToast(data.error || 'Failed to save schedule', 'error');
      }
    })
    .catch(() => showToast('Failed to update block schedule', 'error'));
});

loadCurfewSchedule();

// ============================================================
// Manual Fine from Current Frame Modal
// ============================================================
const manualFineModal = document.getElementById('manualFineModal');
const manualFineForm = document.getElementById('manualFineForm');
let pendingManualSnapshotBase64 = '';

function captureFrameBase64ForDevice(deviceId) {
  return new Promise(resolve => {
    if (state.focusedTabletId === deviceId && modalCanvas && modalCanvas.width > 0 && modalCanvas.height > 0) {
      try {
        resolve(modalCanvas.toDataURL('image/jpeg', 0.88));
        return;
      } catch (e) {}
    }
    const cardCanvas = document.getElementById(`canvas-${deviceId}`);
    if (cardCanvas && cardCanvas.width > 0 && cardCanvas.height > 0) {
      try {
        resolve(cardCanvas.toDataURL('image/jpeg', 0.88));
        return;
      } catch (e) {}
    }
    const blob = state.lastFrames && state.lastFrames.get(deviceId);
    if (blob) {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result || '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
      return;
    }
    resolve('');
  });
}

async function openManualFineModal(deviceId) {
  const t = state.tablets.get(deviceId);
  if (!t) {
    showToast('Workstation not found', 'error');
    return;
  }

  document.getElementById('manualFineDeviceId').value = t.id;
  document.getElementById('manualFineUsername').value = t.currentUser?.username || 'anon';
  document.getElementById('manualFineSubtitle').textContent = `${t.name} (${t.id}) • Captured live frame`;
  document.getElementById('manualFineName').value = t.currentUser?.fullName || t.currentUser?.username || 'Guest Student';
  document.getElementById('manualFineRoll').value = t.currentUser?.rollNo || '';
  document.getElementById('manualFineClass').value = t.currentUser?.studentClass || '';

  const tabInfo = formatTabDisplay(t.activeUrl, t.activeTitle);
  document.getElementById('manualFinePageTitle').value = tabInfo.title || '';
  document.getElementById('manualFineUrl').value = tabInfo.fullUrl || '';
  document.getElementById('manualFineAmount').value = '₹500';
  document.getElementById('manualFineReason').value = '';
  document.getElementById('manualFineBanUser').checked = false;

  const previewImg = document.getElementById('manualFinePreviewImg');
  const noFrameLabel = document.getElementById('manualFineNoFrame');
  pendingManualSnapshotBase64 = await captureFrameBase64ForDevice(deviceId);

  if (pendingManualSnapshotBase64 && previewImg) {
    previewImg.src = pendingManualSnapshotBase64;
    previewImg.style.display = 'block';
    if (noFrameLabel) noFrameLabel.style.display = 'none';
  } else if (previewImg) {
    previewImg.style.display = 'none';
    if (noFrameLabel) noFrameLabel.style.display = 'inline';
  }

  if (manualFineModal) manualFineModal.style.display = 'flex';
}
window.openManualFineModal = openManualFineModal;

function closeManualFineModal() {
  if (manualFineModal) manualFineModal.style.display = 'none';
  pendingManualSnapshotBase64 = '';
}

document.getElementById('modalIssueFineBtn')?.addEventListener('click', () => {
  if (state.focusedTabletId) openManualFineModal(state.focusedTabletId);
});
document.getElementById('closeManualFineModalBtn')?.addEventListener('click', closeManualFineModal);
document.getElementById('cancelManualFineBtn')?.addEventListener('click', closeManualFineModal);
manualFineModal?.addEventListener('click', (e) => {
  if (e.target === manualFineModal) closeManualFineModal();
});

document.querySelectorAll('.manual-fine-preset').forEach(btn => {
  btn.addEventListener('click', () => {
    const input = document.getElementById('manualFineAmount');
    if (input) input.value = btn.dataset.val || '₹500';
  });
});

manualFineForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const submitBtn = document.getElementById('submitManualFineBtn');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Saving...';
  }

  const payload = {
    deviceId: document.getElementById('manualFineDeviceId').value,
    username: document.getElementById('manualFineUsername').value,
    fullName: document.getElementById('manualFineName').value.trim(),
    rollNo: document.getElementById('manualFineRoll').value.trim(),
    studentClass: document.getElementById('manualFineClass').value.trim(),
    category: document.getElementById('manualFineCategory').value,
    pageTitle: document.getElementById('manualFinePageTitle').value.trim(),
    url: document.getElementById('manualFineUrl').value.trim(),
    fineAmount: document.getElementById('manualFineAmount').value.trim(),
    reason: document.getElementById('manualFineReason').value.trim(),
    details: document.getElementById('manualFineReason').value.trim(),
    publishToBoard: document.getElementById('manualFinePublish').checked,
    closeTab: document.getElementById('manualFineCloseTab').checked,
    banUser: document.getElementById('manualFineBanUser').checked,
    snapshotBase64: pendingManualSnapshotBase64
  };

  fetch('/api/fines/manual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
    .then(r => r.json())
    .then(data => {
      if (data.success) {
        showToast(`⚖️ Fine (${payload.fineAmount}) issued for ${payload.fullName}`);
        closeManualFineModal();
        loadFinesQuickCount();
        loadFines();
        loadAiAudits();
        if (payload.banUser) loadStudents();
      } else {
        showToast(data.error || 'Failed to issue fine', 'error');
      }
    })
    .catch(() => showToast('Network error while issuing fine', 'error'))
    .finally(() => {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = '⚖️ Issue Fine & Save Evidence';
      }
    });
});

clearOfflineBtn?.addEventListener('click', () => {
  if (!confirm('Clear all offline tablet records from the dashboard?')) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'clear_offline' }));
    showToast(`🗑️ Cleared offline tablets`);
  }
});

fpsSlider.addEventListener('input', () => { fpsVal.textContent = fpsSlider.value; });
qualitySlider.addEventListener('input', () => { qualityVal.textContent = qualitySlider.value; });

closeModalBtn.addEventListener('click', closeFocusModal);
focusModal.addEventListener('click', (e) => {
  if (e.target === focusModal) closeFocusModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && focusModal.style.display === 'flex') closeFocusModal();
  if (e.key === 'Escape' && proofZoomModal.style.display === 'flex') proofZoomModal.style.display = 'none';
  if (e.key === 'Escape' && addStudentModal.style.display === 'flex') addStudentModal.style.display = 'none';
  if (e.key === 'Escape' && editStudentModal?.style.display === 'flex') editStudentModal.style.display = 'none';
  if (e.key === 'Escape' && grantPassModal?.style.display === 'flex') grantPassModal.style.display = 'none';
});

// Search & Filter Listeners (Fleet)
searchInput.addEventListener('input', (e) => {
  state.searchQuery = e.target.value.trim();
  clearSearchBtn.style.display = state.searchQuery ? 'block' : 'none';
  renderGrid();
});

clearSearchBtn.addEventListener('click', () => {
  searchInput.value = '';
  state.searchQuery = '';
  clearSearchBtn.style.display = 'none';
  renderGrid();
});

document.querySelectorAll('.filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.activeFilter = btn.dataset.filter;
    renderGrid();
  });
});

document.querySelectorAll('.layout-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.layout-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const cols = btn.dataset.cols;
    grid.className = `tablets-grid cols-${cols}`;
  });
});

// Update Overall Statistics
function updateStats() {
  const all = Array.from(state.tablets.values());
  const online = all.filter(t => t.status === 'online');
  const offline = all.filter(t => t.status !== 'online');

  statOnline.textContent = online.length;
  statTotal.textContent = all.length;
  const statOfflineEl = document.getElementById('statOffline');
  if (statOfflineEl) statOfflineEl.textContent = offline.length;
  countAll.textContent = all.length;
  countOnline.textContent = online.length;
  countOffline.textContent = offline.length;

  let totalFps = 0;
  online.forEach(t => totalFps += (t.fps || 0));
  statAvgFps.textContent = online.length > 0 ? (totalFps / online.length).toFixed(1) : '0.0';
}

// Bandwidth throughput calculator
setInterval(() => {
  const bytes = state.bytesInLastSecond;
  state.bytesInLastSecond = 0;

  if (bytes > 1024 * 1024) {
    statThroughput.textContent = `${(bytes / (1024 * 1024)).toFixed(1)} MB/s`;
  } else {
    statThroughput.textContent = `${Math.round(bytes / 1024)} KB/s`;
  }
}, 1000);

function updateServerIpDisplay(port) {
  const primaryIp = state.serverIps[0] || location.hostname || 'localhost';
  const url = `ws://${primaryIp}:${port || 38840}/ws`;
  serverIpText.textContent = url;
  if (emptyServerUrl) emptyServerUrl.textContent = url;
}

serverIpPill.addEventListener('click', () => {
  const text = serverIpText.textContent;
  navigator.clipboard.writeText(text).then(() => {
    showToast(`📋 Copied WebSocket URL: ${text}`);
  }).catch(() => {
    prompt('Copy WebSocket URL:', text);
  });
});

// ============================================================
// Disciplinary Fines Module
// ============================================================
function loadFinesQuickCount() {
  fetch('/api/fines')
    .then(r => r.json())
    .then(data => {
      if (data.success && data.fines) {
        state.fines = data.fines;
        const pending = data.fines.filter(f => f.status === 'PENDING_REVIEW').length;
        if (pending > 0) {
          navFinesCount.textContent = pending;
          navFinesCount.style.display = 'inline-block';
        } else {
          navFinesCount.style.display = 'none';
        }
      }
    }).catch(() => {});
}

function loadFines() {
  fetch('/api/fines')
    .then(r => r.json())
    .then(data => {
      if (data.success && data.fines) {
        state.fines = data.fines;
        renderFines();
        updateFinesStats();
      }
    }).catch(err => {
      console.error('Failed loading fines:', err);
    });
}

function updateFinesStats() {
  const list = state.fines;
  const pending = list.filter(f => f.status === 'PENDING_REVIEW').length;
  const verified = list.filter(f => f.status === 'VERIFIED_FINE_ISSUED' || f.status === 'VERIFIED_PENALTY_PENDING' || f.paymentStatus === 'PAID').length;
  const paid = list.filter(f => f.paymentStatus === 'PAID').length;
  const penaltyPending = list.filter(f => /pending/i.test(f.fineAmount || '') && f.paymentStatus !== 'PAID').length;

  let totalNum = 0;
  list.forEach(f => {
    const n = parseInt(String(f.fineAmount).replace(/[^\d]/g, ''), 10) || 0;
    totalNum += n;
  });

  statPendingFines.textContent = pending;
  filterPendingCount.textContent = pending;
  const filterPenaltyPendingCount = document.getElementById('filterPenaltyPendingCount');
  if (filterPenaltyPendingCount) filterPenaltyPendingCount.textContent = penaltyPending;

  statVerifiedFines.textContent = verified;
  statTotalFineAmount.textContent = `₹${totalNum.toLocaleString('en-IN')}`;
  statFinesRecovery.textContent = list.length > 0 ? `${Math.round((paid / list.length) * 100)}%` : '0%';

  if (pending > 0) {
    navFinesCount.textContent = pending;
    navFinesCount.style.display = 'inline-block';
  } else {
    navFinesCount.style.display = 'none';
  }
}

function renderFines() {
  finesContainer.innerHTML = '';
  const filtered = state.fines.filter(f => {
    if (state.finesFilter === 'PENDING_REVIEW' && f.status !== 'PENDING_REVIEW') return false;
    if (state.finesFilter === 'PENALTY_PENDING' && (!/pending/i.test(f.fineAmount || '') || f.paymentStatus === 'PAID')) return false;
    if (state.finesFilter === 'VERIFIED_FINE_ISSUED' && (f.status !== 'VERIFIED_FINE_ISSUED' || /pending/i.test(f.fineAmount || ''))) return false;
    if (state.finesFilter === 'PAID' && f.paymentStatus !== 'PAID') return false;

    if (state.finesSearch) {
      const q = state.finesSearch.toLowerCase();
      const name = (f.fullName || '').toLowerCase();
      const roll = (f.rollNo || '').toLowerCase();
      const url = (f.url || '').toLowerCase();
      const reason = (f.reason || '').toLowerCase();
      return name.includes(q) || roll.includes(q) || url.includes(q) || reason.includes(q);
    }
    return true;
  });

  if (filtered.length === 0) {
    finesEmptyState.style.display = 'flex';
  } else {
    finesEmptyState.style.display = 'none';
  }

  filtered.forEach(f => {
    const card = createFineCard(f);
    finesContainer.appendChild(card);
  });
}

function getCategoryClass(cat) {
  switch (cat) {
    case 'GAMING': return 'cat-gaming';
    case 'SOCIAL_MEDIA': return 'cat-social';
    case 'ADULT_CONTENT': return 'cat-adult';
    case 'LEISURE_READING': return 'cat-reading';
    case 'PROXY_BYPASS': return 'cat-proxy';
    case 'AI_STUDY_TOOL': return 'cat-ai';
    case 'ACADEMIC_DISHONESTY': return 'cat-dishonesty';
    default: return 'cat-general';
  }
}

function createFineCard(f) {
  const card = document.createElement('div');
  card.className = 'fine-card';
  card.id = `fine-${f.id}`;

  const cat = f.aiAnalysis?.category || 'VIOLATION';
  const catClass = getCategoryClass(cat);
  const timeStr = new Date(f.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' ' +
                  new Date(f.timestamp).toLocaleDateString();

  const isVerified = f.status === 'VERIFIED_FINE_ISSUED' || f.status === 'VERIFIED_PENALTY_PENDING';
  const isPendingPenalty = /pending/i.test(f.fineAmount || '');
  const isPaid = f.paymentStatus === 'PAID';
  const isStudentBanned = Boolean(f.isBanned || state.students?.find(s => (s.username || '').toLowerCase() === (f.username || '').toLowerCase())?.isBanned);
  const isGuest = !f.username || f.username === 'guest.student' || f.username === 'anon';
  const aiReason = (f.aiAnalysis?.details || f.reason || f.aiAnalysis?.reason || 'Disciplinary violation detected by AI vision proctor.').trim();

  let statusBadgeHtml = '';
  if (isPaid) {
    statusBadgeHtml = `<span class="badge badge-active">✅ PAID</span>`;
  } else if (isVerified && isPendingPenalty) {
    statusBadgeHtml = `<span class="badge" style="background:#f59e0b; color:#000; font-weight:700;">⏳ PENALTY PENDING</span>`;
  } else if (isVerified) {
    statusBadgeHtml = `<span class="badge badge-suspended">⚖️ VERIFIED FINE</span>`;
  } else {
    statusBadgeHtml = `<span class="badge" style="background:#f59e0b; color:#000; font-weight:700;">🚨 PENDING REVIEW</span>`;
  }

  card.innerHTML = `
    <div class="fine-card-header">
      <div>
        <div class="fine-student-name">${f.fullName}</div>
        <div class="fine-student-roll">${f.rollNo}</div>
      </div>
      <div>${statusBadgeHtml}</div>
    </div>

    <div class="fine-card-body">
      <div class="fine-snapshot-container" title="Click to view full photographic evidence">
        <img src="${f.snapshotPath}" class="fine-snapshot-img" alt="Proof Snapshot" onerror="this.src='/snapshots/seed_game_proof.jpg'">
        <div class="fine-snapshot-overlay">
          <span>🔍 View Full Evidence</span>
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center;">
        <span class="fine-category-badge ${catClass}">${cat.replace('_', ' ')}</span>
        <span style="font-size:11px; color:var(--text-muted);">${timeStr}</span>
      </div>

      <div class="fine-reason-text">
        ${f.reason || 'Disciplinary violation detected on institutional browser.'}
      </div>

      <div class="fine-url-row" title="${f.url}">
        <span>🌐 </span><a href="${f.url}" target="_blank" class="fine-url-link">${f.pageTitle || f.url}</a>
      </div>
    </div>

    <div class="fine-card-footer">
      <div class="fine-amount-box">
        <div class="fine-amount-input-row">
          <label style="font-size:12px; color:var(--text-muted);">Penalty:</label>
          <input type="text" id="amount-${f.id}" list="penaltyPresets" value="${f.fineAmount || '₹500'}" ${isPaid ? 'disabled' : ''}>
        </div>
        ${!isPaid ? `
          <div class="penalty-quick-presets">
            <button type="button" class="preset-btn btn-pending" onclick="setPenaltyAmount('${f.id}', 'Pending')" title="Mark penalty as Pending Review">⏳ Pending</button>
            <button type="button" class="preset-btn" onclick="setPenaltyAmount('${f.id}', '₹500')">₹500</button>
            <button type="button" class="preset-btn" onclick="setPenaltyAmount('${f.id}', '₹1,000')">₹1,000</button>
          </div>
        ` : ''}
      </div>
      <div class="fine-actions flex items-center flex-wrap gap-1.5">
        ${!isVerified && !isPaid ? `
          <button class="btn btn-warning btn-sm" onclick="verifyFine('${f.id}')">⚖️ Verify & Post</button>
        ` : ''}
        ${isVerified && isPendingPenalty && !isPaid ? `
          <button class="btn btn-warning btn-sm" onclick="verifyFine('${f.id}')" title="Update penalty amount">✏️ Update</button>
        ` : ''}
        ${!isPaid && !isPendingPenalty ? `
          <button class="btn btn-primary btn-sm" onclick="markFinePaid('${f.id}')">💳 Mark Paid</button>
        ` : ''}
        ${!isGuest ? (isStudentBanned ? `
          <span class="badge badge-suspended text-[10px] font-bold py-1 px-2.5 flex items-center gap-1 shadow-sm" title="Account is currently suspended: ${escapeHtml(f.userBanReason || '')}">🚫 Banned</span>
        ` : `
          <button type="button" class="btn btn-danger btn-sm font-semibold flex items-center gap-1 shadow-sm hover:brightness-110 transition-all" onclick="banAccountFromFine('${f.id}')" title="Ban this account using AI violation reason">🚫 Ban Account</button>
        `) : ''}
        <button class="btn btn-danger-outline btn-sm" onclick="deleteFine('${f.id}')" title="Dismiss / Delete">🗑️</button>
      </div>
    </div>
  `;

  // Click image to zoom
  const snapContainer = card.querySelector('.fine-snapshot-container');
  snapContainer.addEventListener('click', () => {
    openProofZoom(f);
  });

  return card;
}

function setPenaltyAmount(id, val) {
  const input = document.getElementById(`amount-${id}`);
  if (input) input.value = val;
}
window.setPenaltyAmount = setPenaltyAmount;

function verifyFine(id) {
  const amountInput = document.getElementById(`amount-${id}`);
  const fineAmount = amountInput ? amountInput.value.trim() : '₹500';

  fetch(`/api/fines/${id}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fineAmount: fineAmount,
      publishToBoard: true,
      verifiedBy: 'Campus Administrator'
    })
  }).then(r => r.json()).then(res => {
    if (res.success) {
      showToast(`⚖️ Verified fine for ${res.incident.fullName} posted to Public Notice Board!`);
      loadFines();
    }
  });
}

function markFinePaid(id) {
  fetch(`/api/fines/${id}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentStatus: 'PAID' })
  }).then(r => r.json()).then(res => {
    if (res.success) {
      showToast('💳 Marked fine as PAID');
      loadFines();
    }
  });
}

function deleteFine(id) {
  if (!confirm('Dismiss and remove this disciplinary incident?')) return;
  fetch(`/api/fines/${id}`, { method: 'DELETE' })
    .then(r => r.json())
    .then(res => {
      if (res.success) {
        showToast('🗑️ Disciplinary record dismissed');
        loadFines();
      }
    });
}

function banAccountFromFine(id) {
  const f = state.fines.find(item => item.id === id) || (state.aiAudits || []).find(item => item.id === id);
  if (!f) {
    showToast('Disciplinary incident record not found', 'error');
    return;
  }

  const username = f.username;
  if (!username || username === 'guest.student' || username === 'anon') {
    showToast('Cannot ban anonymous or guest session without a registered student account.', 'warning');
    return;
  }

  const studentName = f.fullName || username;
  const rollNo = f.rollNo || username;

  // Exact reason produced by the AI proctor inspection
  const aiReason = (f.aiAnalysis?.details || f.reason || f.aiAnalysis?.reason || `${f.aiAnalysis?.category || 'Policy violation'} detected by AI proctor.`).trim();

  const confirmMsg = `🚨 BAN STUDENT ACCOUNT?\n\n` +
    `Student: ${studentName} (${rollNo})\n` +
    `Username / Roll: ${username}\n\n` +
    `Banned Reason (from AI Proctor):\n"${aiReason}"\n\n` +
    `This student will immediately be disconnected from their workstation and barred from future logins.\n\nProceed with ban?`;

  if (!confirm(confirmMsg)) return;

  fetch(`/api/fines/${encodeURIComponent(id)}/ban-user`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: aiReason })
  })
  .then(r => r.json())
  .then(res => {
    if (res.success) {
      showToast(`🚫 Account for ${studentName} (${username}) banned! Reason: "${aiReason}"`, 'warning');
      loadFines();
      loadStudents();
      loadAiAudits();
      if (proofZoomModal && proofZoomModal.style.display !== 'none') {
        proofZoomModal.style.display = 'none';
      }
    } else {
      showToast(res.error || 'Failed to ban student account', 'error');
    }
  })
  .catch(err => {
    console.error('Error banning student account from fine:', err);
    showToast('Network error while processing account ban', 'error');
  });
}
window.banAccountFromFine = banAccountFromFine;

// Enhanced Proof & AI Visual Inspection Zoom Modal
function openProofZoom(f) {
  zoomImage.src = f.snapshotPath || '/snapshots/seed_game_proof.jpg';
  zoomTitle.textContent = `AI Vision Inspection • ${f.fullName || f.username || 'Student'} (${f.rollNo || 'Workstation'})`;

  const ai = f.aiAnalysis || {};
  const isFlagged = Boolean(f.flagged || ai.flagged);
  const category = f.category || ai.category || 'GENERAL_WEB';
  const confidence = f.confidence || ai.confidence ? `${Math.round((f.confidence || ai.confidence) * 100)}%` : '95%';
  const engine = f.engine || ai.engine || 'Google AI Studio';
  const replyDetails = f.details || ai.details || f.reason || 'Visual inspection completed.';
  const isLegalized = isUrlLegalizedClient(f.url);
  const isStudentBanned = Boolean(f.isBanned || state.students?.find(s => (s.username || '').toLowerCase() === (f.username || '').toLowerCase())?.isBanned);
  const isGuest = !f.username || f.username === 'guest.student' || f.username === 'anon';

  zoomMeta.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; width:100%; margin-bottom:8px; flex-wrap:wrap; gap:8px;">
      <div style="display:flex; align-items:center; gap:8px;">
        <span class="badge ${isFlagged ? 'badge-suspended' : 'badge-active'}" style="font-size:12px; font-weight:700;">
          ${isFlagged ? '🚨 VIOLATION FLAGGED' : '✅ COMPLIANT / CLEAN'}
        </span>
        <span class="ai-model-tag">${engine}</span>
        ${isLegalized ?
          `<span class="badge-legalized-chip" style="font-size:11px;">🛡️ Legalized Destination</span>` :
          `<button id="zoomLegalizeBtn" class="btn-legalize-link" style="font-size:11px; padding:3px 8px;">🛡️ Legalize Link (Stop AI Audits)</button>`
        }
        ${!isGuest ? (isStudentBanned ?
          `<span class="badge badge-suspended" style="font-size:11px; padding:3px 8px;">🚫 Account Banned</span>` :
          `<button id="zoomBanAccountBtn" class="btn btn-danger btn-sm" style="font-size:11px; padding:3px 8px; font-weight:700;">🚫 Ban Account</button>`
        ) : ''}
      </div>
      <a href="${f.snapshotPath || '#'}" target="_blank" class="btn btn-outline btn-sm">🔗 Open Full Resolution</a>
    </div>

    <div class="zoom-meta-grid">
      <div class="zoom-meta-card">
        <div style="font-size:11px; color:var(--text-muted); font-weight:700; text-transform:uppercase;">Student & Workstation</div>
        <div style="font-size:13px; font-weight:600; color:#fff; margin-top:2px;">${f.fullName || f.username || 'Student'} (${f.rollNo || 'CS-LAB'})</div>
        <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">Workstation: ${f.deviceId || 'Unknown'} • ${new Date(f.timestamp).toLocaleString('en-IN')}</div>
      </div>

      <div class="zoom-meta-card">
        <div style="font-size:11px; color:var(--text-muted); font-weight:700; text-transform:uppercase;">AI Classification & Confidence</div>
        <div style="font-size:13px; font-weight:600; color:#60a5fa; margin-top:2px;">${category.replace('_', ' ')} (${confidence})</div>
        <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
          Visited: <a href="${f.url}" target="_blank" style="color:#93c5fd; text-decoration:underline;">${f.pageTitle || f.url}</a>
        </div>
      </div>

      <div class="zoom-ai-quote">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <strong style="color:#93c5fd; font-size:12px; display:flex; align-items:center; gap:6px;">
            <span>🤖</span> What the AI Replied & Concluded:
          </strong>
          <span style="font-size:11px; color:#64748b;">Automated Proctor Inspection</span>
        </div>
        <div style="font-size:13px; color:#f1f5f9; line-height:1.5; font-style:italic; background:rgba(0,0,0,0.3); padding:10px 12px; border-radius:6px; border-left:3px solid #3b82f6;">
          "${replyDetails}"
        </div>
      </div>
    </div>
  `;

  const zoomLegalizeBtn = zoomMeta.querySelector('#zoomLegalizeBtn');
  if (zoomLegalizeBtn) {
    zoomLegalizeBtn.addEventListener('click', () => {
      promptLegalizeLink(f.url, f.pageTitle);
    });
  }

  const zoomBanAccountBtn = zoomMeta.querySelector('#zoomBanAccountBtn');
  if (zoomBanAccountBtn) {
    zoomBanAccountBtn.addEventListener('click', () => {
      banAccountFromFine(f.id);
    });
  }

  proofZoomModal.style.display = 'flex';
}

closeZoomBtn.addEventListener('click', () => { proofZoomModal.style.display = 'none'; });
proofZoomModal.addEventListener('click', (e) => {
  if (e.target === proofZoomModal) proofZoomModal.style.display = 'none';
});

// ============================================================
// AI Vision Audits Module
// ============================================================
function loadAiAudits() {
  fetch('/api/ai/audits')
    .then(r => r.json())
    .then(data => {
      if (data.success && data.audits) {
        state.aiAudits = data.audits;
        renderAiAudits();
        updateAiAuditsStats();
      }
    })
    .catch(err => console.error('Failed loading AI audits:', err));
}

function updateAiAuditsStats() {
  const list = state.aiAudits || [];
  const total = list.length;
  const flagged = list.filter(a => a.flagged).length;
  const clean = total - flagged;

  if (statAiTotalImages) statAiTotalImages.textContent = total;
  if (statAiViolations) statAiViolations.textContent = flagged;
  if (statAiClean) statAiClean.textContent = clean;

  if (filterAiAllCount) filterAiAllCount.textContent = total;
  if (filterAiFlaggedCount) filterAiFlaggedCount.textContent = flagged;
  if (filterAiCleanCount) filterAiCleanCount.textContent = clean;

  if (navAuditCount) {
    if (flagged > 0) {
      navAuditCount.textContent = flagged;
      navAuditCount.style.display = 'inline-block';
    } else {
      navAuditCount.style.display = 'none';
    }
  }

  if (statAiActiveEngine) {
    fetch('/api/ai/status').then(r => r.json()).then(res => {
      if (res.success) {
        statAiActiveEngine.textContent = res.model ? `Gemini (${res.model})` : res.engine;
      }
    }).catch(() => {});
  }
}

function renderAiAudits() {
  if (!aiAuditsContainer) return;
  aiAuditsContainer.innerHTML = '';

  const list = state.aiAudits || [];
  const filtered = list.filter(a => {
    if (state.aiAuditsFilter === 'flagged' && !a.flagged) return false;
    if (state.aiAuditsFilter === 'clean' && a.flagged) return false;
    if (['GAMING', 'SOCIAL_MEDIA', 'ADULT_CONTENT', 'LEISURE_READING', 'PROXY_BYPASS'].includes(state.aiAuditsFilter)) {
      if (a.category !== state.aiAuditsFilter) return false;
    }

    if (state.aiAuditsSearch) {
      const q = state.aiAuditsSearch.toLowerCase();
      const match = (a.fullName || '').toLowerCase().includes(q) ||
                    (a.username || '').toLowerCase().includes(q) ||
                    (a.rollNo || '').toLowerCase().includes(q) ||
                    (a.url || '').toLowerCase().includes(q) ||
                    (a.pageTitle || '').toLowerCase().includes(q) ||
                    (a.category || '').toLowerCase().includes(q) ||
                    (a.details || '').toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    if (aiAuditsEmptyState) aiAuditsEmptyState.style.display = 'flex';
  } else {
    if (aiAuditsEmptyState) aiAuditsEmptyState.style.display = 'none';
  }

  filtered.forEach(audit => {
    const card = createAiAuditCard(audit);
    aiAuditsContainer.appendChild(card);
  });
}

function createAiAuditCard(a) {
  const card = document.createElement('div');
  const isFlagged = Boolean(a.flagged);
  const isLegalized = isUrlLegalizedClient(a.url);
  const isStudentBanned = Boolean(a.isBanned || state.students?.find(s => (s.username || '').toLowerCase() === (a.username || '').toLowerCase())?.isBanned);
  const isGuest = !a.username || a.username === 'guest.student' || a.username === 'anon';
  card.className = `ai-audit-card ${isFlagged ? 'flagged' : 'clean'}`;

  const timeStr = new Date(a.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' • ' +
                  new Date(a.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const category = a.category || 'GENERAL_WEB';
  const confidence = a.confidence ? `${Math.round(a.confidence * 100)}%` : '95%';
  const engine = a.engine || 'Google AI Studio';
  const reasonText = a.details || (isFlagged ? 'Violation flagged by visual inspection' : 'Standard educational browsing compliant with policies');

  card.innerHTML = `
    <div class="ai-audit-header">
      <div>
        <div class="ai-audit-student">${a.fullName || a.username || 'Student'} <span style="font-size:11px; color:var(--text-muted);">(${a.rollNo || 'CS-LAB'})</span></div>
        <div class="ai-audit-time">${timeStr} • ${a.deviceId || 'Workstation'}</div>
      </div>
      <span class="badge ${isFlagged ? 'badge-suspended' : 'badge-active'}" style="font-size:11px; font-weight:700;">
        ${isFlagged ? '🚨 FLAGGED' : '✅ CLEAN'}
      </span>
    </div>

    <div class="ai-audit-img-box" title="Click to inspect full screenshot and AI reasoning">
      <img src="${a.snapshotPath || '/snapshots/seed_game_proof.jpg'}" alt="Screen Snapshot" onerror="this.src='/snapshots/seed_game_proof.jpg'">
      <div class="ai-audit-overlay">
        <span>🔍 Click to View Full Image & AI Reply</span>
      </div>
    </div>

    <div class="ai-audit-body">
      <div class="ai-badge-row">
        <span class="ai-model-tag">${engine}</span>
        <span style="font-size:11px; color:#94a3b8; font-weight:600;">${category.replace('_', ' ')} (${confidence})</span>
      </div>

      <div class="ai-reply-box">
        <div class="ai-reply-title">💬 What AI Replied:</div>
        <div class="ai-reply-text">"${reasonText}"</div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:2px;">
        <div class="ai-url-pill" style="flex:1; min-width:0;" title="${a.url}">
          <span>🌐</span>
          <a href="${a.url}" target="_blank">${a.pageTitle || a.url}</a>
        </div>
        ${!isGuest && isFlagged ? (isStudentBanned ? `
          <span class="badge badge-suspended text-[10px] font-bold py-0.5 px-2">🚫 Banned</span>
        ` : `
          <button class="btn btn-danger btn-xs font-semibold py-0.5 px-2 text-[10px] rounded hover:brightness-110" onclick="event.stopPropagation(); banAccountFromFine('${a.id}')" title="Ban account using AI reason">🚫 Ban Account</button>
        `) : ''}
        ${isLegalized ?
          `<span class="badge-legalized-chip" title="Legalized: AI snapshots skipped">🛡️ Legalized</span>` :
          `<button class="btn-legalize-link" data-url="${encodeURIComponent(a.url)}" data-title="${encodeURIComponent(a.pageTitle || '')}" title="Legalize this website: exempts domain from future AI audits">🛡️ Legalize Link</button>`
        }
      </div>
    </div>
  `;

  const imgBox = card.querySelector('.ai-audit-img-box');
  imgBox.addEventListener('click', () => {
    openProofZoom(a);
  });

  const legalizeBtn = card.querySelector('.btn-legalize-link');
  if (legalizeBtn) {
    legalizeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      promptLegalizeLink(a.url, a.pageTitle);
    });
  }

  return card;
}

// AI Audits Filters & Search Listeners
document.querySelectorAll('.ai-filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.ai-filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.aiAuditsFilter = btn.dataset.filter;
    renderAiAudits();
  });
});

aiAuditSearchInput?.addEventListener('input', (e) => {
  state.aiAuditsSearch = e.target.value.trim();
  renderAiAudits();
});

refreshAiAuditsBtn?.addEventListener('click', () => {
  loadAiAudits();
  showToast('🔄 Refreshed AI visual audit stream');
});

// Fines Filter & Search
document.querySelectorAll('.fine-filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.fine-filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.finesFilter = btn.dataset.filter;
    renderFines();
  });
});

finesSearchInput?.addEventListener('input', (e) => {
  state.finesSearch = e.target.value.trim();
  renderFines();
});

// ============================================================
// Student Directory & Class Policy Module
// ============================================================
function normalizeClass(classVal) {
  if (classVal === undefined || classVal === null) return '';
  return String(classVal).trim().toLowerCase().replace(/^class\s*/i, '');
}

function isClassBlocked(classVal) {
  if (!classVal && classVal !== 0) return false;
  const target = normalizeClass(classVal);
  if (!target) return false;
  return (state.blockedClasses || []).some(b => normalizeClass(b) === target);
}

function loadClasses() {
  fetch('/api/classes')
    .then(r => r.json())
    .then(data => {
      if (data.success) {
        state.blockedClasses = data.blockedClasses || [];
        state.classStats = data.stats || {};
        if (data.exceptions) state.exceptions = data.exceptions;
        renderClassPolicyBadges(data.classes || []);
        renderExceptions();
        renderStudents();
      }
    })
    .catch(err => console.error('Failed loading classes:', err));
}

function loadExceptions() {
  fetch('/api/classes/exceptions')
    .then(r => r.json())
    .then(data => {
      if (data.success) {
        state.exceptions = data.exceptions || [];
        renderExceptions();
        renderStudents();
      }
    })
    .catch(err => console.error('Failed loading exceptions:', err));
}

function renderExceptions() {
  if (!activeExceptionsContainer) return;
  const list = state.exceptions || [];
  if (list.length === 0) {
    activeExceptionsContainer.innerHTML = '<span class="text-slate-500 text-[11px] italic">No active passes granted</span>';
    return;
  }

  activeExceptionsContainer.innerHTML = '';
  list.forEach(ex => {
    const chip = document.createElement('div');
    chip.className = 'inline-flex items-center gap-1.5 bg-amber-950/60 border border-amber-600/60 text-amber-200 px-2.5 py-0.5 rounded-full text-[11px] shadow-sm';
    const minLeft = ex.minutesRemaining !== undefined ? ex.minutesRemaining : Math.max(0, Math.round((ex.expiresAt - Date.now()) / 60000));
    const studentName = ex.fullName || ex.username;
    chip.innerHTML = `
      <span class="font-bold text-amber-300">${studentName}</span>
      <span class="text-[10px] text-amber-400/80 font-mono">(${ex.studentClass ? 'Cl ' + ex.studentClass : 'Pass'})</span>
      <span class="font-mono text-amber-100 bg-amber-900/80 px-1.5 py-0.2 rounded font-bold">${minLeft}m left</span>
      <button type="button" class="text-amber-400 hover:text-rose-400 font-bold text-xs ml-0.5 transition-colors" title="Revoke access pass immediately" onclick="revokeStudentPass('${ex.username}')">&times;</button>
    `;
    activeExceptionsContainer.appendChild(chip);
  });
}

function renderClassPolicyBadges(classesList) {
  const container = document.getElementById('classBadgesContainer');
  if (!container) return;

  const defaultClasses = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
  const allClasses = Array.from(new Set([
    ...defaultClasses,
    ...(classesList || []),
    ...state.students.map(s => normalizeClass(s.studentClass || s.class)).filter(Boolean),
    ...(state.blockedClasses || []).map(normalizeClass)
  ])).sort((a, b) => {
    const na = parseInt(a, 10);
    const nb = parseInt(b, 10);
    if (!isNaN(na) && !isNaN(nb)) return na - nb;
    if (!isNaN(na)) return -1;
    if (!isNaN(nb)) return 1;
    return a.localeCompare(b);
  });

  container.innerHTML = '';
  allClasses.forEach(c => {
    const isBlocked = isClassBlocked(c);
    const stats = (state.classStats && state.classStats[c]) ? state.classStats[c] : null;
    const activeCount = stats ? stats.activeWorkstations : 0;
    const passCount = stats ? (stats.activeExceptions || 0) : 0;

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `class-policy-chip px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all border shadow-sm ${
      isBlocked
        ? 'bg-rose-950/70 border-rose-700/80 text-rose-200 hover:bg-rose-900 shadow-rose-950/50'
        : 'bg-slate-900 border-slate-700/80 text-slate-200 hover:border-slate-500'
    }`;
    chip.title = isBlocked
      ? `Class ${c} is BLOCKED from accessing SafeBrowser. Click to unblock.`
      : `Class ${c} is ACTIVE. Click to block browser for Class ${c}.`;

    chip.innerHTML = `
      <span>${isBlocked ? '⛔' : '🛡️'}</span>
      <span>Class ${c}</span>
      <span class="text-[9px] px-1.5 py-0.2 rounded font-mono ${
        isBlocked ? 'bg-rose-900/80 text-rose-100 font-bold' : 'bg-slate-800 text-slate-400'
      }">${isBlocked ? 'BLOCKED' : 'ACTIVE'}${activeCount > 0 ? ` • ${activeCount} online` : ''}${passCount > 0 ? ` • ⏱️ ${passCount} pass` : ''}</span>
    `;

    chip.onclick = () => toggleClassBlock(c);
    container.appendChild(chip);
  });
}

function toggleClassBlock(classVal) {
  const norm = normalizeClass(classVal);
  if (!norm) return;
  const isBlocked = isClassBlocked(norm);
  const action = isBlocked ? 'Unblock' : 'Block';
  const confirmPrompt = isBlocked
    ? `Restore SafeBrowser access for Class ${norm}?\n\nStudents in Class ${norm} will be permitted to log in.`
    : `BLOCK SafeBrowser access for Class ${norm}?\n\nAll workstations currently logged in with Class ${norm} accounts will be evicted immediately and new logins will be refused.`;

  if (!confirm(confirmPrompt)) return;

  fetch('/api/classes/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ studentClass: norm })
  })
  .then(r => r.json())
  .then(res => {
    if (res.success) {
      state.blockedClasses = res.blockedClasses || [];
      showToast(res.isBlocked ? `⛔ Class ${norm} has been BLOCKED. Active workstations evicted.` : `✅ Class ${norm} has been UNBLOCKED.`);
      loadClasses();
      loadStudents();
    } else {
      alert(res.error || 'Failed to update class policy');
    }
  })
  .catch(err => {
    console.error('Class policy update failed:', err);
    alert('Network error updating class policy.');
  });
}

function loadStudents() {
  fetch('/api/users')
    .then(r => r.json())
    .then(data => {
      if (data.success && data.users) {
        state.students = data.users;
        renderStudents();
        renderClassPolicyBadges();
      }
    }).catch(err => {
      console.error('Failed loading students:', err);
    });
}

function renderStudents() {
  studentsTableBody.innerHTML = '';
  const filtered = state.students.filter(s => {
    if (state.studentsSearch) {
      const q = state.studentsSearch.toLowerCase();
      return (s.fullName || '').toLowerCase().includes(q) ||
             (s.rollNo || '').toLowerCase().includes(q) ||
             (s.username || '').toLowerCase().includes(q) ||
             (s.studentClass || s.class || '').toLowerCase().includes(q);
    }
    return true;
  });

  const bannedCount = state.students.filter(s => s.isBanned).length;
  statTotalStudents.textContent = state.students.length;
  statBannedStudents.textContent = bannedCount;

  filtered.forEach(s => {
    const tr = document.createElement('tr');
    const statusBadge = s.isBanned
      ? `<span class="badge-suspended" title="${s.banReason}">🚫 SUSPENDED</span>`
      : `<span class="badge-active">ACTIVE</span>`;

    const banBtn = s.isBanned
      ? `<button class="btn btn-outline btn-sm hover:border-emerald-500 hover:text-emerald-400" onclick="unbanStudent('${s.id}')" title="Restore workstation access">🔓 Unban</button>`
      : `<button class="btn btn-danger-outline btn-sm hover:bg-rose-900/40" onclick="banStudentPrompt('${s.id}')" title="Suspend workstation access">🚫 Suspend</button>`;

    const adBadge = s.authProvider === 'active_directory'
      ? `<span class="inline-block text-[10px] bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700/60 px-1.5 py-0.5 rounded font-mono ml-1 font-semibold" title="Authenticated via Active Directory">AD: ${s.domain || 'Domain'}</span>`
      : '';

    const studentClass = s.studentClass || s.class || '';
    const classBlocked = isClassBlocked(studentClass);
    const pass = (state.exceptions || []).find(e => (e.username || '').toLowerCase() === (s.username || '').toLowerCase());

    let classBadge = `<span class="text-slate-500 font-mono text-[11px]">-</span>`;
    if (studentClass) {
      if (classBlocked) {
        if (pass) {
          classBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950/80 text-amber-200 border border-amber-500/80" title="Class ${studentClass} is blocked, but this student has an active pass with ${pass.minutesRemaining}m remaining">Class ${studentClass} (Pass: ${pass.minutesRemaining}m)</span>`;
        } else {
          classBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-950/80 text-rose-200 border border-rose-800" title="Class ${studentClass} is currently blocked from using SafeBrowser">Class ${studentClass} (Blocked)</span>`;
        }
      } else {
        if (pass) {
          classBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950/60 text-emerald-300 border border-emerald-800/80" title="Class ${studentClass} is permitted (Pre-authorized pass: ${pass.minutesRemaining}m)">Class ${studentClass} (Pass: ${pass.minutesRemaining}m)</span>`;
        } else {
          classBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950/60 text-emerald-300 border border-emerald-800/80" title="Class ${studentClass} is permitted">Class ${studentClass}</span>`;
        }
      }
    }

    const passBtn = pass
      ? `<button class="btn btn-outline btn-sm border-amber-500/60 text-amber-300 hover:bg-amber-500/20" onclick="openGrantPassModal('${s.username}')" title="Pass active (${pass.minutesRemaining}m remaining). Click to modify or extend.">⏱️ Pass (${pass.minutesRemaining}m)</button>`
      : `<button class="btn btn-outline btn-sm border-slate-700 hover:border-amber-500/50 hover:text-amber-300" onclick="openGrantPassModal('${s.username}')" title="Grant temporary access pass (allows student to browse during class block)">⏱️ Pass</button>`;

    tr.innerHTML = `
      <td><strong class="font-mono text-blue-400">${s.rollNo || '-'}</strong></td>
      <td class="font-medium text-white">${s.fullName || '-'}</td>
      <td>${classBadge}</td>
      <td><code class="font-mono text-slate-300">${s.username}</code>${adBadge}</td>
      <td><span style="font-weight:700; color:${s.fineCount > 0 ? '#ef4444' : '#10b981'};">${s.fineCount || 0} violations</span></td>
      <td>${statusBadge}</td>
      <td class="text-right">
        <div class="flex items-center justify-end gap-1.5">
          <button class="btn btn-outline btn-sm border-slate-700 hover:border-indigo-500 hover:text-indigo-400" onclick="viewStudentHistory('${s.username}')" title="View browsing history for ${s.fullName || s.username}">📜 History</button>
          ${passBtn}
          <button class="btn btn-outline btn-sm hover:border-blue-500 hover:text-blue-400" onclick="openEditStudentModal('${s.id}')" title="Edit account details">✏️ Edit</button>
          ${banBtn}
          <button class="btn btn-danger-outline btn-sm hover:bg-rose-900/40" onclick="deleteStudentPrompt('${s.id}')" title="Permanently delete account">🗑️ Delete</button>
        </div>
      </td>
    `;
    studentsTableBody.appendChild(tr);
  });
}

function banStudentPrompt(id) {
  const student = state.students.find(s => s.id === id);
  const name = student?.fullName || student?.username || 'this student';
  const reason = prompt(`Suspend workstation access for ${name}?\nEnter reason:`, 'Violation of laboratory safety policies.');
  if (reason === null) return;
  fetch(`/api/users/${encodeURIComponent(id)}/ban`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason })
  }).then(r => r.json()).then(res => {
    if (res.success) {
      showToast(`🚫 Suspended ${name}`, 'warning');
      loadStudents();
    }
  });
}

function unbanStudent(id) {
  fetch(`/api/users/${id}/unban`, { method: 'POST' })
    .then(r => r.json())
    .then(res => {
      if (res.success) {
        showToast('🔓 Student account unbanned and restored');
        loadStudents();
      }
    });
}

studentsSearchInput?.addEventListener('input', (e) => {
  state.studentsSearch = e.target.value.trim();
  renderStudents();
});

// Add Student Modal Handlers
openAddStudentModalBtn?.addEventListener('click', () => {
  addStudentModal.style.display = 'flex';
});

closeAddStudentBtn?.addEventListener('click', () => {
  addStudentModal.style.display = 'none';
});

cancelAddStudentBtn?.addEventListener('click', () => {
  addStudentModal.style.display = 'none';
});

addStudentModal?.addEventListener('click', (e) => {
  if (e.target === addStudentModal) addStudentModal.style.display = 'none';
});

addStudentForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const fullName = document.getElementById('newStudentFullName').value.trim();
  const rollNo = document.getElementById('newStudentRollNo').value.trim();
  const studentClass = (document.getElementById('newStudentClass')?.value || '').trim();
  const username = document.getElementById('newStudentUsername').value.trim();
  const password = document.getElementById('newStudentPassword').value;

  fetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullName, rollNo, username, password, studentClass })
  }).then(r => r.json()).then(res => {
    if (res.success) {
      showToast(`✅ Registered student ${fullName}`);
      addStudentModal.style.display = 'none';
      addStudentForm.reset();
      loadStudents();
    } else {
      alert(res.error || 'Failed registering student');
    }
  });
});

// Edit Student Modal Handlers & Functions
window.openEditStudentModal = function(id) {
  const student = state.students.find(s => s.id === id);
  if (!student) {
    showToast('Student record not found', 'error');
    return;
  }

  document.getElementById('editStudentId').value = student.id;
  document.getElementById('editStudentFullName').value = student.fullName || '';
  document.getElementById('editStudentRollNo').value = student.rollNo || '';
  document.getElementById('editStudentClass').value = student.studentClass || student.class || '';
  document.getElementById('editStudentUsername').value = student.username || '';
  document.getElementById('editStudentPassword').value = '';

  const badgeEl = document.getElementById('editStudentBadge');
  const passwordHelp = document.getElementById('editStudentPasswordHelp');
  if (student.authProvider === 'active_directory') {
    badgeEl.textContent = `Active Directory Domain Student (${student.domain || 'readinghub'})`;
    badgeEl.className = 'text-[11px] text-indigo-400 font-mono';
    if (passwordHelp) {
      passwordHelp.textContent = 'Domain account authenticated via Active Directory / TrueNAS. Setting a password here configures a local fallback password.';
    }
  } else {
    badgeEl.textContent = 'Local Database Student';
    badgeEl.className = 'text-[11px] text-emerald-400 font-mono';
    if (passwordHelp) {
      passwordHelp.textContent = 'Leave blank to preserve existing password. Enter a new password to reset.';
    }
  }

  editStudentModal.style.display = 'flex';
  document.getElementById('editStudentFullName').focus();
};

window.deleteStudentPrompt = function(id) {
  const student = state.students.find(s => s.id === id);
  const displayName = student ? `${student.fullName || student.username} (${student.rollNo || student.username})` : 'this student';

  const confirmed = confirm(`Are you sure you want to permanently delete the account for:\n\n${displayName}\n\nThis will disconnect any active workstation session and permanently remove the student from the registry.`);
  if (!confirmed) return;

  fetch(`/api/users/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  })
    .then(r => r.json())
    .then(res => {
      if (res.success) {
        showToast(res.message || `Deleted account for ${displayName}`, 'warning');
        if (editStudentModal && editStudentModal.style.display === 'flex') {
          editStudentModal.style.display = 'none';
        }
        loadStudents();
      } else {
        alert(res.error || 'Failed to delete student account.');
      }
    })
    .catch(err => {
      console.error('Delete error:', err);
      alert('Network or server error while deleting account.');
    });
};

closeEditStudentBtn?.addEventListener('click', () => {
  editStudentModal.style.display = 'none';
});

cancelEditStudentBtn?.addEventListener('click', () => {
  editStudentModal.style.display = 'none';
});

editStudentModal?.addEventListener('click', (e) => {
  if (e.target === editStudentModal) editStudentModal.style.display = 'none';
});

editStudentDeleteBtn?.addEventListener('click', () => {
  const id = document.getElementById('editStudentId').value;
  if (id) deleteStudentPrompt(id);
});

editStudentForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const id = document.getElementById('editStudentId').value;
  const fullName = document.getElementById('editStudentFullName').value.trim();
  const rollNo = document.getElementById('editStudentRollNo').value.trim();
  const studentClass = (document.getElementById('editStudentClass')?.value || '').trim();
  const username = document.getElementById('editStudentUsername').value.trim();
  const password = document.getElementById('editStudentPassword').value.trim();

  if (!fullName || !rollNo || !username) {
    alert('Full Name, Roll Number, and Username are required.');
    return;
  }

  const payload = { fullName, rollNo, username, studentClass };
  if (password) {
    payload.password = password;
  }

  const saveBtn = document.getElementById('saveEditStudentBtn');
  const originalText = saveBtn ? saveBtn.innerHTML : 'Save Changes';
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span>⏳</span> Saving...';
  }

  fetch(`/api/users/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
    .then(r => r.json())
    .then(res => {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = originalText;
      }
      if (res.success) {
        showToast(`✅ Updated account for ${fullName}`);
        editStudentModal.style.display = 'none';
        loadStudents();
      } else {
        alert(res.error || 'Failed to update student account.');
      }
    })
    .catch(err => {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = originalText;
      }
      console.error('Update error:', err);
      alert('Network or server error while updating student account.');
    });
});

// Quick Custom Class Block Listener
document.getElementById('blockCustomClassBtn')?.addEventListener('click', () => {
  const input = document.getElementById('customClassInput');
  const val = (input?.value || '').trim();
  if (!val) {
    alert('Please enter a class number or name (e.g. 5, 4, 10).');
    return;
  }
  toggleClassBlock(val);
  if (input) input.value = '';
});

document.getElementById('customClassInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    document.getElementById('blockCustomClassBtn')?.click();
  }
});

// ============================================================
// Temporary Student Access Pass (Exception) Logic
// ============================================================

window.openGrantPassModal = function(preselectedUsername) {
  if (!grantPassModal) return;

  // Populate student select
  if (passStudentSelect) {
    passStudentSelect.innerHTML = '';
    const sortedStudents = [...state.students].sort((a, b) => {
      const na = (a.fullName || a.username || '').toLowerCase();
      const nb = (b.fullName || b.username || '').toLowerCase();
      return na.localeCompare(nb);
    });

    sortedStudents.forEach(s => {
      const opt = document.createElement('option');
      opt.value = s.username;
      const sClass = s.studentClass || s.class || '';
      const roll = s.rollNo ? ` [${s.rollNo}]` : '';
      const classStr = sClass ? ` - Class ${sClass}` : '';
      const isBlocked = isClassBlocked(sClass);
      opt.textContent = `${s.fullName || s.username}${roll}${classStr}${isBlocked ? ' (Class Blocked)' : ''}`;
      passStudentSelect.appendChild(opt);
    });

    if (preselectedUsername) {
      passStudentSelect.value = preselectedUsername;
    }
  }

  // Set default duration to 30 mins
  if (passDurationInput) passDurationInput.value = 30;
  if (passReasonInput) passReasonInput.value = '';

  // Update preset buttons active state
  document.querySelectorAll('.duration-preset-btn').forEach(btn => {
    const mins = parseInt(btn.dataset.minutes, 10);
    if (mins === 30) {
      btn.classList.add('bg-amber-500/20', 'border-amber-500/60', 'text-amber-300');
      btn.classList.remove('bg-slate-950', 'text-slate-300');
    } else {
      btn.classList.remove('bg-amber-500/20', 'border-amber-500/60', 'text-amber-300');
      btn.classList.add('bg-slate-950', 'text-slate-300');
    }
  });

  updatePassModalStudentDetails();

  grantPassModal.style.display = 'flex';
};

function updatePassModalStudentDetails() {
  const uname = passStudentSelect?.value;
  if (!uname) return;

  const student = state.students.find(s => (s.username || '').toLowerCase() === uname.toLowerCase());
  const sClass = student ? (student.studentClass || student.class || '') : '';
  const isBlocked = isClassBlocked(sClass);

  if (passStudentClassInfo) {
    if (sClass) {
      passStudentClassInfo.innerHTML = `Student Class: <strong class="font-mono ${isBlocked ? 'text-rose-400 font-bold' : 'text-emerald-400'}">Class ${sClass}</strong> (${isBlocked ? 'Access Currently Blocked' : 'Access Active'})`;
    } else {
      passStudentClassInfo.innerHTML = `Student has no class assigned.`;
    }
  }

  // Check if existing pass active
  const existing = (state.exceptions || []).find(e => (e.username || '').toLowerCase() === uname.toLowerCase());
  if (existing) {
    const minLeft = existing.minutesRemaining !== undefined ? existing.minutesRemaining : Math.max(0, Math.round((existing.expiresAt - Date.now()) / 60000));
    if (passExistingNotice) passExistingNotice.classList.remove('hidden');
    if (passExistingDetails) {
      passExistingDetails.innerHTML = `Expires in <strong class="font-mono text-amber-100">${minLeft} minutes</strong>${existing.reason ? ` • Reason: <em>${existing.reason}</em>` : ''}. Granting again will renew the timer.`;
    }
  } else {
    if (passExistingNotice) passExistingNotice.classList.add('hidden');
  }
}

passStudentSelect?.addEventListener('change', updatePassModalStudentDetails);

// Duration preset buttons
document.querySelectorAll('.duration-preset-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const mins = parseInt(btn.dataset.minutes, 10);
    if (!isNaN(mins) && passDurationInput) {
      passDurationInput.value = mins;
      document.querySelectorAll('.duration-preset-btn').forEach(b => {
        b.classList.remove('bg-amber-500/20', 'border-amber-500/60', 'text-amber-300');
        b.classList.add('bg-slate-950', 'text-slate-300');
      });
      btn.classList.add('bg-amber-500/20', 'border-amber-500/60', 'text-amber-300');
      btn.classList.remove('bg-slate-950', 'text-slate-300');
    }
  });
});

passDurationInput?.addEventListener('input', () => {
  const currentVal = parseInt(passDurationInput.value, 10);
  document.querySelectorAll('.duration-preset-btn').forEach(b => {
    const mins = parseInt(b.dataset.minutes, 10);
    if (mins === currentVal) {
      b.classList.add('bg-amber-500/20', 'border-amber-500/60', 'text-amber-300');
      b.classList.remove('bg-slate-950', 'text-slate-300');
    } else {
      b.classList.remove('bg-amber-500/20', 'border-amber-500/60', 'text-amber-300');
      b.classList.add('bg-slate-950', 'text-slate-300');
    }
  });
});

// Top bar button to open pass modal
openGrantPassModalTopBtn?.addEventListener('click', () => {
  openGrantPassModal();
});

// Modal close triggers
closeGrantPassBtn?.addEventListener('click', () => {
  if (grantPassModal) grantPassModal.style.display = 'none';
});

cancelGrantPassBtn?.addEventListener('click', () => {
  if (grantPassModal) grantPassModal.style.display = 'none';
});

grantPassModal?.addEventListener('click', (e) => {
  if (e.target === grantPassModal) grantPassModal.style.display = 'none';
});

// Revoke button inside the modal
revokeExistingPassBtn?.addEventListener('click', () => {
  const uname = passStudentSelect?.value;
  if (!uname) return;
  revokeStudentPass(uname);
});

// Grant pass form submission
grantPassForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const username = passStudentSelect?.value;
  const durationMinutes = parseInt(passDurationInput?.value, 10);
  const reason = (passReasonInput?.value || '').trim();

  if (!username) {
    alert('Please select a student.');
    return;
  }
  if (isNaN(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
    alert('Please enter a duration between 1 minute and 1440 minutes (24 hours).');
    return;
  }

  const submitBtn = document.getElementById('submitGrantPassBtn');
  const origText = submitBtn ? submitBtn.innerHTML : 'Grant Pass';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span>⏳</span> Granting...';
  }

  fetch('/api/classes/exceptions/grant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, durationMinutes, reason })
  })
    .then(r => r.json())
    .then(res => {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origText;
      }
      if (res.success) {
        showToast(res.message || `Granted ${durationMinutes}m pass to ${username}`);
        if (grantPassModal) grantPassModal.style.display = 'none';
        state.exceptions = res.exceptions || [];
        renderExceptions();
        renderStudents();
        renderClassPolicyBadges();
      } else {
        alert(res.error || 'Failed to grant pass');
      }
    })
    .catch(err => {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origText;
      }
      console.error('Grant pass error:', err);
      alert('Network or server error granting pass.');
    });
});

window.revokeStudentPass = function(username) {
  if (!username) return;
  const student = state.students.find(s => (s.username || '').toLowerCase() === username.toLowerCase());
  const displayName = student ? `${student.fullName || username} (${username})` : username;
  if (!confirm(`Revoke temporary access pass for ${displayName}?\n\nIf the student is currently browsing and their class is blocked, they will be disconnected immediately.`)) {
    return;
  }

  fetch('/api/classes/exceptions/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username })
  })
    .then(r => r.json())
    .then(res => {
      if (res.success) {
        showToast(`Revoked pass for ${displayName}`, 'warning');
        state.exceptions = res.exceptions || [];
        renderExceptions();
        renderStudents();
        renderClassPolicyBadges();
        if (grantPassModal && grantPassModal.style.display === 'flex') {
          updatePassModalStudentDetails();
        }
      } else {
        alert(res.error || 'Failed to revoke pass');
      }
    })
    .catch(err => {
      console.error('Revoke pass error:', err);
      alert('Network error revoking pass.');
    });
};

// Periodic tick to refresh exception countdowns
setInterval(() => {
  if (state.exceptions && state.exceptions.length > 0) {
    const now = Date.now();
    state.exceptions.forEach(e => {
      e.secondsRemaining = Math.max(0, Math.round((e.expiresAt - now) / 1000));
      e.minutesRemaining = Math.max(0, Math.round(e.secondsRemaining / 60));
    });
    // Remove locally expired passes
    state.exceptions = state.exceptions.filter(e => e.expiresAt > now);
    renderExceptions();
    if (state.currentView === 'studentsView') {
      renderStudents();
    }
  }
}, 30000);

// Bulk CSV Import Elements
const openBulkImportBtn = document.getElementById('openBulkImportBtn');
const bulkImportModal = document.getElementById('bulkImportModal');
const closeBulkImportBtn = document.getElementById('closeBulkImportBtn');
const cancelBulkImportBtn = document.getElementById('cancelBulkImportBtn');
const bulkCsvFileInput = document.getElementById('bulkCsvFileInput');
const bulkCsvText = document.getElementById('bulkCsvText');
const submitBulkImportBtn = document.getElementById('submitBulkImportBtn');

openBulkImportBtn?.addEventListener('click', () => {
  bulkImportModal.style.display = 'flex';
});

closeBulkImportBtn?.addEventListener('click', () => {
  bulkImportModal.style.display = 'none';
});

cancelBulkImportBtn?.addEventListener('click', () => {
  bulkImportModal.style.display = 'none';
});

bulkImportModal?.addEventListener('click', (e) => {
  if (e.target === bulkImportModal) bulkImportModal.style.display = 'none';
});

bulkCsvFileInput?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) {
    const reader = new FileReader();
    reader.onload = (event) => {
      bulkCsvText.value = event.target?.result || '';
    };
    reader.readAsText(file);
  }
});

submitBulkImportBtn?.addEventListener('click', () => {
  const text = bulkCsvText.value.trim();
  if (!text) {
    alert('Please paste CSV data or choose a CSV file first.');
    return;
  }

  submitBulkImportBtn.disabled = true;
  submitBulkImportBtn.textContent = 'Importing...';

  fetch('/api/users/import/csv', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ csvText: text })
  }).then(r => r.json()).then(res => {
    submitBulkImportBtn.disabled = false;
    submitBulkImportBtn.textContent = '⚡ Import Students';
    if (res.success) {
      showToast(`📥 Successfully imported ${res.createdCount} students (${res.updatedCount || 0} updated, ${res.skippedCount || 0} skipped)`);
      bulkImportModal.style.display = 'none';
      bulkCsvText.value = '';
      if (bulkCsvFileInput) bulkCsvFileInput.value = '';
      loadStudents();
    } else {
      alert(res.error || 'Failed importing students');
    }
  }).catch(err => {
    submitBulkImportBtn.disabled = false;
    submitBulkImportBtn.textContent = '⚡ Import Students';
    alert('Import request failed: ' + err.message);
  });
});

// Google AI Studio Configuration Modal Handlers
const openAiConfigBtn = document.getElementById('openAiConfigBtn');
const aiConfigModal = document.getElementById('aiConfigModal');
const closeAiConfigBtn = document.getElementById('closeAiConfigBtn');
const cancelAiConfigBtn = document.getElementById('cancelAiConfigBtn');
const geminiApiKeyInput = document.getElementById('geminiApiKeyInput');
const geminiModelInput = document.getElementById('geminiModelInput');
const aiKeyStatusHint = document.getElementById('aiKeyStatusHint');
const toggleAiKeyVisibilityBtn = document.getElementById('toggleAiKeyVisibilityBtn');
const saveAiConfigBtn = document.getElementById('saveAiConfigBtn');
const aiTestResultBox = document.getElementById('aiTestResultBox');
const headerAiDot = document.getElementById('headerAiDot');
const headerAiLabel = document.getElementById('headerAiLabel');

function loadAiConfig() {
  fetch('/api/ai/config')
    .then(r => r.json())
    .then(data => {
      if (data.success) {
        if (data.hasKey) {
          headerAiDot?.classList.remove('offline');
          headerAiDot?.classList.add('online');
          if (headerAiLabel) headerAiLabel.textContent = `🟢 Gemini Vision (${data.model || 'Flash'})`;
          if (aiKeyStatusHint) aiKeyStatusHint.textContent = `Active Key: ${data.maskedKey} (Free Developer Tier)`;
        } else {
          headerAiDot?.classList.remove('online');
          headerAiDot?.classList.add('offline');
          if (headerAiLabel) headerAiLabel.textContent = `🤖 AI Vision (Free)`;
          if (aiKeyStatusHint) aiKeyStatusHint.textContent = `No key configured (using fast on-premise heuristics)`;
        }
        if (geminiModelInput && data.model) geminiModelInput.value = data.model;
      }
    })
    .catch(() => {});
}

openAiConfigBtn?.addEventListener('click', () => {
  aiTestResultBox.style.display = 'none';
  aiConfigModal.style.display = 'flex';
});

closeAiConfigBtn?.addEventListener('click', () => {
  aiConfigModal.style.display = 'none';
});

cancelAiConfigBtn?.addEventListener('click', () => {
  aiConfigModal.style.display = 'none';
});

aiConfigModal?.addEventListener('click', (e) => {
  if (e.target === aiConfigModal) aiConfigModal.style.display = 'none';
});

toggleAiKeyVisibilityBtn?.addEventListener('click', () => {
  if (geminiApiKeyInput.type === 'password') {
    geminiApiKeyInput.type = 'text';
    toggleAiKeyVisibilityBtn.textContent = '🔒 Hide Key';
  } else {
    geminiApiKeyInput.type = 'password';
    toggleAiKeyVisibilityBtn.textContent = '👁️ Show Key';
  }
});

saveAiConfigBtn?.addEventListener('click', () => {
  const apiKey = geminiApiKeyInput.value.trim();
  const model = geminiModelInput?.value.trim() || 'gemini-1.5-flash';

  saveAiConfigBtn.disabled = true;
  saveAiConfigBtn.textContent = 'Testing connection...';
  aiTestResultBox.style.display = 'none';

  fetch('/api/ai/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey, model })
  })
    .then(r => r.json())
    .then(data => {
      saveAiConfigBtn.disabled = false;
      saveAiConfigBtn.textContent = '⚡ Save & Test Connection';

      if (data.success) {
        if (data.testResult?.success) {
          aiTestResultBox.style.display = 'block';
          aiTestResultBox.style.background = 'rgba(16, 185, 129, 0.15)';
          aiTestResultBox.style.border = '1px solid rgba(16, 185, 129, 0.4)';
          aiTestResultBox.style.color = '#34d399';
          aiTestResultBox.innerHTML = `<strong>✅ Connected Successfully!</strong><br>${data.testResult.message}`;
          showToast(`⚡ Google AI Studio (${model}) connected & active!`);
          loadAiConfig();
          setTimeout(() => {
            aiConfigModal.style.display = 'none';
          }, 1800);
        } else if (data.testResult?.error) {
          aiTestResultBox.style.display = 'block';
          aiTestResultBox.style.background = 'rgba(239, 68, 68, 0.15)';
          aiTestResultBox.style.border = '1px solid rgba(239, 68, 68, 0.4)';
          aiTestResultBox.style.color = '#f87171';
          aiTestResultBox.innerHTML = `<strong>❌ Connection Failed:</strong><br>${data.testResult.error}`;
        } else {
          aiTestResultBox.style.display = 'block';
          aiTestResultBox.style.background = 'rgba(245, 158, 11, 0.15)';
          aiTestResultBox.style.border = '1px solid rgba(245, 158, 11, 0.4)';
          aiTestResultBox.style.color = '#fbbf24';
          aiTestResultBox.innerHTML = `Key cleared. Running in on-premise local heuristic mode.`;
          loadAiConfig();
        }
      }
    })
    .catch(err => {
      saveAiConfigBtn.disabled = false;
      saveAiConfigBtn.textContent = '⚡ Save & Test Connection';
      alert('Error saving configuration: ' + err.message);
    });
});

// Toast notification helper
function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(10px)';
    setTimeout(() => toast.remove(), 300);
  }, 3200);
}

// ============================================================
// Active Directory / TrueNAS Domain Configuration
// ============================================================
const openAdConfigBtn = document.getElementById('openAdConfigBtn');
const adConfigModal = document.getElementById('adConfigModal');
const closeAdConfigBtn = document.getElementById('closeAdConfigBtn');
const cancelAdConfigBtn = document.getElementById('cancelAdConfigBtn');
const adEnabledCheckbox = document.getElementById('adEnabledCheckbox');
const adServerInput = document.getElementById('adServerInput');
const adDomainInput = document.getElementById('adDomainInput');
const adAutoProvisionCheckbox = document.getElementById('adAutoProvisionCheckbox');
const adFallbackCheckbox = document.getElementById('adFallbackCheckbox');
const adTestResultBox = document.getElementById('adTestResultBox');
const testAdConnBtn = document.getElementById('testAdConnBtn');
const saveAdConfigBtn = document.getElementById('saveAdConfigBtn');
const adStatusDot = document.getElementById('adStatusDot');

function loadAdConfig() {
  fetch('/api/ad/config')
    .then(r => r.json())
    .then(data => {
      if (data.success && data.config) {
        const c = data.config;
        if (adEnabledCheckbox) adEnabledCheckbox.checked = Boolean(c.enabled);
        if (adServerInput) adServerInput.value = c.server || '192.168.1.50';
        if (adDomainInput) adDomainInput.value = c.domain || 'digihub';
        if (adAutoProvisionCheckbox) adAutoProvisionCheckbox.checked = c.autoProvision !== false;
        if (adFallbackCheckbox) adFallbackCheckbox.checked = c.fallbackToLocal !== false;

        if (adStatusDot) {
          if (c.enabled) {
            adStatusDot.className = 'w-2 h-2 rounded-full bg-emerald-400';
            adStatusDot.title = `Active Directory Enabled (${c.domain}@${c.server})`;
          } else {
            adStatusDot.className = 'w-2 h-2 rounded-full bg-slate-500';
            adStatusDot.title = 'Active Directory Disabled';
          }
        }
      }
    })
    .catch(() => {});
}

openAdConfigBtn?.addEventListener('click', () => {
  if (adTestResultBox) adTestResultBox.style.display = 'none';
  loadAdConfig();
  if (adConfigModal) adConfigModal.style.display = 'flex';
});

closeAdConfigBtn?.addEventListener('click', () => {
  if (adConfigModal) adConfigModal.style.display = 'none';
});

cancelAdConfigBtn?.addEventListener('click', () => {
  if (adConfigModal) adConfigModal.style.display = 'none';
});

adConfigModal?.addEventListener('click', (e) => {
  if (e.target === adConfigModal) adConfigModal.style.display = 'none';
});

testAdConnBtn?.addEventListener('click', () => {
  const server = adServerInput?.value.trim() || '192.168.1.50';
  const domain = adDomainInput?.value.trim() || 'digihub';

  testAdConnBtn.disabled = true;
  testAdConnBtn.textContent = 'Testing connection...';
  if (adTestResultBox) adTestResultBox.style.display = 'none';

  fetch('/api/ad/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ server, domain })
  })
    .then(r => r.json())
    .then(res => {
      testAdConnBtn.disabled = false;
      testAdConnBtn.innerHTML = '<span>🔌</span> Test AD Connection';
      if (adTestResultBox) {
        adTestResultBox.style.display = 'block';
        if (res.reachable || res.success) {
          adTestResultBox.style.background = 'rgba(16, 185, 129, 0.15)';
          adTestResultBox.style.border = '1px solid rgba(16, 185, 129, 0.4)';
          adTestResultBox.style.color = '#34d399';
          adTestResultBox.innerHTML = `<strong>✅ Connection Successful!</strong><br>${res.message}`;
        } else {
          adTestResultBox.style.background = 'rgba(239, 68, 68, 0.15)';
          adTestResultBox.style.border = '1px solid rgba(239, 68, 68, 0.4)';
          adTestResultBox.style.color = '#f87171';
          adTestResultBox.innerHTML = `<strong>❌ Connection Failed:</strong><br>${res.message || res.error}`;
        }
      }
    })
    .catch(err => {
      testAdConnBtn.disabled = false;
      testAdConnBtn.innerHTML = '<span>🔌</span> Test AD Connection';
      if (adTestResultBox) {
        adTestResultBox.style.display = 'block';
        adTestResultBox.style.background = 'rgba(239, 68, 68, 0.15)';
        adTestResultBox.style.border = '1px solid rgba(239, 68, 68, 0.4)';
        adTestResultBox.style.color = '#f87171';
        adTestResultBox.innerHTML = `<strong>❌ Error:</strong> ${err.message}`;
      }
    });
});

saveAdConfigBtn?.addEventListener('click', () => {
  const enabled = Boolean(adEnabledCheckbox?.checked);
  const server = adServerInput?.value.trim() || '192.168.1.50';
  const domain = adDomainInput?.value.trim() || 'digihub';
  const autoProvision = Boolean(adAutoProvisionCheckbox?.checked);
  const fallbackToLocal = Boolean(adFallbackCheckbox?.checked);

  saveAdConfigBtn.disabled = true;
  saveAdConfigBtn.textContent = 'Saving...';

  fetch('/api/ad/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled, server, domain, autoProvision, fallbackToLocal })
  })
    .then(r => r.json())
    .then(res => {
      saveAdConfigBtn.disabled = false;
      saveAdConfigBtn.innerHTML = '<span>💾</span> Save Settings';
      if (res.success) {
        showToast('🏢 Active Directory configuration saved!');
        loadAdConfig();
        if (adConfigModal) adConfigModal.style.display = 'none';
      }
    })
    .catch(err => {
      saveAdConfigBtn.disabled = false;
      saveAdConfigBtn.innerHTML = '<span>💾</span> Save Settings';
      alert('Failed saving AD configuration: ' + err.message);
    });
});

// ============================================================
// Legalized Links (Whitelist) Management
// ============================================================
const openLegalizedModalBtn = document.getElementById('openLegalizedModalBtn');
const legalizedModal = document.getElementById('legalizedModal');
const closeLegalizedModalBtn = document.getElementById('closeLegalizedModalBtn');
const doneLegalizedModalBtn = document.getElementById('doneLegalizedModalBtn');
const addLegalizedForm = document.getElementById('addLegalizedForm');
const newLegalizedUrl = document.getElementById('newLegalizedUrl');
const newLegalizedNotes = document.getElementById('newLegalizedNotes');
const legalizedDismissFinesCheckbox = document.getElementById('legalizedDismissFinesCheckbox');
const legalizedTableBody = document.getElementById('legalizedTableBody');
const legalizedCount = document.getElementById('legalizedCount');
const legalizedListCount = document.getElementById('legalizedListCount');

// Bulk Legalized DOM References
const tabLegalizeSingle = document.getElementById('tabLegalizeSingle');
const tabLegalizeBulk = document.getElementById('tabLegalizeBulk');
const addBulkLegalizedForm = document.getElementById('addBulkLegalizedForm');
const bulkLegalizedTextarea = document.getElementById('bulkLegalizedTextarea');
const bulkLegalizedNotes = document.getElementById('bulkLegalizedNotes');
const bulkLegalizedDismissFinesCheckbox = document.getElementById('bulkLegalizedDismissFinesCheckbox');
const bulkDomainCountBadge = document.getElementById('bulkDomainCountBadge');
const loadAcademicPresetsBtn = document.getElementById('loadAcademicPresetsBtn');
const bulkLegalizedFileInput = document.getElementById('bulkLegalizedFileInput');
const submitBulkLegalizeBtn = document.getElementById('submitBulkLegalizeBtn');

const ACADEMIC_PRESET_DOMAINS = [
  'w3schools.com',
  'geeksforgeeks.org',
  'developer.mozilla.org',
  'docs.python.org',
  'kotlinlang.org',
  'oracle.com',
  'docs.oracle.com',
  'stackoverflow.com',
  'github.com',
  'wikipedia.org',
  'khanacademy.org',
  'leetcode.com',
  'hackerrank.com',
  'codecademy.com',
  'mit.edu',
  'nptel.ac.in',
  'swayam.gov.in',
  'sciencedirect.com',
  'researchgate.net',
  'arxiv.org',
  'ieeexplore.ieee.org',
  'coursera.org',
  'edx.org'
];

function extractDomain(urlStr) {
  if (!urlStr) return '';
  try {
    const parsed = new URL(urlStr.startsWith('http') ? urlStr : `https://${urlStr}`);
    return parsed.hostname.replace(/^www\./i, '').toLowerCase();
  } catch (e) {
    return urlStr.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].split('?')[0].toLowerCase();
  }
}

function isUrlLegalizedClient(urlStr) {
  if (!urlStr || !state.whitelist || state.whitelist.length === 0) return false;
  const targetDomain = extractDomain(urlStr);
  const cleanUrl = urlStr.toLowerCase();

  return state.whitelist.some(item => {
    const itemDomain = (item.domain || '').toLowerCase().trim();
    if (!itemDomain) return false;
    if (targetDomain === itemDomain || targetDomain.endsWith('.' + itemDomain)) {
      return true;
    }
    if (cleanUrl.includes(itemDomain)) {
      return true;
    }
    return false;
  });
}

function loadWhitelist() {
  fetch('/api/whitelist')
    .then(r => r.json())
    .then(data => {
      if (data.success && data.whitelist) {
        state.whitelist = data.whitelist;
        renderWhitelistTable();
        updateLegalizedBadgeCount();
      }
    })
    .catch(err => console.error('Failed to load whitelist:', err));
}

function updateLegalizedBadgeCount() {
  const count = (state.whitelist || []).length;
  if (legalizedCount) legalizedCount.textContent = count;
  if (legalizedListCount) legalizedListCount.textContent = count;
}

function renderWhitelistTable() {
  if (!legalizedTableBody) return;
  legalizedTableBody.innerHTML = '';

  const list = state.whitelist || [];
  if (list.length === 0) {
    legalizedTableBody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-slate-500 font-sans italic">No legalized links defined yet. All websites will undergo AI snapshot audits.</td></tr>`;
    return;
  }

  list.forEach(item => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-900/60 transition-colors';
    const dateStr = item.addedAt ? new Date(item.addedAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : 'Preset';

    tr.innerHTML = `
      <td class="py-2.5 px-3 font-semibold text-emerald-400">
        <div class="flex items-center gap-1.5">
          <span>🌐</span>
          <span>${item.domain}</span>
        </div>
      </td>
      <td class="py-2.5 px-3 text-slate-300 font-sans text-xs max-w-xs truncate" title="${item.notes || ''}">
        ${item.notes || '<span class="text-slate-600 italic">No notes</span>'}
      </td>
      <td class="py-2.5 px-3 text-slate-500 text-[10px]">
        ${dateStr}
      </td>
      <td class="py-2.5 px-3 text-right">
        <button class="btn-remove-whitelist bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border border-rose-800/60 px-2.5 py-1 rounded text-[10px] font-sans font-semibold transition-all" data-id="${item.id}" data-domain="${item.domain}">
          Revoke
        </button>
      </td>
    `;
    legalizedTableBody.appendChild(tr);
  });

  legalizedTableBody.querySelectorAll('.btn-remove-whitelist').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const domain = btn.dataset.domain;
      deleteLegalizedLink(id, domain);
    });
  });
}

async function promptLegalizeLink(url, title) {
  const domain = extractDomain(url);
  if (!domain) {
    alert('Invalid or empty URL.');
    return;
  }

  const confirmMsg = `Legalize "${domain}" as an approved academic destination?\n\nThis will:\n1. Stop all automated AI snapshots on real tablets for this website.\n2. Automatically dismiss pending disciplinary fines associated with this website.`;
  if (!confirm(confirmMsg)) return;

  try {
    const res = await fetch('/api/whitelist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: url,
        domain: domain,
        notes: `Legalized from AI audit: ${title || domain}`,
        dismissFines: true
      })
    });
    const data = await res.json();
    if (data.success) {
      showToast(`🛡️ Legalized "${domain}"! Dismissed ${data.dismissedFines || 0} pending fines.`);
      state.whitelist = data.whitelist || [];
      renderWhitelistTable();
      updateLegalizedBadgeCount();
      renderAiAudits();
      loadFines();
      loadFinesQuickCount();
      if (proofZoomModal.style.display !== 'none') {
        proofZoomModal.style.display = 'none';
      }
    } else {
      alert(data.error || 'Failed to legalize link.');
    }
  } catch (err) {
    console.error('Error legalizing link:', err);
    alert('Failed to legalize link: ' + err.message);
  }
}

async function deleteLegalizedLink(id, domain) {
  if (!confirm(`Revoke legalized status for "${domain}"?\n\nReal tablets will resume taking 10-second AI snapshots when visiting this site.`)) return;

  try {
    const res = await fetch(`/api/whitelist/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    const data = await res.json();
    if (data.success) {
      showToast(`Revoked "${domain}" from whitelist`);
      state.whitelist = data.whitelist || [];
      renderWhitelistTable();
      updateLegalizedBadgeCount();
      renderAiAudits();
    } else {
      alert(data.error || 'Failed to remove legalized link.');
    }
  } catch (err) {
    console.error('Error removing whitelist item:', err);
    alert('Failed to revoke: ' + err.message);
  }
}

// Event Listeners for Legalized Modal
openLegalizedModalBtn?.addEventListener('click', () => {
  if (legalizedModal) {
    loadWhitelist();
    legalizedModal.style.display = 'flex';
  }
});

closeLegalizedModalBtn?.addEventListener('click', () => {
  if (legalizedModal) legalizedModal.style.display = 'none';
});

doneLegalizedModalBtn?.addEventListener('click', () => {
  if (legalizedModal) legalizedModal.style.display = 'none';
});

legalizedModal?.addEventListener('click', (e) => {
  if (e.target === legalizedModal) legalizedModal.style.display = 'none';
});

addLegalizedForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawUrl = newLegalizedUrl.value.trim();
  const notes = newLegalizedNotes.value.trim();
  const dismissFines = legalizedDismissFinesCheckbox ? legalizedDismissFinesCheckbox.checked : true;

  if (!rawUrl) return;

  try {
    const res = await fetch('/api/whitelist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: rawUrl,
        notes: notes || undefined,
        dismissFines
      })
    });
    const data = await res.json();
    if (data.success) {
      showToast(`🛡️ Legalized domain: ${data.item.domain}`);
      state.whitelist = data.whitelist || [];
      renderWhitelistTable();
      updateLegalizedBadgeCount();
      renderAiAudits();
      loadFines();
      loadFinesQuickCount();
      newLegalizedUrl.value = '';
      newLegalizedNotes.value = '';
    } else {
      alert(data.error || 'Failed to legalize domain.');
    }
  } catch (err) {
    console.error('Error adding whitelist entry:', err);
    alert('Error adding legalized domain: ' + err.message);
  }
});

// Mode Tabs: Single vs Bulk
tabLegalizeSingle?.addEventListener('click', () => {
  tabLegalizeSingle.classList.add('active');
  tabLegalizeBulk?.classList.remove('active');
  if (addLegalizedForm) addLegalizedForm.style.display = 'flex';
  if (addBulkLegalizedForm) addBulkLegalizedForm.style.display = 'none';
});

tabLegalizeBulk?.addEventListener('click', () => {
  tabLegalizeBulk?.classList.add('active');
  tabLegalizeSingle?.classList.remove('active');
  if (addLegalizedForm) addLegalizedForm.style.display = 'none';
  if (addBulkLegalizedForm) addBulkLegalizedForm.style.display = 'flex';
  updateBulkCount();
});

function parseDomainsFromText(text) {
  if (!text) return [];
  const lines = text.split(/[\r\n,;]+/);
  const domains = [];
  lines.forEach(l => {
    const trimmed = l.trim();
    if (trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('//')) {
      const d = extractDomain(trimmed);
      if (d && d.length >= 3 && d.includes('.') && !domains.includes(d)) {
        domains.push(d);
      }
    }
  });
  return domains;
}

function updateBulkCount() {
  if (!bulkLegalizedTextarea || !bulkDomainCountBadge) return;
  const list = parseDomainsFromText(bulkLegalizedTextarea.value);
  bulkDomainCountBadge.textContent = list.length;
}

bulkLegalizedTextarea?.addEventListener('input', updateBulkCount);

loadAcademicPresetsBtn?.addEventListener('click', () => {
  if (!bulkLegalizedTextarea) return;
  const existing = parseDomainsFromText(bulkLegalizedTextarea.value);
  const combined = Array.from(new Set([...existing, ...ACADEMIC_PRESET_DOMAINS]));
  bulkLegalizedTextarea.value = combined.join('\n');
  if (bulkLegalizedNotes && !bulkLegalizedNotes.value) {
    bulkLegalizedNotes.value = 'Approved Academic & Technical Documentation Portals';
  }
  updateBulkCount();
  showToast(`🎓 Loaded ${ACADEMIC_PRESET_DOMAINS.length} academic presets into bulk editor`);
});

bulkLegalizedFileInput?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (event) => {
    const content = event.target?.result;
    if (typeof content === 'string') {
      const existing = parseDomainsFromText(bulkLegalizedTextarea?.value || '');
      const imported = parseDomainsFromText(content);
      const combined = Array.from(new Set([...existing, ...imported]));
      if (bulkLegalizedTextarea) bulkLegalizedTextarea.value = combined.join('\n');
      if (bulkLegalizedNotes && !bulkLegalizedNotes.value) {
        bulkLegalizedNotes.value = `Bulk imported from ${file.name}`;
      }
      updateBulkCount();
      showToast(`📁 Imported ${imported.length} domains from ${file.name}`);
    }
  };
  reader.readAsText(file);
  e.target.value = '';
});

addBulkLegalizedForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawText = bulkLegalizedTextarea?.value || '';
  const parsed = parseDomainsFromText(rawText);
  if (parsed.length === 0) {
    alert('Please enter or paste at least one valid domain or URL.');
    return;
  }

  const notes = bulkLegalizedNotes?.value.trim() || 'Bulk legalized academic destination';
  const dismissFines = bulkLegalizedDismissFinesCheckbox ? bulkLegalizedDismissFinesCheckbox.checked : true;

  if (submitBulkLegalizeBtn) {
    submitBulkLegalizeBtn.disabled = true;
    submitBulkLegalizeBtn.textContent = 'Legalizing Domains...';
  }

  try {
    const res = await fetch('/api/whitelist/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawText,
        notes,
        dismissFines
      })
    });
    const data = await res.json();
    if (submitBulkLegalizeBtn) {
      submitBulkLegalizeBtn.disabled = false;
      submitBulkLegalizeBtn.innerHTML = '<span>🛡️</span> Legalize All Listed Domains';
    }

    if (data.success) {
      const msg = `🛡️ Bulk Success: Added ${data.addedCount} new domains (${data.alreadyExistedCount} existed). Dismissed ${data.dismissedFines || 0} pending fines.`;
      showToast(msg);
      state.whitelist = data.whitelist || [];
      renderWhitelistTable();
      updateLegalizedBadgeCount();
      renderAiAudits();
      loadFines();
      loadFinesQuickCount();
      if (bulkLegalizedTextarea) bulkLegalizedTextarea.value = '';
      if (bulkLegalizedNotes) bulkLegalizedNotes.value = '';
      updateBulkCount();
    } else {
      alert(data.error || 'Failed to process bulk domains.');
    }
  } catch (err) {
    if (submitBulkLegalizeBtn) {
      submitBulkLegalizeBtn.disabled = false;
      submitBulkLegalizeBtn.innerHTML = '<span>🛡️</span> Legalize All Listed Domains';
    }
    console.error('Bulk whitelist error:', err);
    alert('Error processing bulk whitelist: ' + err.message);
  }
});

// Start WebSocket, AI config check, AD config check, whitelist, class policies, and initial quick stats
loadAiConfig();
loadAdConfig();
loadWhitelist();
loadClasses();
connectWebSocket();

// ============================================================
// Theme Toggle Management (Light / Dark Mode)
// ============================================================
const themeToggleBtn = document.getElementById('themeToggleBtn');
const themeToggleIcon = document.getElementById('themeToggleIcon');
const themeToggleText = document.getElementById('themeToggleText');

function applyTheme(theme) {
  const isDark = theme === 'dark';
  if (isDark) {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
  localStorage.setItem('safebrowser_theme', theme);
  if (themeToggleIcon) themeToggleIcon.textContent = isDark ? '☀️' : '🌙';
  if (themeToggleText) themeToggleText.textContent = isDark ? 'Light' : 'Dark';
}

function initTheme() {
  const saved = localStorage.getItem('safebrowser_theme') || 'light';
  applyTheme(saved);
}

const fleetMoreMenuBtn = document.getElementById('fleetMoreMenuBtn');
const fleetMoreMenu = document.getElementById('fleetMoreMenu');
fleetMoreMenuBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  fleetMoreMenu?.classList.toggle('hidden');
});
document.addEventListener('click', () => {
  fleetMoreMenu?.classList.add('hidden');
});

themeToggleBtn?.addEventListener('click', () => {
  const currentIsDark = document.documentElement.classList.contains('dark');
  applyTheme(currentIsDark ? 'light' : 'dark');
});

initTheme();

// ============================================================
// Comprehensive Browsing History Controller
// ============================================================

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
window.escapeHtml = escapeHtml;

function updateHistoryBadge(count) {
  if (!navHistoryCount) return;
  const num = parseInt(count, 10) || 0;
  if (num > 0) {
    navHistoryCount.textContent = num > 999 ? `${Math.round(num / 1000)}k` : num;
    navHistoryCount.style.display = 'inline-block';
  } else {
    navHistoryCount.style.display = 'none';
  }
}

function loadBrowsingHistoryQuickCount() {
  fetch('/api/browsing-history?limit=1')
    .then(r => r.json())
    .then(data => {
      if (data.success && data.total !== undefined) {
        updateHistoryBadge(data.total);
      }
    })
    .catch(() => {});
}

function loadBrowsingHistory() {
  const params = new URLSearchParams();

  if (state.historyMode === 'tablet' && state.historyTabletFilter && state.historyTabletFilter !== 'all') {
    params.set('tabletId', state.historyTabletFilter);
  } else if (state.historyTabletFilter && state.historyTabletFilter !== 'all') {
    params.set('tabletId', state.historyTabletFilter);
  }

  if (state.historyMode === 'user' && state.historyStudentFilter && state.historyStudentFilter !== 'all') {
    params.set('username', state.historyStudentFilter);
  } else if (state.historyStudentFilter && state.historyStudentFilter !== 'all') {
    params.set('username', state.historyStudentFilter);
  }

  if (state.historyClassFilter && state.historyClassFilter !== 'all') {
    params.set('studentClass', state.historyClassFilter);
  }

  if (state.historyDateFilter && state.historyDateFilter !== 'all') {
    params.set('date', state.historyDateFilter);
  }

  if (state.historySearch) {
    params.set('search', state.historySearch);
  }

  params.set('limit', '500');

  const queryString = params.toString();

  if (state.historyMode === 'domains') {
    if (exportHistoryCsvBtn) {
      exportHistoryCsvBtn.href = `/api/browsing-history/domains-by-day/export/csv${queryString ? '?' + queryString : ''}`;
    }
    fetch(`/api/browsing-history/domains-by-day?${queryString}`)
      .then(r => r.json())
      .then(data => {
        if (data.success) {
          updateHistoryBadge(data.totalVisits);
          if (statHistTotalVisits) statHistTotalVisits.textContent = data.totalVisits || 0;
          if (statHistUniqueDomains) statHistUniqueDomains.textContent = data.uniqueDomains || 0;
          if (statHistActiveTablets) statHistActiveTablets.textContent = data.uniqueTablets || 0;
          if (statHistActiveStudents) statHistActiveStudents.textContent = data.uniqueUsers || 0;

          updateHistoryScopeBanner();
          renderDomainsByDay(data);
        }
      })
      .catch(err => {
        console.error('Failed loading domains by day:', err);
      });
    return;
  }

  if (browsingDomainsByDayContainer) browsingDomainsByDayContainer.style.display = 'none';
  if (browsingHistoryTableWrapper) browsingHistoryTableWrapper.style.display = 'block';

  if (exportHistoryCsvBtn) {
    exportHistoryCsvBtn.href = `/api/browsing-history/export/csv${queryString ? '?' + queryString : ''}`;
  }

  fetch(`/api/browsing-history?${queryString}`)
    .then(r => r.json())
    .then(data => {
      if (data.success) {
        state.browsingHistory = data.history || [];
        state.historyStats = data.stats || {};
        updateHistoryBadge(data.total);

        // Update metric cards
        if (statHistTotalVisits) statHistTotalVisits.textContent = data.stats?.totalVisits || data.total || 0;
        if (statHistUniqueDomains) statHistUniqueDomains.textContent = data.stats?.uniqueDomains || 0;
        if (statHistActiveTablets) statHistActiveTablets.textContent = data.stats?.uniqueTablets || 0;
        if (statHistActiveStudents) statHistActiveStudents.textContent = data.stats?.uniqueUsers || 0;

        populateHistoryFilterDropdowns();
        updateHistoryScopeBanner();
        renderBrowsingHistory();
      }
    })
    .catch(err => {
      console.error('Failed loading browsing history:', err);
    });
}

function populateHistoryFilterDropdowns() {
  // Populate Tablet Dropdown
  if (histTabletSelect && histTabletSelect.children.length <= 1) {
    const curVal = histTabletSelect.value;
    histTabletSelect.innerHTML = '<option value="all">All Tablets (Fleet-wide)</option>';

    const tabletMap = new Map();
    state.tablets.forEach(t => tabletMap.set(t.id, t.name || t.id));
    (state.historyStats?.topTablets || []).forEach(t => {
      if (!tabletMap.has(t.deviceId)) tabletMap.set(t.deviceId, t.deviceName || t.deviceId);
    });

    Array.from(tabletMap.entries())
      .sort((a, b) => a[1].localeCompare(b[1]))
      .forEach(([id, name]) => {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = `${name} [${id}]`;
        histTabletSelect.appendChild(opt);
      });
    histTabletSelect.value = curVal || state.historyTabletFilter || 'all';
  }

  // Populate Student Dropdown
  if (histStudentSelect && histStudentSelect.children.length <= 1) {
    const curVal = histStudentSelect.value;
    histStudentSelect.innerHTML = '<option value="all">All Students</option>';

    const studentMap = new Map();
    state.students.forEach(s => {
      const label = `${s.fullName || s.username} (${s.rollNo || s.username}${s.studentClass ? ' • Cl ' + s.studentClass : ''})`;
      studentMap.set(s.username.toLowerCase(), { username: s.username, label });
    });
    (state.historyStats?.topUsers || []).forEach(u => {
      if (u.username && u.username !== 'Guest' && !studentMap.has(u.username.toLowerCase())) {
        studentMap.set(u.username.toLowerCase(), {
          username: u.username,
          label: `${u.fullName || u.username} (${u.rollNo || u.username}${u.studentClass ? ' • Cl ' + u.studentClass : ''})`
        });
      }
    });

    Array.from(studentMap.values())
      .sort((a, b) => a.label.localeCompare(b.label))
      .forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.username;
        opt.textContent = s.label;
        histStudentSelect.appendChild(opt);
      });
    histStudentSelect.value = curVal || state.historyStudentFilter || 'all';
  }

  // Populate Class Dropdown
  if (histClassSelect && histClassSelect.children.length <= 1) {
    const curVal = histClassSelect.value;
    histClassSelect.innerHTML = '<option value="all">All Classes</option>';
    const defaultClasses = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
    defaultClasses.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = `Class ${c}`;
      histClassSelect.appendChild(opt);
    });
    histClassSelect.value = curVal || state.historyClassFilter || 'all';
  }
}

function updateHistoryScopeBanner() {
  if (!histScopeBanner) return;

  const hasTabletFilter = state.historyTabletFilter && state.historyTabletFilter !== 'all';
  const hasStudentFilter = state.historyStudentFilter && state.historyStudentFilter !== 'all';
  const hasClassFilter = state.historyClassFilter && state.historyClassFilter !== 'all';
  const hasDateFilter = state.historyDateFilter && state.historyDateFilter !== 'all';
  const hasSearch = Boolean(state.historySearch);

  const isFiltered = hasTabletFilter || hasStudentFilter || hasClassFilter || hasDateFilter || hasSearch;
  if (histResetFiltersBtn) histResetFiltersBtn.style.display = isFiltered ? 'inline-flex' : 'none';

  if (hasTabletFilter) {
    histScopeBanner.style.display = 'flex';
    histScopeIcon.textContent = '📱';
    const tabletName = state.tablets.get(state.historyTabletFilter)?.name || 
      state.historyStats?.topTablets?.find(t => t.deviceId === state.historyTabletFilter)?.deviceName || 
      state.historyTabletFilter;
    histScopeTitle.textContent = `${tabletName} (Tablet Workstation)`;
    histScopeBadge.textContent = state.historyTabletFilter;
    const count = state.historyStats?.totalVisits || state.browsingHistory.length;
    histScopeStats.innerHTML = `<span><strong>${count}</strong> URLs logged on this tablet</span>`;
  } else if (hasStudentFilter) {
    histScopeBanner.style.display = 'flex';
    histScopeIcon.textContent = '👤';
    const student = state.students.find(s => s.username.toLowerCase() === state.historyStudentFilter.toLowerCase()) || 
      state.historyStats?.topUsers?.find(u => u.username.toLowerCase() === state.historyStudentFilter.toLowerCase());
    const name = student?.fullName || state.historyStudentFilter;
    const roll = student?.rollNo ? ` (${student.rollNo})` : '';
    const sClass = student?.studentClass ? ` • Class ${student.studentClass}` : '';
    histScopeTitle.textContent = `${name}${roll}${sClass}`;
    histScopeBadge.textContent = `@${state.historyStudentFilter}`;
    const count = state.historyStats?.totalVisits || state.browsingHistory.length;
    histScopeStats.innerHTML = `<span><strong>${count}</strong> URLs browsed by this student</span>`;
  } else if (hasClassFilter) {
    histScopeBanner.style.display = 'flex';
    histScopeIcon.textContent = '🛡️';
    histScopeTitle.textContent = `Class ${state.historyClassFilter} Students`;
    histScopeBadge.textContent = `Class ${state.historyClassFilter}`;
    const count = state.historyStats?.totalVisits || state.browsingHistory.length;
    histScopeStats.innerHTML = `<span><strong>${count}</strong> URLs browsed by Class ${state.historyClassFilter}</span>`;
  } else {
    histScopeBanner.style.display = 'none';
  }
}

function renderBrowsingHistory() {
  if (!browsingHistoryTableBody) return;
  browsingHistoryTableBody.innerHTML = '';

  const list = state.browsingHistory || [];
  if (list.length === 0) {
    if (browsingHistoryEmptyState) browsingHistoryEmptyState.style.display = 'flex';
    return;
  }

  if (browsingHistoryEmptyState) browsingHistoryEmptyState.style.display = 'none';

  list.forEach(h => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-800/40 transition-colors';

    // Format date & time
    const d = new Date(h.timestamp);
    const timeStr = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const dateStr = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const fullDateStr = d.toLocaleString('en-IN');

    // Workstation info
    const devName = h.deviceName || h.deviceId || 'Workstation';
    const devId = h.deviceId || 'unknown';

    // Student info
    const isGuest = !h.username || h.username === 'Guest';
    let studentMarkup = '';
    if (isGuest) {
      studentMarkup = `<span class="text-slate-500 italic">👤 Guest / Login Screen</span>`;
    } else {
      const studentName = escapeHtml(h.fullName || h.username);
      const studentClass = h.studentClass && h.studentClass !== '-' ? ` • <button type="button" class="font-bold text-amber-300 hover:underline" onclick="filterHistoryByClass('${h.studentClass}')">Cl ${h.studentClass}</button>` : '';
      studentMarkup = `
        <div class="flex flex-col">
          <div class="font-semibold text-white flex items-center gap-1.5">
            <span>👤</span>
            <button type="button" class="hover:text-blue-400 text-left font-bold" onclick="filterHistoryByStudent('${escapeHtml(h.username)}')" title="Filter by this student">${studentName}</button>
          </div>
          <div class="text-[10px] text-slate-400 font-mono mt-0.5">
            <span>#${escapeHtml(h.rollNo || h.username)}</span>${studentClass}
          </div>
        </div>
      `;
    }

    // Favicon & Title
    const domain = h.domain || extractDomainFromUrl(h.url);
    const faviconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`;
    const titleText = escapeHtml(h.title || domain || h.url);
    const cleanUrl = escapeHtml(h.url);

    tr.innerHTML = `
      <td class="py-3 px-4 text-slate-400 whitespace-nowrap">
        <div class="font-mono text-[11px] text-slate-200 font-semibold">${timeStr}</div>
        <div class="text-[10px] text-slate-500" title="${fullDateStr}">${dateStr}</div>
      </td>
      <td class="py-3 px-4">
        <div class="flex items-center gap-1.5">
          <span class="text-slate-400">📱</span>
          <span class="font-semibold text-white">${escapeHtml(devName)}</span>
        </div>
        <button type="button" class="text-[10px] font-mono text-slate-400 hover:text-blue-300 bg-slate-900 border border-slate-800 hover:border-blue-500 px-1.5 py-0.2 rounded mt-0.5 inline-block" onclick="filterHistoryByTablet('${escapeHtml(devId)}')" title="Filter history by this tablet">
          ${escapeHtml(devId)}
        </button>
      </td>
      <td class="py-3 px-4">
        ${studentMarkup}
      </td>
      <td class="py-3 px-4">
        <div class="flex items-start gap-2 max-w-lg">
          <img src="${faviconUrl}" class="w-4 h-4 rounded-sm mt-0.5 flex-shrink-0" onerror="this.style.display='none'">
          <div class="overflow-hidden">
            <a href="${cleanUrl}" target="_blank" rel="noopener noreferrer" class="font-medium text-slate-100 hover:text-blue-400 transition-colors block truncate" title="${titleText}">
              ${titleText}
            </a>
            <div class="text-[10px] text-slate-500 font-mono truncate hover:text-slate-300 cursor-pointer" onclick="window.open('${cleanUrl}', '_blank')" title="${cleanUrl}">
              ${cleanUrl}
            </div>
          </div>
        </div>
      </td>
      <td class="py-3 px-4 whitespace-nowrap">
        <button type="button" class="px-2 py-0.5 rounded font-mono text-[10px] bg-slate-900 text-blue-300 border border-slate-700/80 hover:border-blue-500 transition-all shadow-sm" onclick="filterHistoryByDomain('${escapeHtml(domain)}')" title="Filter by domain ${domain}">
          🌐 ${escapeHtml(domain)}
        </button>
      </td>
      <td class="py-3 px-4 text-right whitespace-nowrap">
        <div class="flex items-center justify-end gap-1.5">
          <button type="button" class="text-slate-400 hover:text-blue-400 bg-slate-900 hover:bg-slate-800 border border-slate-800 p-1 rounded" onclick="window.open('${cleanUrl}', '_blank')" title="Open website in new tab">
            ↗️
          </button>
          <button type="button" class="text-slate-400 hover:text-emerald-400 bg-slate-900 hover:bg-slate-800 border border-slate-800 p-1 rounded text-[11px]" onclick="filterHistoryByTablet('${escapeHtml(devId)}')" title="View all activity on this tablet">
            📱
          </button>
          ${!isGuest ? `<button type="button" class="text-slate-400 hover:text-amber-400 bg-slate-900 hover:bg-slate-800 border border-slate-800 p-1 rounded text-[11px]" onclick="filterHistoryByStudent('${escapeHtml(h.username)}')" title="View all activity by this student">👤</button>` : ''}
        </div>
      </td>
    `;

    browsingHistoryTableBody.appendChild(tr);
  });
}

function handleNewBrowsingHistoryEntry(entry) {
  if (!entry || !entry.url) return;
  state.browsingHistory.unshift(entry);
  if (state.browsingHistory.length > 50000) state.browsingHistory.pop();

  const curBadge = parseInt(navHistoryCount?.textContent, 10) || 0;
  updateHistoryBadge(curBadge + 1);

  if (state.currentView === 'browsingHistoryView') {
    renderBrowsingHistory();
    if (statHistTotalVisits) {
      const curTotal = parseInt(statHistTotalVisits.textContent, 10) || 0;
      statHistTotalVisits.textContent = curTotal + 1;
    }
  }
}

function extractDomainFromUrl(url) {
  if (!url) return '';
  try {
    const u = new URL(url.startsWith('http') ? url : `https://${url}`);
    return u.hostname.replace(/^www\./i, '').toLowerCase();
  } catch (e) {
    return url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].split('?')[0].toLowerCase();
  }
}

// Global Filter Shortcuts
window.viewTabletHistory = function(tabletId) {
  state.historyMode = 'tablet';
  state.historyTabletFilter = tabletId;
  state.historyStudentFilter = 'all';
  state.historyClassFilter = 'all';
  state.historySearch = '';
  if (histSearchInput) histSearchInput.value = '';
  if (histTabletSelect) histTabletSelect.value = tabletId;
  if (histStudentSelect) histStudentSelect.value = 'all';
  if (histClassSelect) histClassSelect.value = 'all';
  updateHistModeButtons('tablet');
  switchView('browsingHistoryView');
};

window.viewStudentHistory = function(username) {
  state.historyMode = 'user';
  state.historyStudentFilter = username;
  state.historyTabletFilter = 'all';
  state.historyClassFilter = 'all';
  state.historySearch = '';
  if (histSearchInput) histSearchInput.value = '';
  if (histStudentSelect) histStudentSelect.value = username;
  if (histTabletSelect) histTabletSelect.value = 'all';
  if (histClassSelect) histClassSelect.value = 'all';
  updateHistModeButtons('user');
  switchView('browsingHistoryView');
};

window.filterHistoryByTablet = function(tabletId) {
  state.historyTabletFilter = tabletId;
  if (histTabletSelect) histTabletSelect.value = tabletId;
  loadBrowsingHistory();
};

window.filterHistoryByStudent = function(username) {
  state.historyStudentFilter = username;
  if (histStudentSelect) histStudentSelect.value = username;
  loadBrowsingHistory();
};

window.filterHistoryByClass = function(classVal) {
  state.historyClassFilter = classVal;
  if (histClassSelect) histClassSelect.value = classVal;
  loadBrowsingHistory();
};

window.filterHistoryByDomain = function(domain) {
  state.historySearch = domain;
  if (histSearchInput) histSearchInput.value = domain;
  loadBrowsingHistory();
};

function renderDomainsByDay(data) {
  if (browsingHistoryTableWrapper) browsingHistoryTableWrapper.style.display = 'none';
  if (!browsingDomainsByDayContainer) return;

  const days = data.days || [];
  const overall = data.overallDomains || [];

  if (days.length === 0) {
    browsingDomainsByDayContainer.style.display = 'none';
    if (browsingHistoryEmptyState) browsingHistoryEmptyState.style.display = 'flex';
    return;
  }

  if (browsingHistoryEmptyState) browsingHistoryEmptyState.style.display = 'none';
  browsingDomainsByDayContainer.style.display = 'block';

  const overallRowsHtml = overall.slice(0, 30).map((d, idx) => `
    <tr class="hover:bg-slate-800/40 transition-colors">
      <td class="py-2 px-4 font-mono text-slate-500 text-[11px]">${idx + 1}</td>
      <td class="py-2 px-4 font-mono font-semibold text-blue-300">
        <button onclick="openDomainUrlStream('${escapeHtml(d.domain)}')" class="hover:underline text-left">${escapeHtml(d.domain)}</button>
      </td>
      <td class="py-2 px-4 font-mono font-bold text-white">${d.totalCount}</td>
      <td class="py-2 px-4 font-mono text-emerald-400">${d.activeDays} day${d.activeDays === 1 ? '' : 's'}</td>
      <td class="py-2 px-4 font-mono text-slate-400">${d.uniqueUsers}</td>
      <td class="py-2 px-4 font-mono text-slate-400">${d.uniqueTablets}</td>
      <td class="py-2 px-4 text-right">
        <button onclick="openDomainUrlStream('${escapeHtml(d.domain)}')" class="text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-2.5 py-1 rounded-md font-semibold">View URLs</button>
      </td>
    </tr>
  `).join('');

  const dayCardsHtml = days.map(day => {
    const rowsHtml = day.domains.map(d => {
      const lastTime = new Date(d.lastVisited).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      return `
        <tr class="hover:bg-slate-800/40 transition-colors">
          <td class="py-2 px-4 font-mono font-semibold text-blue-300">
            <button onclick="openDomainUrlStream('${escapeHtml(d.domain)}')" class="hover:underline text-left">${escapeHtml(d.domain)}</button>
          </td>
          <td class="py-2 px-4">
            <span class="inline-flex items-center px-2 py-0.5 rounded-full font-mono text-[11px] font-bold bg-blue-950/70 text-blue-300 border border-blue-800/60">
              ${d.count} visit${d.count === 1 ? '' : 's'}
            </span>
          </td>
          <td class="py-2 px-4 font-mono text-slate-300 text-[11px]">${d.uniqueUsers} student${d.uniqueUsers === 1 ? '' : 's'} • ${d.uniqueTablets} tab${d.uniqueTablets === 1 ? '' : 's'}</td>
          <td class="py-2 px-4 font-mono text-slate-400 text-[11px]">${lastTime}</td>
          <td class="py-2 px-4 text-right">
            <button onclick="openDomainUrlStream('${escapeHtml(d.domain)}')" class="text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-2.5 py-1 rounded-md font-semibold">View URLs</button>
          </td>
        </tr>
      `;
    }).join('');

    return `
      <div class="border border-slate-800 rounded-xl overflow-hidden bg-slate-900/60 shadow-xl">
        <div class="bg-slate-950/90 px-4 py-3 border-b border-slate-800 flex items-center justify-between flex-wrap gap-2">
          <div class="flex items-center gap-2">
            <span class="text-blue-400">📅</span>
            <h3 class="text-sm font-bold text-white">${escapeHtml(day.dateLabel)}</h3>
          </div>
          <div class="flex items-center gap-2 text-[11px] font-mono">
            <span class="px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-700">${day.uniqueDomains} domains</span>
            <span class="px-2 py-0.5 rounded-full bg-blue-950/70 text-blue-300 border border-blue-800/60 font-bold">${day.totalVisits} total visits</span>
          </div>
        </div>
        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr class="bg-slate-950/50 text-slate-400 uppercase tracking-wider font-semibold border-b border-slate-800/80 text-[10px]">
              <th class="py-2 px-4">Domain</th>
              <th class="py-2 px-4 w-32">Visits</th>
              <th class="py-2 px-4 w-48">Activity</th>
              <th class="py-2 px-4 w-28">Last Visit</th>
              <th class="py-2 px-4 w-28 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800/60">
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
  }).join('');

  browsingDomainsByDayContainer.innerHTML = `
    <div class="border border-slate-800 rounded-xl overflow-hidden bg-slate-900/60 shadow-xl">
      <div class="bg-slate-950/90 px-4 py-3 border-b border-slate-800 flex items-center justify-between flex-wrap gap-2">
        <div class="flex items-center gap-2">
          <span class="text-emerald-400">🌐</span>
          <h3 class="text-sm font-bold text-white">All Domains Summary (${overall.length} total)</h3>
        </div>
        <span class="text-[11px] text-slate-400">Sorted by total visits across selected period</span>
      </div>
      <div class="max-h-72 overflow-y-auto">
        <table class="w-full text-left border-collapse text-xs">
          <thead class="sticky top-0 bg-slate-950 z-10">
            <tr class="text-slate-400 uppercase tracking-wider font-semibold border-b border-slate-800 text-[10px]">
              <th class="py-2 px-4 w-12">#</th>
              <th class="py-2 px-4">Domain</th>
              <th class="py-2 px-4 w-28">Total Visits</th>
              <th class="py-2 px-4 w-28">Days Active</th>
              <th class="py-2 px-4 w-24">Students</th>
              <th class="py-2 px-4 w-24">Tablets</th>
              <th class="py-2 px-4 w-28 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800/60">
            ${overallRowsHtml}
          </tbody>
        </table>
      </div>
    </div>
    ${dayCardsHtml}
  `;
}

window.openDomainUrlStream = function(domain) {
  updateHistModeButtons('all');
  state.historySearch = domain;
  if (histSearchInput) histSearchInput.value = domain;
  loadBrowsingHistory();
};

function updateHistModeButtons(mode) {
  state.historyMode = mode;
  [histModeAllBtn, histModeTabletBtn, histModeUserBtn, histModeDomainsBtn].forEach(btn => {
    if (!btn) return;
    const btnMode = btn.dataset.mode;
    if (btnMode === mode) {
      btn.className = 'hist-mode-btn active px-3 py-1.5 rounded-md font-semibold transition-all flex items-center gap-1.5 bg-blue-600 text-white shadow-sm';
    } else {
      btn.className = 'hist-mode-btn px-3 py-1.5 rounded-md font-semibold transition-all flex items-center gap-1.5 text-slate-400 hover:text-white';
    }
  });
}

// Event Listeners for Browsing History
histModeAllBtn?.addEventListener('click', () => {
  updateHistModeButtons('all');
  state.historyTabletFilter = 'all';
  state.historyStudentFilter = 'all';
  state.historyClassFilter = 'all';
  if (histTabletSelect) histTabletSelect.value = 'all';
  if (histStudentSelect) histStudentSelect.value = 'all';
  if (histClassSelect) histClassSelect.value = 'all';
  loadBrowsingHistory();
});

histModeTabletBtn?.addEventListener('click', () => {
  updateHistModeButtons('tablet');
  loadBrowsingHistory();
});

histModeUserBtn?.addEventListener('click', () => {
  updateHistModeButtons('user');
  loadBrowsingHistory();
});

histModeDomainsBtn?.addEventListener('click', () => {
  updateHistModeButtons('domains');
  loadBrowsingHistory();
});

histTabletSelect?.addEventListener('change', (e) => {
  state.historyTabletFilter = e.target.value;
  if (state.historyTabletFilter !== 'all') {
    updateHistModeButtons('tablet');
  }
  loadBrowsingHistory();
});

histStudentSelect?.addEventListener('change', (e) => {
  state.historyStudentFilter = e.target.value;
  if (state.historyStudentFilter !== 'all') {
    updateHistModeButtons('user');
  }
  loadBrowsingHistory();
});

histClassSelect?.addEventListener('change', (e) => {
  state.historyClassFilter = e.target.value;
  loadBrowsingHistory();
});

histDateSelect?.addEventListener('change', (e) => {
  state.historyDateFilter = e.target.value;
  loadBrowsingHistory();
});

let histSearchTimeout = null;
histSearchInput?.addEventListener('input', (e) => {
  clearTimeout(histSearchTimeout);
  histSearchTimeout = setTimeout(() => {
    state.historySearch = e.target.value.trim();
    loadBrowsingHistory();
  }, 300);
});

histResetFiltersBtn?.addEventListener('click', () => {
  state.historyMode = 'all';
  state.historyTabletFilter = 'all';
  state.historyStudentFilter = 'all';
  state.historyClassFilter = 'all';
  state.historyDateFilter = 'all';
  state.historySearch = '';
  if (histTabletSelect) histTabletSelect.value = 'all';
  if (histStudentSelect) histStudentSelect.value = 'all';
  if (histClassSelect) histClassSelect.value = 'all';
  if (histDateSelect) histDateSelect.value = 'all';
  if (histSearchInput) histSearchInput.value = '';
  updateHistModeButtons('all');
  loadBrowsingHistory();
});

refreshHistoryBtn?.addEventListener('click', () => {
  loadBrowsingHistory();
});

modalViewTabletHistoryBtn?.addEventListener('click', () => {
  if (state.focusedTabletId) {
    const id = state.focusedTabletId;
    closeFocusModal();
    viewTabletHistory(id);
  }
});
