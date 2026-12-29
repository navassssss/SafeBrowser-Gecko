// Digital Reading Hub - Misuses Client Logic (Tablet & Touch Optimized)

const state = {
  fines: [],
  searchQuery: '',
  filterStatus: 'all' // 'all' | 'pending' | 'paid'
};

// DOM References
const incidentsGrid = document.getElementById('incidentsGrid');
const emptyNotice = document.getElementById('emptyNotice');
const misusesCount = document.getElementById('misusesCount');
const searchInput = document.getElementById('searchInput');
const clearSearchBtn = document.getElementById('clearSearchBtn');
const filterChips = document.querySelectorAll('.filter-chip');

// Modal Elements
const proofModal = document.getElementById('proofModal');
const closeProofModal = document.getElementById('closeProofModal');
const closeProofModalBtn = document.getElementById('closeProofModalBtn');
const modalStudentTitle = document.getElementById('modalStudentTitle');
const modalProofMeta = document.getElementById('modalProofMeta');
const modalProofImg = document.getElementById('modalProofImg');

async function loadMisusesData() {
  try {
    const querySuffix = window.location.search || '';
    const res = await fetch(`/api/notice-board/data${querySuffix}`);
    if (!res.ok) throw new Error('Failed to load misuses data');
    const data = await res.json();

    const headerEl = document.getElementById('headerUserName');
    if (headerEl) {
      if (data.currentUser && (data.currentUser.fullName || data.currentUser.username)) {
        headerEl.textContent = data.currentUser.fullName || data.currentUser.username;
      } else {
        const urlParams = new URLSearchParams(window.location.search);
        const paramName = urlParams.get('student') || urlParams.get('user') || urlParams.get('name');
        headerEl.textContent = (paramName && paramName.trim()) ? paramName.trim() : 'Student Portal';
      }
    }

    state.fines = data.fines || [];
    renderIncidents();
  } catch (err) {
    console.error('Misuses data load error:', err);
  }
}

function renderIncidents() {
  if (!incidentsGrid) return;
  const filtered = filterFines(state.fines);

  if (misusesCount) {
    misusesCount.textContent = filtered.length;
  }

  if (filtered.length === 0) {
    incidentsGrid.innerHTML = '';
    if (emptyNotice) emptyNotice.style.display = 'flex';
    return;
  }

  if (emptyNotice) emptyNotice.style.display = 'none';
  incidentsGrid.innerHTML = '';
  filtered.forEach(item => {
    incidentsGrid.appendChild(createIncidentCard(item));
  });
}

function createIncidentCard(item) {
  const card = document.createElement('div');
  const isPaid = (item.paymentStatus === 'PAID');
  const isPendingDecision = /pending/i.test(item.fineAmount || '');
  
  card.className = `incident-card ${isPaid ? 'paid' : (isPendingDecision ? 'pending-decision' : 'pending')}`;

  const dateStr = new Date(item.timestamp).toLocaleString('en-IN', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
  });

  const domain = item.url ? item.url.replace(/^https?:\/\//i, '').split('/')[0] : 'unknown';
  const categoryTag = item.aiAnalysis?.category ? `[${item.aiAnalysis.category}]` : '';

  // Class and Roll badges
  const classBadgeHtml = item.studentClass
    ? `<span class="badge-class">Class ${escapeHtml(item.studentClass)}</span>`
    : '';
  const rollBadgeHtml = item.rollNo
    ? `<span class="badge-roll">#${escapeHtml(item.rollNo)}</span>`
    : `<span class="badge-roll">${escapeHtml(item.username || 'Student')}</span>`;

  let statusPillHtml = '';
  let feeDisplayHtml = '';

  if (isPaid) {
    feeDisplayHtml = `<span class="rental-fee-value">${escapeHtml(item.fineAmount || '₹500')}</span>`;
    statusPillHtml = `<span class="fine-status-pill paid">✓ Resolved</span>`;
  } else if (isPendingDecision) {
    feeDisplayHtml = `<span class="rental-fee-value penalty-pending">Under Review</span>`;
    statusPillHtml = `<span class="fine-status-pill pending-hearing">⚠️ Review Required</span>`;
  } else {
    feeDisplayHtml = `<span class="rental-fee-value">${escapeHtml(item.fineAmount || '₹500')}</span>`;
    statusPillHtml = `<span class="fine-status-pill pending">Misuse Logged</span>`;
  }

  card.innerHTML = `
    <div>
      <div class="flex items-center justify-between gap-2.5 mb-2.5">
        <div class="flex items-center gap-2 min-w-0">
          <div class="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-sm font-bold text-slate-700 flex-shrink-0">
            👤
          </div>
          <div class="min-w-0">
            <span class="font-bold text-slate-900 text-xs block leading-tight truncate">
              ${escapeHtml(item.fullName || item.username)}
            </span>
            <span class="text-[10px] font-mono text-slate-500 block truncate">
              @${escapeHtml(item.username)}
            </span>
          </div>
        </div>

        <div class="flex items-center gap-1.5 flex-shrink-0 flex-wrap justify-end">
          ${classBadgeHtml}
          ${rollBadgeHtml}
        </div>
      </div>

      <div class="proof-container">
        <img class="proof-img" src="${item.snapshotPath || '/snapshots/seed_game_proof.jpg'}" alt="Visual Evidence" onerror="this.src='/snapshots/seed_game_proof.jpg'">
        <div class="proof-badge">
          <span>📸</span> Screen Capture
        </div>
        <div class="proof-touch-hint">
          <span>🔍 Tap to view</span>
        </div>
      </div>

      <div class="mt-2.5">
        <div class="violation-title">${categoryTag} ${escapeHtml(item.reason || 'Tablet Reading Policy Violation')}</div>
        <div class="visited-site" title="${escapeHtml(item.url || '')}">
          <span>🌐</span> <strong>${escapeHtml(domain)}</strong>
        </div>
        ${item.aiAnalysis?.details ? `<div class="ai-reason-box"><strong>Audit Note:</strong> ${escapeHtml(item.aiAnalysis.details)}</div>` : ''}
        <div class="incident-meta-row">
          <span>📅 ${dateStr}</span>
          <span>🖥️ ${escapeHtml(item.deviceId || 'Workstation')}</span>
        </div>
      </div>
    </div>

    <div class="card-footer">
      <div class="rental-fee-wrap">
        <span class="rental-fee-label">Rental Adjustment</span>
        ${feeDisplayHtml}
      </div>
      ${statusPillHtml}
    </div>
  `;

  const proofBox = card.querySelector('.proof-container');
  proofBox?.addEventListener('click', () => {
    openProofModal(item);
  });

  return card;
}

function openProofModal(item) {
  if (!proofModal) return;
  modalStudentTitle.innerHTML = `<span>📷</span> <span>Evidence: ${escapeHtml(item.fullName || item.username)}</span>`;
  const dateStr = new Date(item.timestamp).toLocaleString('en-IN');
  const classInfo = item.studentClass ? ` • Class ${item.studentClass}` : '';
  const rollInfo = item.rollNo ? ` • Roll #${item.rollNo}` : '';
  modalProofMeta.textContent = `Site: ${item.url || 'Web'}${classInfo}${rollInfo} • Recorded: ${dateStr}`;
  modalProofImg.src = item.snapshotPath || '/snapshots/seed_game_proof.jpg';
  proofModal.style.display = 'flex';
}

function closeProofModalHandler() {
  if (proofModal) proofModal.style.display = 'none';
}

closeProofModal?.addEventListener('click', closeProofModalHandler);
closeProofModalBtn?.addEventListener('click', closeProofModalHandler);
proofModal?.addEventListener('click', (e) => {
  if (e.target === proofModal) closeProofModalHandler();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && proofModal?.style.display === 'flex') {
    closeProofModalHandler();
  }
});

function filterFines(list) {
  return list.filter(item => {
    // 1. Status Filter
    if (state.filterStatus === 'pending') {
      if (item.paymentStatus === 'PAID') return false;
    } else if (state.filterStatus === 'paid') {
      if (item.paymentStatus !== 'PAID') return false;
    }

    // 2. Query Search Filter
    if (!state.searchQuery) return true;
    const q = state.searchQuery.toLowerCase();
    const matchName = (item.fullName || '').toLowerCase().includes(q);
    const matchUser = (item.username || '').toLowerCase().includes(q);
    const matchRoll = (item.rollNo || '').toLowerCase().includes(q);
    const matchClass = (item.studentClass || '').toLowerCase().includes(q);
    const matchReason = (item.reason || '').toLowerCase().includes(q);
    const matchUrl = (item.url || '').toLowerCase().includes(q);
    return matchName || matchUser || matchRoll || matchClass || matchReason || matchUrl;
  });
}

// Search input handling
function handleSearch(val) {
  state.searchQuery = val.trim();
  if (clearSearchBtn) {
    clearSearchBtn.style.display = state.searchQuery.length > 0 ? 'flex' : 'none';
  }
  renderIncidents();
}

searchInput?.addEventListener('input', (e) => {
  handleSearch(e.target.value);
});

clearSearchBtn?.addEventListener('click', () => {
  if (searchInput) {
    searchInput.value = '';
    searchInput.focus();
  }
  handleSearch('');
});

// Quick Filter Chips Handling
filterChips.forEach(chip => {
  chip.addEventListener('click', () => {
    filterChips.forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    state.filterStatus = chip.getAttribute('data-filter') || 'all';
    renderIncidents();
  });
});

// Ctrl+K Shortcut to focus search (for external keyboards attached to tablets)
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (searchInput) {
      searchInput.focus();
      searchInput.select();
    }
  }
});

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Dynamic Student Session Detection
(function initUserSession() {
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const paramName = urlParams.get('student') || urlParams.get('user') || urlParams.get('name');
    const storedName = localStorage.getItem('safebrowser_student_name') || sessionStorage.getItem('safebrowser_student_name');
    const activeName = paramName || storedName;
    const headerEl = document.getElementById('headerUserName');
    if (headerEl) {
      if (activeName && activeName.trim()) {
        headerEl.textContent = activeName.trim();
      } else {
        headerEl.textContent = 'Student Portal';
      }
    }
  } catch (e) {}
})();

// Initial Load & Refresh Interval
loadMisusesData();
setInterval(loadMisusesData, 15000);

// Google Search & URL Omnibox Navigation
(function initOmnibox() {
  const form = document.getElementById('omniboxForm');
  const input = document.getElementById('omniboxInput');
  const clearBtn = document.getElementById('omniboxClearBtn');
  if (!form || !input) return;

  function resolveDestination(raw) {
    const val = raw.trim();
    if (!val) return null;

    if (/^https?:\/\//i.test(val)) {
      return val;
    }

    const noSpaces = !/\s/.test(val);
    const isLocalOrIp = /^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/.*)?$/i.test(val);
    const isDomainLike = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(val);

    if (noSpaces && isLocalOrIp) {
      return `http://${val}`;
    }
    if (noSpaces && isDomainLike) {
      return `https://${val}`;
    }

    return `https://www.google.com/search?q=${encodeURIComponent(val)}`;
  }

  input.addEventListener('input', () => {
    if (!clearBtn) return;
    const hasVal = input.value.trim().length > 0;
    clearBtn.classList.toggle('hidden', !hasVal);
    clearBtn.classList.toggle('flex', hasVal);
  });

  clearBtn?.addEventListener('click', () => {
    input.value = '';
    clearBtn.classList.add('hidden');
    clearBtn.classList.remove('flex');
    input.focus();
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const target = resolveDestination(input.value);
    if (!target) {
      input.focus();
      return;
    }
    window.location.href = target;
  });
})();
