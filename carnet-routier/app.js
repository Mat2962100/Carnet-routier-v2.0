/* ==========================================================================
   BLOC 1 : CONFIGURATION GLOBALE, VERSION & ÉTAT DE L'APPLICATION
   ========================================================================== */
const APP_VERSION = '2.0.0';
const STORAGE_KEY = 'carnet_routier_v2_data';

const DEFAULT_BAREMES = {
  pdj: 0,
  pdjEtr: 0,
  midiFr: 0,
  midiEtr: 0,
  soirFr: 0,
  soirEtr: 0,
  decoucheFr: 0,
  decoucheEtr: 0,
  blocWeFr: 0,
  blocWeEtr: 0,
  blocFerieFr: 0,
  blocFerieEtr: 0,
  dimLt3: 0,
  dimGe3: 0,
  groupage: 5,
  referent: 0,
  formation: 0,
  heureNuit: 0
};

let state = {
  days: [],
  notes: [],
  baremes: { ...DEFAULT_BAREMES },
  params: {
    driverName: '',
    defaultTracteur: '',
    defaultRemorque: ''
  }
};

let currentDayDraft = createEmptyDay(getTodayISO());
let activeHomeFilter = 'all';
let calViewDate = new Date();
let calSelectedDate = getTodayISO();
let pendingServiceWorker = null;

/* ==========================================================================
   BLOC 2 : SAUVEGARDE LOCALE & REPRISE DES ANCIENNES SAUVEGARDES (V7)
   ========================================================================== */
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      mergeImportedData(parsed, false);
    }
  } catch (err) {
    console.error('Erreur chargement localStorage :', err);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Erreur sauvegarde localStorage :', err);
  }
}

/* Reprise souple des anciennes sauvegardes V7 (journées, notes, barèmes) */
function mergeImportedData(rawData, showAlert = true) {
  if (!rawData || typeof rawData !== 'object') return;

  const sourceDays = Array.isArray(rawData.days)
    ? rawData.days
    : Array.isArray(rawData.journees)
      ? rawData.journees
      : [];

  sourceDays.forEach((d) => {
    const normalized = normalizeDayRecord(d);
    if (!normalized.date) return;
    const idx = state.days.findIndex((existing) => existing.date === normalized.date);
    if (idx >= 0) {
      state.days[idx] = normalized;
    } else {
      state.days.push(normalized);
    }
  });

  state.days.sort((a, b) => b.date.localeCompare(a.date));

  if (Array.isArray(rawData.notes)) {
    rawData.notes.forEach((n) => {
      if (n && (n.title || n.content || n.text)) {
        state.notes.unshift({
          id: n.id || 'note_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          title: n.title || 'Note importée',
          content: n.content || n.text || '',
          date: n.date || getTodayISO()
        });
      }
    });
  }

  const importedBaremes = rawData.baremes || rawData.tarifs || rawData.settings;
  if (importedBaremes && typeof importedBaremes === 'object') {
    state.baremes = {
      ...state.baremes,
      pdjFr: num(importedBaremes.pdj ?? importedBaremes.petitDejFr),
      pdjEtr: num(importedBaremes.pdjEtr ?? importedBaremes.petitDejEtr),
      midiFr: num(importedBaremes.midiFr ?? importedBaremes.repasMidiFr),
      midiEtr: num(importedBaremes.midiEtr ?? importedBaremes.repasMidiEtr),
      soirFr: num(importedBaremes.soirFr ?? importedBaremes.repasSoirFr),
      soirEtr: num(importedBaremes.soirEtr ?? importedBaremes.repasSoirEtr),
      decoucheFr: num(importedBaremes.decoucheFr ?? importedBaremes.decoucheFrance),
      decoucheEtr: num(importedBaremes.decoucheEtr ?? importedBaremes.decoucheEtranger),
      blocWeFr: num(importedBaremes.blocWeFr ?? importedBaremes.blocageWeFr),
      blocWeEtr: num(importedBaremes.blocWeEtr ?? importedBaremes.blocageWeEtr),
      blocFerieFr: num(importedBaremes.blocFerieFr ?? importedBaremes.blocageFerieFr),
      blocFerieEtr: num(importedBaremes.blocFerieEtr ?? importedBaremes.blocageFerieEtr),
      dimLt3: num(importedBaremes.dimLt3 ?? importedBaremes.departDimancheLt3),
      dimGe3: num(importedBaremes.dimGe3 ?? importedBaremes.departDimancheGe3),
      groupage: num(importedBaremes.groupage ?? importedBaremes.primeGroupage ?? 5),
      referent: num(importedBaremes.referent ?? importedBaremes.primeReferent),
      formation: num(importedBaremes.formation ?? importedBaremes.primeFormation),
      heureNuit: num(importedBaremes.heureNuit ?? importedBaremes.tarifHeureNuit)
    };
  }

  saveState();
  refreshAllViews();
  if (showAlert) {
    alert(`Import terminé : ${sourceDays.length} journée(s) traitée(s).`);
  }
}

function normalizeDayRecord(raw) {
  const base = createEmptyDay(raw.date || getTodayISO());
  return {
    ...base,
    ...raw,
    tracteur: raw.tracteur || raw.tractor || base.tracteur,
    remorque: raw.remorque || raw.trailer || base.remorque,
    remorqueType: raw.remorqueType || raw.trailerType || base.remorqueType,
    kmStart: num(raw.kmStart ?? raw.kmDepart),
    kmEnd: num(raw.kmEnd ?? raw.kmArrivee),
    conduiteMin: num(raw.conduiteMin ?? raw.conduite ?? 0),
    travailMin: num(raw.travailMin ?? raw.travail ?? 0),
    madMin: num(raw.madMin ?? raw.mad ?? 0),
    nuitMin: num(raw.nuitMin ?? raw.heuresNuit ?? 0),
    reposMin: num(raw.reposMin ?? raw.reposJournalier ?? 660),
    reposTardif: Boolean(raw.reposTardif),
    dossiers: Array.isArray(raw.dossiers) ? raw.dossiers : [],
    groupages: Array.isArray(raw.groupages) ? raw.groupages : [],
    relais: Array.isArray(raw.relais) ? raw.relais : [],
    incidents: Array.isArray(raw.incidents) ? raw.incidents : [],
    observations: raw.observations || raw.observation || '',
    indemnites: {
      ...base.indemnites,
      ...(raw.indemnites || {})
    }
  };
}

function exportJsonBackup() {
  const payload = {
    app: 'CarnetRoutierPro',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    ...state
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `carnet-routier-${getTodayISO()}.json`);
}
function getDayRelaisCount(day) {
  const legacyRelais = Array.isArray(day?.relais) ? day.relais.length : 0;
  const dossierRelais = (Array.isArray(day?.dossiers) ? day.dossiers : []).filter(
    (item) => item && (item.type === 'relais' || item.actionType === 'relais')
  ).length;
  return legacyRelais + dossierRelais;
}

function exportCsvMonth(monthStr) {
  const filtered = state.days.filter((d) => !monthStr || d.date.startsWith(monthStr));
  const headers = [
    'Date', 'Type', 'Tracteur', 'Remorque', 'Km',
    'Conduite (min)', 'Travail (min)', 'MAD (min)', 'Amplitude (min)',
    'Heures nuit (min)', 'Groupages valides', 'Relais remorque', 'Estimation (€)'
  ];
  const rows = filtered.map((d) => {
    const calc = computeDayMetrics(d, state.days);
    return [
      d.date, d.type, d.tracteur, d.remorque, calc.km,
      d.conduiteMin, d.travailMin, d.madMin, calc.amplitudeMin,
      d.nuitMin, calc.validGroupagesCount, getDayRelaisCount(d), calc.indemnitesEur.toFixed(2)
    ].join(';');
  });
  const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, `carnet-routier-${monthStr || 'complet'}.csv`);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/* ==========================================================================
   BLOC 3 : NAVIGATION DES 8 PAGES, HORLOGE & MISES À JOUR COLLÈGUES
   ========================================================================== */
function initNavigation() {
  const allNavButtons = document.querySelectorAll('[data-page], [data-goto]');
  allNavButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-page') || btn.getAttribute('data-goto');
      if (target) openPage(target);
    });
  });

  const subtabBtns = document.querySelectorAll('.subtab-btn');
  subtabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const sub = btn.getAttribute('data-subtab');
      document.querySelectorAll('.subtab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.subtab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      const panel = document.getElementById('subtab-' + sub);
      if (panel) panel.classList.add('active');
    });
  });
}

function openPage(pageId) {
  document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
  document.querySelectorAll('.nav-item, .bnav-item').forEach((n) => {
    n.classList.toggle('active', n.getAttribute('data-page') === pageId);
  });

  const targetPage = document.getElementById('page-' + pageId);
  if (targetPage) targetPage.classList.add('active');
  refreshAllViews();
}

function initClockAndNetwork() {
  const updateClock = () => {
    const now = new Date();
    const dEl = document.getElementById('header-date');
    const tEl = document.getElementById('header-time');
    if (dEl) dEl.textContent = now.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
    if (tEl) tEl.textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  };
  updateClock();
  setInterval(updateClock, 30000);

  const updateNet = () => {
    const online = navigator.onLine;
    const pill = document.getElementById('network-status');
    const lbl = document.getElementById('network-label');
    if (pill && lbl) {
      pill.classList.toggle('online', online);
      pill.classList.toggle('offline', !online);
      lbl.textContent = online ? 'En ligne' : 'Mode hors ligne';
    }
  };
  updateNet();
  window.addEventListener('online', updateNet);
  window.addEventListener('offline', updateNet);
}

function initServiceWorkerUpdates() {
  if (!('serviceWorker' in navigator)) return;

  navigator.serviceWorker.register('./sw.js').then((reg) => {
    if (reg.waiting) {
      pendingServiceWorker = reg.waiting;
      showUpdateBanner();
    }

    reg.addEventListener('updatefound', () => {
      const newWorker = reg.installing;
      if (!newWorker) return;
      newWorker.addEventListener('statechange', () => {
        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
          pendingServiceWorker = newWorker;
          showUpdateBanner();
        }
      });
    });
  }).catch((err) => console.warn('SW non actif en local pur :', err));

  document.getElementById('btn-apply-update')?.addEventListener('click', () => {
    if (pendingServiceWorker) {
      pendingServiceWorker.postMessage({ type: 'SKIP_WAITING' });
    }
    window.location.reload();
  });

  document.getElementById('btn-check-update')?.addEventListener('click', async () => {
    if (!navigator.onLine) {
      alert('Connexion internet requise pour vérifier une nouvelle version.');
      return;
    }
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) {
      await reg.update();
      if (reg.waiting) {
        pendingServiceWorker = reg.waiting;
        showUpdateBanner();
      } else {
        alert(`Vous utilisez déjà la version ${APP_VERSION}.`);
      }
    }
  });
}

function showUpdateBanner() {
  document.getElementById('update-banner')?.classList.remove('hidden');
}

/* ==========================================================================
   BLOC 4 : RÈGLES MÉTIER RSE, GROUPAGES & INDEMNITÉS
   ========================================================================== */
function createEmptyDay(dateStr) {
  return {
    date: dateStr,
    type: 'travail',
    startTime: '',
    endTime: '',
    tracteur: state.params.defaultTracteur || '',
    remorque: '',
    remorqueType: 'Frigo',
    kmDirect: 0,
    kmStart: 0,
    kmEnd: 0,
    conduiteMin: 0,
    travailMin: 0,
    madMin: 0,
    nuitMin: 0,
    reposMin: 660,
    reposTardif: false,
    reposStatut: 'normal',
    reposHebdo: 'none',
    dossiers: [],
    groupages: [],
    relais: [],
    incidents: [],
    observations: '',
    indemnites: {
      pdj: 'none',
      midi: 'none',
      soir: 'none',
      decouche: 'none',
      blocage: 'none',
      dimanche: 'none'
    }
  };
}

function computeAmplitudeMinutes(startStr, endStr) {
  if (!startStr || !endStr) return 0;
  const [sh, sm] = startStr.split(':').map(Number);
  const [eh, em] = endStr.split(':').map(Number);
  if ([sh, sm, eh, em].some(Number.isNaN)) return 0;
  let startTotal = sh * 60 + sm;
  let endTotal = eh * 60 + em;
  if (endTotal < startTotal) endTotal += 24 * 60; // Quart à cheval sur minuit
  return endTotal - startTotal;
}
/* Récupère les numéros de groupage uniques saisis sur les étapes Déchargement de la journée */
function getDechargementGroupages(day) {
  if (!day || !Array.isArray(day.dossiers)) return [];
  const seen = new Set();
  const list = [];

  day.dossiers.forEach((item) => {
    if (item.actionType !== 'dechargement') return;
    const raw = item.groupageNum ?? item.groupage ?? item.numGroupage ?? '';
    const numGrp = String(raw).trim().toUpperCase();
    if (!numGrp || seen.has(numGrp)) return;
    seen.add(numGrp);

    list.push({
      numero: numGrp,
      nbClients: num(item.nbClients) || 2,
      multiUsines: Boolean(item.multiUsines),
      fromDechargement: true
    });
  });

  return list;
}

/* Vérifie si un groupage est valable et n'a pas déjà été déclenché la veille avec le même numéro */
function isGroupageEligible(grp, dayDate, allDays = state.days) {
  const numGrp = String(grp?.numero || '').trim().toUpperCase();
  if (!numGrp) return false;

  if (!grp.fromDechargement) {
    const clientCount = num(grp.nbClients);
    const multiUsines = Boolean(grp.multiUsines);
    if (clientCount < 2 && !multiUsines) return false;
  }

  if (typeof getPreviousDayISO === 'function' && Array.isArray(allDays) && dayDate) {
    const prevDateStr = getPreviousDayISO(dayDate);
    const prevDay = allDays.find((d) => d.date === prevDateStr);
    if (prevDay) {
      const prevList = [
        ...(Array.isArray(prevDay.groupages) ? prevDay.groupages : []),
        ...getDechargementGroupages(prevDay)
      ];
      const alreadyYesterday = prevList.some(
        (g) => String(g?.numero || '').trim().toUpperCase() === numGrp
      );
      if (alreadyYesterday) return false;
    }
  }

  return true;
}

function computeDayMetrics(day, allDays = state.days) {
  const directKm = num(day.kmDirect);
  const diffKm = day.kmEnd > day.kmStart ? day.kmEnd - day.kmStart : 0;
  const km = directKm > 0 ? directKm : diffKm;
  const amplitudeMin = computeAmplitudeMinutes(day.startTime, day.endTime);
  const tdsMin = num(day.conduiteMin) + num(day.travailMin) + num(day.madMin);

  // Règle 13h + 9h = 24h : au-delà de 13h (780 min) d'amplitude, décompte automatique d'un repos réduit de 9h
  const exceeds13h = amplitudeMin > 780;
  const autoReducedRest = exceeds13h || day.reposStatut === 'reduit';

  // Pas de fausse infraction repos si reposTardif est coché ou si repos >= 9h (540 min) en mode réduit
  let rseAlert = null;
  if (!day.reposTardif && day.type === 'travail') {
    const minRequired = autoReducedRest ? 540 : 660;
    if (day.reposMin > 0 && day.reposMin < minRequired) {
      rseAlert = `Repos journalier inférieur au minimum (${formatHM(minRequired)})`;
    }
  }

  const dechargementGroupages = typeof getDechargementGroupages === 'function'
    ? getDechargementGroupages(day)
    : [];
  const allCandidateGroupages = [
    ...(Array.isArray(day.groupages) ? day.groupages : []),
    ...dechargementGroupages
  ];
  const validGroupages = allCandidateGroupages.filter((g) => isGroupageEligible(g, day.date, allDays));

  const b = state.baremes;
  const ind = day.indemnites || {};

  let indemnitesEur = 0;
  if (ind.pdj === 'fr') indemnitesEur += num(b.pdj);
  if (ind.pdj === 'etr') indemnitesEur += num(b.pdjEtr);
  if (ind.midi === 'fr') indemnitesEur += num(b.midiFr);
  if (ind.midi === 'etr') indemnitesEur += num(b.midiEtr);
  if (ind.soir === 'fr') indemnitesEur += num(b.soirFr);
  if (ind.soir === 'etr') indemnitesEur += num(b.soirEtr);
  if (ind.decouche === 'fr') indemnitesEur += num(b.decoucheFr);
  if (ind.decouche === 'etr') indemnitesEur += num(b.decoucheEtr);

  if (ind.blocage === 'we_fr') indemnitesEur += num(b.blocWeFr);
  if (ind.blocage === 'we_etr') indemnitesEur += num(b.blocWeEtr);
  if (ind.blocage === 'ferie_fr') indemnitesEur += num(b.blocFerieFr);
  if (ind.blocage === 'ferie_etr') indemnitesEur += num(b.blocFerieEtr);

  if (ind.dimanche === 'lt3') indemnitesEur += num(b.dimLt3);
  if (ind.dimanche === 'ge3') indemnitesEur += num(b.dimGe3);

  indemnitesEur += validGroupages.length * num(b.groupage);

  if (day.type === 'referent') indemnitesEur += num(b.referent);
  if (day.type === 'formation') indemnitesEur += num(b.formation);

  // Heures de nuit payées au tarif horaire (pas en prime forfaitaire)
  indemnitesEur += (num(day.nuitMin) / 60) * num(b.heureNuit);

  return {
    km,
    amplitudeMin,
    tdsMin,
    exceeds13h,
    autoReducedRest,
    rseAlert,
    validGroupagesCount: validGroupages.length,
    indemnitesEur
  };
}
/* ==========================================================================
   BLOC 5 : SAISIE "NOUVELLE JOURNÉE" & SOUS-ONGLETS DYNAMIQUES
   ========================================================================== */
function loadDayIntoForm(dateStr) {
  const existing = state.days.find((d) => d.date === dateStr);
  currentDayDraft = existing ? JSON.parse(JSON.stringify(existing)) : createEmptyDay(dateStr);

  setVal('day-date', currentDayDraft.date);
  setVal('day-type', currentDayDraft.type);
  setVal('day-start', currentDayDraft.startTime);
  setVal('day-end', currentDayDraft.endTime);
  setVal('day-country', currentDayDraft.country || 'FR');
  updateFlagDisplay(currentDayDraft.country || 'FR');

  setVal('day-tracteur', currentDayDraft.tracteur);
  setVal('day-remorque', currentDayDraft.remorque);
  setVal('day-remorque-type', currentDayDraft.remorqueType);
  setVal('day-km-start', currentDayDraft.kmStart || '');
  setVal('day-km-end', currentDayDraft.kmEnd || '');
  setVal('day-km-direct', currentDayDraft.kmDirect || '');

  setHMInputs('day-conduite', currentDayDraft.conduiteMin);
  setHMInputs('day-travail', currentDayDraft.travailMin);
  setHMInputs('day-mad', currentDayDraft.madMin);
  setHMInputs('day-nuit', currentDayDraft.nuitMin);
  setHMInputs('day-repos', currentDayDraft.reposMin);

  setChecked('day-repos-tardif', currentDayDraft.reposTardif);
  setChecked('day-is-referent', currentDayDraft.type === 'referent');
  setVal('day-repos-statut', currentDayDraft.reposStatut);
  setVal('day-repos-hebdo', currentDayDraft.reposHebdo);
  setVal('day-observations', currentDayDraft.observations);

  setRadio('ind-pdj', currentDayDraft.indemnites.pdj);
  setRadio('ind-midi', currentDayDraft.indemnites.midi);
  setRadio('ind-soir', currentDayDraft.indemnites.soir);
  setRadio('ind-decouche', currentDayDraft.indemnites.decouche);
  setVal('day-blocage', currentDayDraft.indemnites.blocage);
  setVal('day-dimanche', currentDayDraft.indemnites.dimanche);

  renderDaySubLists();
  updateDayLiveCalculations();
}

function readFormIntoDraft() {
  currentDayDraft.date = getVal('day-date') || getTodayISO();
  currentDayDraft.type = getVal('day-type');
  currentDayDraft.startTime = getVal('day-start');
  currentDayDraft.endTime = getVal('day-end');

 const countrySelect = document.getElementById('day-country');
  currentDayDraft.country = countrySelect ? countrySelect.value : 'FR';
  const selectedOpt = countrySelect ? countrySelect.options[countrySelect.selectedIndex] : null;
  currentDayDraft.flag = selectedOpt?.getAttribute('data-cc') || 'fr';

  currentDayDraft.tracteur = getVal('day-tracteur').trim();
  currentDayDraft.remorque = getVal('day-remorque').trim();
  currentDayDraft.remorqueType = getVal('day-remorque-type');
  currentDayDraft.kmStart = num(getVal('day-km-start'));
  currentDayDraft.kmEnd = num(getVal('day-km-end'));
  currentDayDraft.kmDirect = num(getVal('day-km-direct'));

  currentDayDraft.conduiteMin = readTimeInputToMinutes('day-conduite-time');
  currentDayDraft.travailMin = readTimeInputToMinutes('day-travail-time');
  currentDayDraft.madMin = readTimeInputToMinutes('day-mad-time');
  currentDayDraft.nuitMin = readTimeInputToMinutes('day-nuit-time');
  currentDayDraft.reposMin = readHMInputs('day-repos');


  currentDayDraft.reposTardif = isChecked('day-repos-tardif');
  if (isChecked('day-is-referent') && currentDayDraft.type === 'travail') {
    currentDayDraft.type = 'referent';
    setVal('day-type', 'referent');
  }

  currentDayDraft.reposStatut = getVal('day-repos-statut');
  currentDayDraft.reposHebdo = getVal('day-repos-hebdo');
  currentDayDraft.observations = getVal('day-observations');

  currentDayDraft.indemnites = {
    pdj: getRadio('ind-pdj'),
    midi: getRadio('ind-midi'),
    soir: getRadio('ind-soir'),
    decouche: getRadio('ind-decouche'),
    blocage: getVal('day-blocage'),
    dimanche: getVal('day-dimanche')
  };

}
function minutesToTimeInput(totalMin) {
  const safe = Math.max(0, num(totalMin));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function readTimeInputToMinutes(id) {
  const val = getVal(id);
  if (!val || !val.includes(':')) return 0;
  const [hStr, mStr] = val.split(':');
  return Math.max(0, (num(hStr) * 60) + num(mStr));
}

function updateFlagDisplay(countryCode) {
  const select = document.getElementById('day-country');
  const imgEl = document.getElementById('day-flag-img');
  if (!select || !imgEl) return;
  const opt = Array.from(select.options).find((o) => o.value === countryCode) || select.options[0];
  const cc = (opt?.getAttribute('data-cc') || 'fr').toLowerCase();
  imgEl.src = cc === 'un' ? 'https://flagcdn.com/w40/eu.png' : `https://flagcdn.com/w40/${cc}.png`;
  imgEl.alt = countryCode || 'FR';
}

function computeNightMinutesFromShift(startStr, endStr, nightStartMin = 21 * 60, nightEndMin = 6 * 60) {
  if (!startStr || !endStr || !startStr.includes(':') || !endStr.includes(':')) return 0;

  const [sh, sm] = startStr.split(':').map(Number);
  const [eh, em] = endStr.split(':').map(Number);
  if ([sh, sm, eh, em].some(Number.isNaN)) return 0;

  let start = sh * 60 + sm;
  let end = eh * 60 + em;
  if (end <= start) end += 24 * 60; // Quart à cheval sur minuit ou fin le lendemain

  // Fenêtre de nuit [nightStartMin, nightEndMin] répétée sur 2 jours pour couvrir les quarts > 24h ou minuit
  let totalNight = 0;
  for (const offset of [-24 * 60, 0, 24 * 60, 48 * 60]) {
    let winStart = offset + nightStartMin;
    let winEnd = offset + nightEndMin;
    if (winEnd <= winStart) winEnd += 24 * 60;

    const overlapStart = Math.max(start, winStart);
    const overlapEnd = Math.min(end, winEnd);
    if (overlapEnd > overlapStart) {
      totalNight += overlapEnd - overlapStart;
    }
  }

  return totalNight;
}

function updateDayLiveCalculations() {
  readFormIntoDraft();
  updateFlagDisplay(currentDayDraft.country);
  const calc = computeDayMetrics(currentDayDraft, state.days);

  setText('day-amplitude-display', formatHM(calc.amplitudeMin));
  setText('day-tds-display', formatHM(calc.tdsMin));
  setText('day-km-total', `${calc.km} km`);
  setText('day-indemnites-total', `${calc.indemnitesEur.toFixed(2)} €`);

  const statusEl = document.getElementById('day-rse-status');
  if (statusEl) {
    statusEl.classList.remove('status-ok', 'status-warn', 'status-danger');
    if (calc.rseAlert) {
      statusEl.classList.add('status-danger');
      statusEl.textContent = `⚠ ${calc.rseAlert}`;
    } else if (calc.exceeds13h) {
      statusEl.classList.add('status-warn');
      statusEl.textContent = 'ℹ Amplitude > 13h : repos réduit (9h) décompté automatiquement';
    } else {
      statusEl.classList.add('status-ok');
      statusEl.textContent = '✓ Conforme — Aucune infraction';
    }
  }
}
function getRelayFlagUrlFromValue(rawPays) {
  const select = document.getElementById('day-country');
  const val = String(rawPays || 'FR').trim();

  if (select) {
    const matchedOpt = Array.from(select.options).find(
      (o) =>
        o.value.toLowerCase() === val.toLowerCase() ||
        o.textContent.toLowerCase().includes(val.toLowerCase()) ||
        (o.getAttribute('data-cc') || '').toLowerCase() === val.toLowerCase()
    );
    const cc = (matchedOpt?.getAttribute('data-cc') || 'fr').toLowerCase();
    return cc === 'un' ? 'https://flagcdn.com/w40/eu.png' : `https://flagcdn.com/w40/${cc}.png`;
  }

  return 'https://flagcdn.com/w40/fr.png';
}

function buildRelayCountrySelectHtml(index, rawPays) {
  const select = document.getElementById('day-country');
  const val = String(rawPays || 'FR').trim();
  const flagUrl = getRelayFlagUrlFromValue(val);

  if (!select) {
    return `<input type="text" class="input-dark" placeholder="Pays" value="${esc(val)}" onchange="updateSubItem('dossiers', ${index}, 'pays', this.value)" />`;
  }

  const optionsHtml = Array.from(select.options)
    .map((o) => {
      const cc = (o.getAttribute('data-cc') || 'fr').toLowerCase();
      const label = o.textContent.trim();
      const isSelected =
        o.value.toLowerCase() === val.toLowerCase() ||
        label.toLowerCase() === val.toLowerCase() ||
        cc === val.toLowerCase();
      return `<option value="${esc(o.value)}" data-cc="${esc(cc)}" ${isSelected ? 'selected' : ''}>${esc(label)}</option>`;
    })
    .join('');

  return `
    <div style="display: flex; align-items: center; gap: 8px;">
      <img src="${flagUrl}" alt="${esc(val)}" style="width: 28px; height: 20px; object-fit: cover; border-radius: 3px; flex-shrink: 0;" />
      <select class="input-dark" onchange="updateSubItem('dossiers', ${index}, 'pays', this.value); renderDaySubLists();">
        ${optionsHtml}
      </select>
    </div>
  `;
}
function compressLitigeImage(file, maxWidth = 1024, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function handleDossierLitigePhotos(index, fileList) {
  const item = currentDayDraft.dossiers[index];
  if (!item || !fileList || fileList.length === 0) return;
  if (!Array.isArray(item.litigePhotos)) item.litigePhotos = [];

  for (const file of Array.from(fileList)) {
    if (!file.type.startsWith('image/')) continue;
    try {
      const dataUrl = await compressLitigeImage(file);
      item.litigePhotos.push({
        name: file.name || 'photo-litige.jpg',
        dataUrl
      });
    } catch (err) {
      console.error('Erreur compression photo litige :', err);
    }
  }

  renderDaySubLists();
  updateDayLiveCalculations();
}

function removeDossierLitigePhoto(dossierIndex, photoIndex) {
  const item = currentDayDraft.dossiers[dossierIndex];
  if (!item || !Array.isArray(item.litigePhotos)) return;
  item.litigePhotos.splice(photoIndex, 1);
  renderDaySubLists();
  updateDayLiveCalculations();
}

function buildDossierLitigeHtml(item, i) {
  const photos = Array.isArray(item.litigePhotos) ? item.litigePhotos : [];
  const hasLitige = Boolean(item.hasLitige);

  return `
    <div style="margin-top: 10px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.12);">
      <label class="checkbox-inline" style="color: ${hasLitige ? '#f87171' : 'inherit'}; font-weight: 600;">
        <input type="checkbox" ${hasLitige ? 'checked' : ''} onchange="updateSubItem('dossiers', ${i}, 'hasLitige', this.checked); renderDaySubLists();" />
        ⚠️ Litige sur cette étape
      </label>

      ${hasLitige ? `
        <div style="margin-top: 8px; padding: 10px; border-radius: 8px; background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.35);">
          <div class="dashboard-grid two-cols">
            <input type="text" class="input-dark" placeholder="Type de litige (ex: Colis manquant, Palette abîmée, Retard...)" value="${esc(item.litigeType || '')}" onchange="updateSubItem('dossiers', ${i}, 'litigeType', this.value)" />
            <label class="btn btn-blue btn-sm" style="cursor: pointer; text-align: center; display: inline-flex; align-items: center; justify-content: center;">
              📷 Ajouter des photos
              <input type="file" accept="image/*" capture="environment" multiple style="display: none;" onchange="handleDossierLitigePhotos(${i}, this.files)" />
            </label>
          </div>
          <textarea class="input-dark" rows="2" style="margin-top: 8px; width: 100%;" placeholder="Détails du litige (réserves CMR/BL, interlocuteur, constat...)" onchange="updateSubItem('dossiers', ${i}, 'litigeDetail', this.value)">${esc(item.litigeDetail || '')}</textarea>
          ${photos.length > 0 ? `
            <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px;">
              ${photos.map((p, pIdx) => `
                <div style="position: relative; width: 76px; height: 76px; border-radius: 6px; overflow: hidden; border: 1px solid rgba(255,255,255,0.25);">
                  <img src="${p.dataUrl}" alt="${esc(p.name || 'Litige')}" style="width: 100%; height: 100%; object-fit: cover; cursor: pointer;" onclick="window.open(this.src, '_blank')" />
                  <button type="button" onclick="removeDossierLitigePhoto(${i}, ${pIdx})" title="Supprimer cette photo" style="position: absolute; top: 2px; right: 2px; background: rgba(220,38,38,0.9); color: #fff; border: none; border-radius: 4px; width: 20px; height: 20px; cursor: pointer; font-weight: bold; line-height: 1;">×</button>
                </div>
              `).join('')}
            </div>
          ` : ''}
        </div>
      ` : ''}
    </div>
  `;
}
function renderDaySubLists() {
  setText('tab-count-dossiers', currentDayDraft.dossiers.length);
  setText('tab-count-groupages', currentDayDraft.groupages.length);
  setText('tab-count-relais', currentDayDraft.relais.length);
  setText('tab-count-incidents', currentDayDraft.incidents.length);
  setText('count-relais-btn', currentDayDraft.relais.length);

  // Dossiers
  const dosContainer = document.getElementById('dossiers-list');
  if (dosContainer) {
    dosContainer.innerHTML = currentDayDraft.dossiers.length === 0
      ? '<div class="empty-box">Aucune étape enregistrée sur cette journée.</div>'
      : currentDayDraft.dossiers.map((item, i) => {
        const type = item.actionType || 'chargement';
        const grpEligible = type === 'dechargement' && isGroupageEligible({
          numero: item.groupageNum,
          nbClients: item.nbClients ?? 2,
          multiUsines: item.multiUsines ?? false,
          fromDechargement: true
        }, currentDayDraft.date, state.days);

        let fieldsHtml = '';
        if (type === 'chargement' || type === 'dechargement') {
          fieldsHtml = `
            <div class="dashboard-grid three-cols">
              <input type="text" class="input-dark" placeholder="N° Dossier" value="${esc(item.numero || '')}" onchange="updateSubItem('dossiers', ${i}, 'numero', this.value)" />
              <input type="text" class="input-dark" placeholder="Client" value="${esc(item.client || '')}" onchange="updateSubItem('dossiers', ${i}, 'client', this.value)" />
              <div class="dashboard-grid two-cols">
                <input type="text" class="input-dark" placeholder="Ville" value="${esc(item.ville || '')}" onchange="updateSubItem('dossiers', ${i}, 'ville', this.value)" />
                <input type="text" class="input-dark" placeholder="Pays" value="${esc(item.pays || '')}" onchange="updateSubItem('dossiers', ${i}, 'pays', this.value)" />
              </div>
            </div>
            <div class="dashboard-grid two-cols">
              <label class="field-inline">Arrivée <input type="time" class="input-dark" value="${esc(item.heureArrivee || '')}" onchange="updateSubItem('dossiers', ${i}, 'heureArrivee', this.value)" /></label>
              <label class="field-inline">Départ <input type="time" class="input-dark" value="${esc(item.heureDepart || '')}" onchange="updateSubItem('dossiers', ${i}, 'heureDepart', this.value)" /></label>
            </div>
            ${type === 'dechargement' ? `
              <div class="dashboard-grid two-cols">
                <input type="text" class="input-dark" placeholder="N° Groupage (déclenche la prime)" value="${esc(item.groupageNum || '')}" oninput="updateSubItem('dossiers', ${i}, 'groupageNum', this.value); updateDayLiveCalculations();" onchange="updateSubItem('dossiers', ${i}, 'groupageNum', this.value); updateDayLiveCalculations(); renderDaySubLists();" />
                <span class="hint-text">${grpEligible ? '✅ Prime groupage débloquée au déchargement' : '⏸ Saisir un N° de groupage (non fait la veille)'}</span>
              </div>
            ` : ''}
          `;
        } else if (type === 'repos') {
          fieldsHtml = `
            <div class="dashboard-grid three-cols">
              <input type="text" class="input-dark" placeholder="Nom du parking / Aire" value="${esc(item.lieu || '')}" onchange="updateSubItem('dossiers', ${i}, 'lieu', this.value)" />
              <input type="text" class="input-dark" placeholder="Ville" value="${esc(item.ville || '')}" onchange="updateSubItem('dossiers', ${i}, 'ville', this.value)" />
              <input type="text" class="input-dark" placeholder="Pays" value="${esc(item.pays || '')}" onchange="updateSubItem('dossiers', ${i}, 'pays', this.value)" />
            </div>
            <div class="dashboard-grid two-cols">
              <input type="text" class="input-dark" placeholder="Coordonnées GPS (ex: 50.9513, 1.8587)" value="${esc(item.gps || '')}" onchange="updateSubItem('dossiers', ${i}, 'gps', this.value)" />
              <button type="button" class="btn btn-blue btn-sm" onclick="fillReposGps(${i})">📍 Récupérer ma position GPS</button>
            </div>
            <div class="dashboard-grid three-cols" style="margin-top: 8px;">
              <label class="checkbox-inline"><input type="checkbox" ${item.hasDouche ? 'checked' : ''} onchange="updateSubItem('dossiers', ${i}, 'hasDouche', this.checked)" /> 🚿 Douches</label>
              <label class="checkbox-inline"><input type="checkbox" ${item.hasToilette ? 'checked' : ''} onchange="updateSubItem('dossiers', ${i}, 'hasToilette', this.checked)" /> 🚻 Toilettes</label>
              <label class="checkbox-inline"><input type="checkbox" ${item.isEclaire ? 'checked' : ''} onchange="updateSubItem('dossiers', ${i}, 'isEclaire', this.checked)" /> 💡 Éclairé</label>
              <label class="checkbox-inline"><input type="checkbox" ${item.isSecurise ? 'checked' : ''} onchange="updateSubItem('dossiers', ${i}, 'isSecurise', this.checked)" /> 🛡️ Parking sécurisé</label>
              <label class="checkbox-inline"><input type="checkbox" ${item.isTravis ? 'checked' : ''} onchange="updateSubItem('dossiers', ${i}, 'isTravis', this.checked)" /> 🅿️ Parking Travis</label>
              <label class="checkbox-inline"><input type="checkbox" ${item.hasResto ? 'checked' : ''} onchange="updateSubItem('dossiers', ${i}, 'hasResto', this.checked)" /> 🍽️ Restauration</label>
            </div>
            <input type="text" class="input-dark" style="margin-top: 8px;" placeholder="Infos utiles (code barrière, tarif, calme, places dispo...)" value="${esc(item.noteParking || '')}" onchange="updateSubItem('dossiers', ${i}, 'noteParking', this.value)" />
          `;
      } else if (type === 'relais') {
          fieldsHtml = `
            <div class="dashboard-grid three-cols">
              <input type="text" class="input-dark" placeholder="Nom et prénom du chauffeur" value="${esc(item.chauffeurRelais || '')}" onchange="updateSubItem('dossiers', ${i}, 'chauffeurRelais', this.value)" />
              <input type="text" class="input-dark" placeholder="Immatriculation remorque décrochée" value="${esc(item.remorqueDecrochee || '')}" onchange="updateSubItem('dossiers', ${i}, 'remorqueDecrochee', this.value)" />
              <input type="text" class="input-dark" placeholder="Immatriculation remorque récupérée" value="${esc(item.remorqueRecuperee || '')}" onchange="updateSubItem('dossiers', ${i}, 'remorqueRecuperee', this.value)" />
            </div>
            <div class="dashboard-grid three-cols">
              <input type="text" class="input-dark" placeholder="Ville" value="${esc(item.ville || '')}" onchange="updateSubItem('dossiers', ${i}, 'ville', this.value)" />
              ${buildRelayCountrySelectHtml(i, item.pays)}
              <label class="field-inline">Heure relais <input type="time" class="input-dark" value="${esc(item.heureArrivee || '')}" onchange="updateSubItem('dossiers', ${i}, 'heureArrivee', this.value)" /></label>
            </div>
          `;
        }
         if (type === 'chargement' || type === 'dechargement' || type === 'relais') {
          fieldsHtml += buildDossierLitigeHtml(item, i);
        }

        return `
          <div class="item-box">
            <div class="subtab-header">
              <select class="input-dark" onchange="updateSubItem('dossiers', ${i}, 'actionType', this.value); renderDaySubLists();">
                <option value="chargement" ${type === 'chargement' ? 'selected' : ''}>Chargement</option>
                <option value="dechargement" ${type === 'dechargement' ? 'selected' : ''}>Déchargement</option>
                <option value="repos" ${type === 'repos' ? 'selected' : ''}>Repos</option>
                <option value="relais" ${type === 'relais' ? 'selected' : ''}>Relais</option>
              </select>
              <button type="button" class="btn btn-red btn-sm" onclick="removeSubItem('dossiers', ${i})">Supprimer</button>
            </div>
            ${fieldsHtml}
          </div>
        `;
      }).join('');
  }

  // Groupages (avec règle numéro de groupage, >= 2 clients ou multi-usines, sans doublon lendemain)
  const grpContainer = document.getElementById('groupages-list');
  if (grpContainer) {
    grpContainer.innerHTML = currentDayDraft.groupages.length === 0
      ? '<div class="empty-box">Aucun groupage ajouté sur cette journée.</div>'
      : currentDayDraft.groupages.map((g, i) => {
        const eligible = isGroupageEligible(g, currentDayDraft.date, state.days);
        return `
          <div class="item-box">
            <div class="dashboard-grid three-cols">
              <input type="text" class="input-dark" placeholder="N° Groupage (ex: GP-4587)" value="${esc(g.numero || '')}" onchange="updateSubItem('groupages', ${i}, 'numero', this.value); renderDaySubLists();" />
              <input type="number" min="1" class="input-dark" placeholder="Nb clients" value="${num(g.nbClients || 1)}" onchange="updateSubItem('groupages', ${i}, 'nbClients', num(this.value)); renderDaySubLists();" />
              <label class="checkbox-inline">
                <input type="checkbox" ${g.multiUsines ? 'checked' : ''} onchange="updateSubItem('groupages', ${i}, 'multiUsines', this.checked); renderDaySubLists();" />
                1 client / usines différentes
              </label>
            </div>
            <div class="subtab-header">
              <span class="hint-text">${eligible ? '✅ Éligible à la prime groupage' : '⏸ Non déclenché (vérifier n°, ≥ 2 clients ou multi-usines, et pas même n° la veille)'}</span>
              <button type="button" class="btn btn-red btn-sm" onclick="removeSubItem('groupages', ${i})">Supprimer</button>
            </div>
          </div>
        `;
      }).join('');
  }
 

  // Incidents
  const incContainer = document.getElementById('incidents-list');
  if (incContainer) {
    incContainer.innerHTML = currentDayDraft.incidents.length === 0
      ? '<div class="empty-box">Aucun incident signalé.</div>'
      : currentDayDraft.incidents.map((inc, i) => `
        <div class="item-box">
          <div class="dashboard-grid two-cols">
            <input type="text" class="input-dark" placeholder="Type (Retard, Contrôle, Panne, Litige...)" value="${esc(inc.type || '')}" onchange="updateSubItem('incidents', ${i}, 'type', this.value)" />
            <button type="button" class="btn btn-red btn-sm" onclick="removeSubItem('incidents', ${i})">Supprimer</button>
          </div>
          <input type="text" class="input-dark" placeholder="Détails / note tachygraphe" value="${esc(inc.detail || '')}" onchange="updateSubItem('incidents', ${i}, 'detail', this.value)" />
        </div>
      `).join('');
  }
}

function updateSubItem(listKey, index, field, value) {
  if (!currentDayDraft[listKey][index]) return;
  currentDayDraft[listKey][index][field] = value;
  updateDayLiveCalculations();
}

function removeSubItem(listKey, index) {
  currentDayDraft[listKey].splice(index, 1);
  renderDaySubLists();
  updateDayLiveCalculations();
}

function saveCurrentDay() {
  readFormIntoDraft();
  const idx = state.days.findIndex((d) => d.date === currentDayDraft.date);
  const copy = JSON.parse(JSON.stringify(currentDayDraft));
  if (idx >= 0) state.days[idx] = copy;
  else state.days.push(copy);

  state.days.sort((a, b) => b.date.localeCompare(a.date));
  saveState();
  refreshAllViews();
  alert(`Journée du ${copy.date} enregistrée !`);

  if (copy.tracteur) {
    state.params.defaultTracteur = copy.tracteur;
  }
}

function initDayEvents() {
  document.querySelectorAll('#page-journee input, #page-journee select, #page-journee textarea').forEach((el) => {
    el.addEventListener('input', updateDayLiveCalculations);
    el.addEventListener('change', updateDayLiveCalculations);
  });

  document.getElementById('day-date')?.addEventListener('change', (e) => {
    loadDayIntoForm(e.target.value || getTodayISO());
  });

  document.getElementById('btn-prev-day')?.addEventListener('click', () => {
    loadDayIntoForm(getPreviousDayISO(getVal('day-date') || getTodayISO()));
  });

  document.getElementById('btn-next-day')?.addEventListener('click', () => {
    loadDayIntoForm(getNextDayISO(getVal('day-date') || getTodayISO()));
  });

  document.getElementById('btn-duplicate-day')?.addEventListener('click', () => {
    if (state.days.length === 0) return alert('Aucune journée précédente à dupliquer.');
    const source = JSON.parse(JSON.stringify(state.days[0]));
    source.date = getVal('day-date') || getTodayISO();
    currentDayDraft = source;
    const idx = state.days.findIndex((d) => d.date === source.date);
    if (idx >= 0) state.days[idx] = source;
    loadDayIntoForm(source.date);
  });

  document.getElementById('btn-save-day')?.addEventListener('click', saveCurrentDay);

  document.getElementById('btn-reset-day')?.addEventListener('click', () => {
    if (confirm('Réinitialiser la saisie de cette journée ?')) {
      currentDayDraft = createEmptyDay(getVal('day-date') || getTodayISO());
      loadDayIntoForm(currentDayDraft.date);
      document.getElementById('btn-add-dossier')?.addEventListener('click', () => {
    currentDayDraft.dossiers.push({
      actionType: 'chargement',
      numero: '',
      client: '',
      ville: '',
      pays: '',
      heureArrivee: '',
      heureDepart: '',
      groupageNum: '',
      chauffeurRelais: '',
      remorqueRecuperee: ''
    });
    renderDaySubLists();
  });
    }
  });

  ['day-start', 'day-end'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      const onShiftChange = () => {
        const autoNightMin = computeNightMinutesFromShift(getVal('day-start'), getVal('day-end'));
        setVal('day-nuit-time', minutesToTimeInput(autoNightMin));
        updateDayLiveCalculations();
      };
      el.addEventListener('input', onShiftChange);
      el.addEventListener('change', onShiftChange);
    }
  });

  document.getElementById('btn-add-dossier')?.addEventListener('click', () => {
    currentDayDraft.dossiers.push({ numero: '', groupage: '', client: '', chargement: '', dechargement: '' });
    renderDaySubLists();
  });

  document.getElementById('btn-add-groupage')?.addEventListener('click', () => {
    currentDayDraft.groupages.push({ numero: '', nbClients: 2, multiUsines: false });
    renderDaySubLists();
  });

  document.getElementById('btn-add-relais')?.addEventListener('click', () => {
    currentDayDraft.relais.push({ nouvelleRemorque: '', lieu: '' });
    renderDaySubLists();
  });

  document.getElementById('btn-quick-relais')?.addEventListener('click', () => {
    document.querySelector('[data-subtab="relais"]')?.click();
    currentDayDraft.relais.push({ nouvelleRemorque: '', lieu: '' });
    renderDaySubLists();
  });

  document.getElementById('btn-add-incident')?.addEventListener('click', () => {
    currentDayDraft.incidents.push({ type: '', detail: '' });
    renderDaySubLists();
  });

  // Actions rapides de l'accueil
  document.getElementById('qa-new-day')?.addEventListener('click', () => openPage('journee'));
  document.getElementById('qa-new-dossier')?.addEventListener('click', () => {
    openPage('journee');
    document.querySelector('[data-subtab="dossiers"]')?.click();
    currentDayDraft.dossiers.push({ numero: '', groupage: '', client: '', chargement: '', dechargement: '' });
    renderDaySubLists();
  });
  document.getElementById('qa-new-relais')?.addEventListener('click', () => {
    openPage('journee');
    document.querySelector('[data-subtab="relais"]')?.click();
    currentDayDraft.relais.push({ nouvelleRemorque: '', lieu: '' });
    renderDaySubLists();
  });
  document.getElementById('qa-new-groupage')?.addEventListener('click', () => {
    openPage('journee');
    document.querySelector('[data-subtab="groupages"]')?.click();
    currentDayDraft.groupages.push({ numero: '', nbClients: 2, multiUsines: false });
    renderDaySubLists();
  });
  document.getElementById('qa-new-incident')?.addEventListener('click', () => {
    openPage('journee');
    document.querySelector('[data-subtab="incidents"]')?.click();
    currentDayDraft.incidents.push({ type: '', detail: '' });
    renderDaySubLists();
  });
}

/* ==========================================================================
   BLOC 6 : AFFICHAGE ACCUEIL, ARCHIVES, CALENDRIER & STATISTIQUES
   ========================================================================== */
function refreshAllViews() {
  renderAccueil();
  renderArchives();
  renderCalendar();
  renderStatistics();
  renderPaie();
  renderNotes();
  renderParams();
}

function renderAccueil() {
  const monthInput = document.getElementById('home-month-filter');
  if (monthInput && !monthInput.value) monthInput.value = getCurrentMonthStr();
  const activeMonth = monthInput ? monthInput.value : getCurrentMonthStr();

  const searchTerm = (getVal('home-search-input') || '').trim().toLowerCase();
  const monthDays = state.days.filter((d) => {
    if (activeMonth && !d.date.startsWith(activeMonth)) return false;
    if (!searchTerm) return true;
    const blob = JSON.stringify(d).toLowerCase();
    return blob.includes(searchTerm);
  });

  let conduite = 0, travail = 0, mad = 0, tds = 0, amp = 0, nuit = 0;
  let kmTotal = 0, kmMax = 0, dossiersCount = 0, grpCount = 0, relaisCount = 0, paieTotal = 0;
  const clientsSet = new Set();

  let pdj = 0, pdjEtr = 0, midiFr = 0, midiEtr = 0, soirFr = 0, soirEtr = 0;
  let decFr = 0, decEtr = 0, blocWeFr = 0, blocWeEtr = 0, blocFerieFr = 0, blocFerieEtr = 0;
  let dimLt3 = 0, dimGe3 = 0, refDays = 0, formDays = 0, alertsCount = 0;
  let ampOver13Count = 0;
  let cond10Count = 0;
  let reposNormalCount = 0;
  let reposReduitCount = 0;

  monthDays.forEach((d) => {
    const m = computeDayMetrics(d, state.days);
    conduite += num(d.conduiteMin);
    travail += num(d.travailMin);
    mad += num(d.madMin);
    tds += m.tdsMin;
    amp += m.amplitudeMin;
    nuit += num(d.nuitMin);
    kmTotal += m.km;
    if (m.km > kmMax) kmMax = m.km;
    if (d.type === 'travail' || d.type === 'referent' || d.type === 'formation') {
      if (m.exceeds13h) ampOver13Count++;
      if (num(d.conduiteMin) >= 540) cond10Count++;
      if (m.autoReducedRest) {
        reposReduitCount++;
      } else if (num(d.reposMin) >= 660) {
        reposNormalCount++;
      }
    }

   const vraisDossiers = (d.dossiers || []).filter((item) => item && item.type !== 'relais' && item.actionType !== 'relais'
);
     dossiersCount += vraisDossiers.length;
     relaisCount += getDayRelaisCount(d);

    const ind = d.indemnites || {};
    if (ind.pdj === 'fr') pdj++;
    if (ind.pdj === 'etr') pdjEtr++;
    if (ind.midi === 'fr') midiFr++;
    if (ind.midi === 'etr') midiEtr++;
    if (ind.soir === 'fr') soirFr++;
    if (ind.soir === 'etr') soirEtr++;
    if (ind.decouche === 'fr') decFr++;
    if (ind.decouche === 'etr') decEtr++;
    if (ind.blocage === 'we_fr') blocWeFr++;
    if (ind.blocage === 'we_etr') blocWeEtr++;
    if (ind.blocage === 'ferie_fr') blocFerieFr++;
    if (ind.blocage === 'ferie_etr') blocFerieEtr++;
    if (ind.dimanche === 'lt3') dimLt3++;
    if (ind.dimanche === 'ge3') dimGe3++;

    if (d.type === 'referent') refDays++;
    if (m.rseAlert || (d.incidents && d.incidents.length > 0)) alertsCount++;
  });

  setText('dash-conduite', formatHM(conduite));
  setText('dash-travail', formatHM(travail));
  setText('dash-mad', formatHM(mad));
  setText('dash-tds', formatHM(tds));
  setText('dash-amplitude', formatHM(amp));
  setText('dash-nuit', formatHM(nuit));

  setText('dash-jours', monthDays.length);
  setText('dash-dossiers', dossiersCount);
  setText('dash-clients', clientsSet.size);
  setText('dash-groupages', grpCount);
  setText('dash-relais', relaisCount);

  setText('dash-km-total', `${kmTotal} km`);
  setText('dash-km-moy', `${monthDays.length ? Math.round(kmTotal / monthDays.length) : 0} km`);
  setText('dash-km-max', `${kmMax} km`);

  setText('dash-ind-pdj', `${pdj} / ${pdjEtr}`);
  setText('dash-ind-midi', `${midiFr} / ${midiEtr}`);
  setText('dash-ind-soir', `${soirFr} / ${soirEtr}`);
  setText('dash-ind-decouche', `${decFr} / ${decEtr}`);
  setText('dash-ind-bloc-we', `${blocWeFr} / ${blocWeEtr}`);
  setText('dash-ind-bloc-ferie', `${blocFerieFr} / ${blocFerieEtr}`);
  setText('dash-ind-groupage', grpCount);
  setText('dash-ind-dim', `${dimLt3} / ${dimGe3}`);
  setText('dash-ind-ref', refDays);
  setText('dash-rse-amp15', `${ampOver13Count} / 3 sem.`);
  setText('dash-rse-cond10', `${cond10Count} / 2 sem.`);
  setText('dash-rse-rep-norm', reposNormalCount);
  setText('dash-rse-rep-red', `${reposReduitCount} / 3 sem.`);
  setText('dash-rse-inf', alertsCount);
  setText('dash-paie-total', `${paieTotal.toFixed(2)} €`);

  setText('dash-alertes-count', alertsCount);
  setText('dash-alertes-text', alertsCount > 0 ? `${alertsCount} alerte(s) ou incident(s) sur la période.` : 'Aucune alerte active sur le mois sélectionné.');

  const lastDay = state.days[0];
  setText('dash-remorque-num', lastDay && lastDay.remorque ? lastDay.remorque : 'AUCUNE REMORQUE');
  setText('dash-remorque-type', `Configuration : ${lastDay && lastDay.remorqueType ? lastDay.remorqueType : '—'}`);
  setText('dash-remorque-tracteur', `Tracteur : ${lastDay && lastDay.tracteur ? lastDay.tracteur : '—'}`);

  const recentDaysEl = document.getElementById('dash-recent-days');
  if (recentDaysEl) {
    recentDaysEl.innerHTML = state.days.length === 0
      ? 'Aucune journée enregistrée pour le moment.'
      : state.days.slice(0, 3).map((d) => {
        const m = computeDayMetrics(d, state.days);
        return `<div class="stat-row"><span>${d.date} (${d.remorque || '—'})</span><strong>${m.km} km • ${m.indemnitesEur.toFixed(2)} €</strong></div>`;
      }).join('');
  }
}


function deleteArchivedDay(dateStr) {
  if (!dateStr) return;
  if (!confirm(`Supprimer définitivement la journée du ${dateStr} ?`)) return;

  state.days = state.days.filter((d) => d.date !== dateStr);
  saveState();

  if (currentDayDraft && currentDayDraft.date === dateStr) {
    loadDayIntoForm(dateStr);
  }

  refreshAllViews();
}
function renderArchives() {
  const q = (getVal('arch-search') || '').trim().toLowerCase();
  const status = getVal('arch-status') || 'all';
  const month = getVal('arch-month') || '';

  const filtered = state.days.filter((d) => {
    if (month && !d.date.startsWith(month)) return false;
    if (status === 'travail' && d.type !== 'travail') return false;
    if (status === 'referent' && d.type !== 'referent') return false;
    if (status === 'litige' && (!d.incidents || d.incidents.length === 0)) return false;
    if (q && !JSON.stringify(d).toLowerCase().includes(q)) return false;
    return true;
  });

  setText('archives-count', `${filtered.length} / ${state.days.length}`);

  let cMin = 0, tdsMin = 0, ampMin = 0, grpN = 0, dosN = 0, kmN = 0, eurN = 0;
  filtered.forEach((d) => {
    const m = computeDayMetrics(d, state.days);
    cMin += num(d.conduiteMin);
    tdsMin += m.tdsMin;
    ampMin += m.amplitudeMin;
    grpN += m.validGroupagesCount;
    dosN += (d.dossiers || []).length;
    kmN += m.km;
    eurN += m.indemnitesEur;
  });

  setText('arch-sum-days', filtered.length);
  setText('arch-sum-conduite', formatHM(cMin));
  setText('arch-sum-tds', formatHM(tdsMin));
  setText('arch-sum-amp', formatHM(ampMin));
  setText('arch-sum-grp', `${grpN} grp • ${dosN} dos`);
  setText('arch-sum-km', `${kmN} km`);
  setText('arch-sum-money', `${eurN.toFixed(2)} €`);

  const listEl = document.getElementById('archives-list');
  if (!listEl) return;

  if (filtered.length === 0) {
    listEl.innerHTML = '<div class="card empty-box">Aucune journée ne correspond à cette recherche.</div>';
    return;
  }

  listEl.innerHTML = filtered.map((d) => {
    const m = computeDayMetrics(d, state.days);
    const quart = (d.startTime && d.endTime) ? ` • Quart ${esc(d.startTime)} → ${esc(d.endTime)}` : '';
    const grpText = m.validGroupagesCount > 0 ? `${m.validGroupagesCount} grp` : '—';
    const opsList = (Array.isArray(d.dossiers) ? d.dossiers : [])
      .map((op) => {
        const labelNum = op.numero ? `Dossier ${esc(op.numero)}` : esc(op.actionType || 'Étape');
        const lieuClient = [op.client, op.ville, op.pays ? `(${op.pays})` : ''].filter(Boolean).join(' ');
        const horaire = (op.heureArrivee || op.heureDepart)
          ? ` [${esc(op.heureArrivee || '')}→${esc(op.heureDepart || '')}]`
          : '';
        return `${labelNum}${lieuClient ? ' — ' + esc(lieuClient) : ''}${horaire}`;
      })
      .filter(Boolean);

    return `
      <div class="card archive-card-compact">
        <div class="archive-top-row">
          <div class="archive-title">
            <strong>${esc(d.date)}</strong> — ${esc(d.type || 'travail')}${quart}
          </div>
          <div class="archive-actions">
            <button type="button" class="btn btn-blue btn-sm" onclick="editArchivedDay('${esc(d.date)}')">Modifier</button>
            <button type="button" class="btn btn-red btn-sm" data-delete-date="${esc(d.date)}">Supprimer</button>
          </div>
        </div>

        <div class="archive-meta-line archive-times">
          Amplitude : <strong>${formatHM(m.amplitudeMin)}</strong> • TDS : <strong>${formatHM(m.tdsMin)}</strong> • Conduite : <strong>${formatHM(d.conduiteMin)}</strong>
          <span class="archive-amount">${m.indemnitesEur.toFixed(2).replace('.', ',')} €</span>
        </div>

        <div class="archive-meta-line">
          Tracteur : <strong>${esc(d.tracteur || '—')}</strong> • Remorques : <strong>${esc(d.remorque || '—')}</strong> • Groupages : <strong>${grpText}</strong> • Km : <strong>${m.km}</strong>
        </div>

        <div class="archive-ops-line">
          Opérations : ${opsList.length > 0 ? opsList.join(' • ') : '—'}
        </div>
      </div>
    `;
  }).join('');

  listEl.onclick = (e) => {
    const btn = e.target.closest('[data-delete-date]');
    if (!btn) return;
    deleteArchivedDay(btn.getAttribute('data-delete-date'));
  };
}

function deleteArchivedDay(dateStr) {
  if (!dateStr) return;
  if (!confirm(`Supprimer définitivement la journée du ${dateStr} ?`)) return;

  state.days = state.days.filter((d) => d.date !== dateStr);
  saveState();

  if (currentDayDraft && currentDayDraft.date === dateStr) {
    loadDayIntoForm(dateStr);
  }

  refreshAllViews();
}
window.deleteArchivedDay = deleteArchivedDay;

function editArchivedDay(dateStr) {
  openPage('journee');
  loadDayIntoForm(dateStr);
  setVal('day-conduite-time', minutesToTimeInput(currentDayDraft.conduiteMin));
  setVal('day-travail-time', minutesToTimeInput(currentDayDraft.travailMin));
  setVal('day-mad-time', minutesToTimeInput(currentDayDraft.madMin));
  setVal('day-nuit-time', minutesToTimeInput(currentDayDraft.nuitMin));
}

function renderCalendar() {
  const year = calViewDate.getFullYear();
  const month = calViewDate.getMonth();
  const titleEl = document.getElementById('cal-month-title');
  if (titleEl) {
    titleEl.textContent = calViewDate.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  }

  const grid = document.getElementById('calendar-grid');
  if (!grid) return;

  const firstDay = new Date(year, month, 1);
  const startOffset = (firstDay.getDay() + 6) % 7; // Lundi = 0
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  let html = '';
  for (let i = 0; i < startOffset; i++) {
    html += '<div class="cal-cell empty"></div>';
  }

 for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
  const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
  const found = state.days.find((d) => d.date === iso);
  const isSel = iso === calSelectedDate ? 'selected' : '';
  const mainDot = found ? getTypeColorClass(found.type) : '';
  const blocageVal = found ? (found.blocage || found.blocageType || '') : '';
  const hasBlocage = Boolean(blocageVal && blocageVal !== 'Aucun');

  html += `
    <div class="cal-cell ${isSel}" onclick="selectCalendarDate('${iso}')">
      <strong>${dayNum}</strong>
      <div class="cal-dots">
        ${mainDot ? `<span class="dot ${mainDot}"></span>` : ''}
        ${hasBlocage ? `<span class="dot amber" title="Blocage week-end / férié"></span>` : ''}
      </div>
    </div>
  `;
}
  grid.innerHTML = html;

  setText('cal-selected-date', calSelectedDate);
  const detailsEl = document.getElementById('cal-day-details');
  const dayData = state.days.find((d) => d.date === calSelectedDate);
  if (detailsEl) {
    if (!dayData) {
      detailsEl.innerHTML = 'Aucune journée enregistrée à cette date.';
    } else {
      const m = computeDayMetrics(dayData, state.days);
      detailsEl.innerHTML = `
        <div class="stat-list">
          <div class="stat-row"><span>Statut</span><strong>${esc(dayData.type)}</strong></div>
          <div class="stat-row"><span>Kilomètres</span><strong>${m.km} km</strong></div>
          <div class="stat-row"><span>TDS</span><strong>${formatHM(m.tdsMin)}</strong></div>
          <div class="stat-row"><span>Indemnités / primes</span><strong>${m.indemnitesEur.toFixed(2)} €</strong></div>
        </div>
      `;
    }
  }
}

function selectCalendarDate(iso) {
  calSelectedDate = iso;
  renderCalendar();
}

function renderStatistics() {
  const mInput = document.getElementById('stats-month');
  if (mInput && !mInput.value) mInput.value = getCurrentMonthStr();
  const targetMonth = mInput ? mInput.value : getCurrentMonthStr();

  const days = state.days.filter((d) => !targetMonth || d.date.startsWith(targetMonth));
  let c = 0, tr = 0, mad = 0, tds = 0, nuit = 0, dos = 0, grp = 0, rel = 0;
  let recKm = 0, recAmp = 0, recDos = 0;
  const clientFreq = {};

  days.forEach((d) => {
    const m = computeDayMetrics(d, state.days);
    c += num(d.conduiteMin);
    tr += num(d.travailMin);
    mad += num(d.madMin);
    tds += m.tdsMin;
    nuit += num(d.nuitMin);
    grp += m.validGroupagesCount;
    rel += getDayRelaisCount(d);
    if (m.km > recKm) recKm = m.km;
    if (m.amplitudeMin > recAmp) recAmp = m.amplitudeMin;
    const vraisDossiers = (d.dossiers || []).filter(
  (item) => item && item.type !== 'relais' && item.actionType !== 'relais'
);
  dos += vraisDossiers.length;
    if (vraisDossiers.length > recDos) recDos = vraisDossiers.length;
  });
  setText('st-jours', days.length);
  setText('st-dossiers', dos);
  setText('st-groupages', grp);
  setText('st-relais', rel);
  setText('st-conduite', formatHM(c));
  setText('st-travail', formatHM(tr));
  setText('st-mad', formatHM(mad));
  setText('st-tds', formatHM(tds));
  setText('st-nuit', formatHM(nuit));
  setText('st-rec-km', `${recKm} km`);
  setText('st-rec-amp', formatHM(recAmp));
  setText('st-rec-dos', recDos);

  const topClient = Object.entries(clientFreq).sort((a, b) => b[1] - a[1])[0];
  setText('st-top-client', topClient ? `${topClient[0]} (${topClient[1]})` : '—');
}

/* ==========================================================================
   BLOC 7 : ESTIMATION DE PAIE, NOTES & PARAMÈTRES
   ========================================================================== */
function renderPaie() {
  const b = state.baremes;
  setVal('tarif-pdj', b.pdj);
  setVal('tarif-pdj-etr', b.pdjEtr);
  setVal('tarif-midi-fr', b.midiFr);
  setVal('tarif-midi-etr', b.midiEtr);
  setVal('tarif-soir-fr', b.soirFr);
  setVal('tarif-soir-etr', b.soirEtr);
  setVal('tarif-decouche-fr', b.decoucheFr);
  setVal('tarif-decouche-etr', b.decoucheEtr);
  setVal('tarif-bloc-we-fr', b.blocWeFr);
  setVal('tarif-bloc-we-etr', b.blocWeEtr);
  setVal('tarif-bloc-ferie-fr', b.blocFerieFr);
  setVal('tarif-bloc-ferie-etr', b.blocFerieEtr);
  setVal('tarif-dim-lt3', b.dimLt3);
  setVal('tarif-dim-ge3', b.dimGe3);
  setVal('tarif-groupage', b.groupage);
  setVal('tarif-referent', b.referent);
  setVal('tarif-formation', b.formation);
  setVal('tarif-heure-nuit', b.heureNuit);

  const pInput = document.getElementById('paie-month');
  if (pInput && !pInput.value) pInput.value = getCurrentMonthStr();
  const targetMonth = pInput ? pInput.value : getCurrentMonthStr();
  const days = state.days.filter((d) => !targetMonth || d.date.startsWith(targetMonth));

  let repasEur = 0, decoucheEur = 0, blocageEur = 0, dimEur = 0, grpEur = 0, refEur = 0, nuitEur = 0;
  let nbGrp = 0, nbRef = 0, nuitMinTotal = 0, tdsTotal = 0, condTotal = 0, kmTotal = 0;

  days.forEach((d) => {
    const m = computeDayMetrics(d, state.days);
    const ind = d.indemnites || {};

    if (ind.pdj === 'fr') repasEur += num(b.pdj);
    if (ind.pdj === 'etr') repasEur += num(b.pdjEtr);
    if (ind.midi === 'fr') repasEur += num(b.midiFr);
    if (ind.midi === 'etr') repasEur += num(b.midiEtr);
    if (ind.soir === 'fr') repasEur += num(b.soirFr);
    if (ind.soir === 'etr') repasEur += num(b.soirEtr);

    if (ind.decouche === 'fr') decoucheEur += num(b.decoucheFr);
    if (ind.decouche === 'etr') decoucheEur += num(b.decoucheEtr);

    if (ind.blocage === 'we_fr') blocageEur += num(b.blocWeFr);
    if (ind.blocage === 'we_etr') blocageEur += num(b.blocWeEtr);
    if (ind.blocage === 'ferie_fr') blocageEur += num(b.blocFerieFr);
    if (ind.blocage === 'ferie_etr') blocageEur += num(b.blocFerieEtr);

    if (ind.dimanche === 'lt3') dimEur += num(b.dimLt3);
    if (ind.dimanche === 'ge3') dimEur += num(b.dimGe3);

    nbGrp += m.validGroupagesCount;
    grpEur += m.validGroupagesCount * num(b.groupage);

    if (d.type === 'referent') { nbRef++; refEur += num(b.referent); }
    if (d.type === 'formation') { nbRef++; refEur += num(b.formation); }

    nuitMinTotal += num(d.nuitMin);
    nuitEur += (num(d.nuitMin) / 60) * num(b.heureNuit);

    tdsTotal += m.tdsMin;
    condTotal += num(d.conduiteMin);
    kmTotal += m.km;
  });

  const total = repasEur + decoucheEur + blocageEur + dimEur + grpEur + refEur + nuitEur;

  setText('est-repas', `${repasEur.toFixed(2)} €`);
  setText('est-decouches', `${decoucheEur.toFixed(2)} €`);
  setText('est-blocages', `${blocageEur.toFixed(2)} €`);
  setText('est-dimanche', `${dimEur.toFixed(2)} €`);
  setText('est-nb-grp', nbGrp);
  setText('est-groupages', `${grpEur.toFixed(2)} €`);
  setText('est-nb-ref', nbRef);
  setText('est-referent', `${refEur.toFixed(2)} €`);
  setText('est-nb-nuit', formatHM(nuitMinTotal));
  setText('est-nuit', `${nuitEur.toFixed(2)} €`);
  setText('est-total', `${total.toFixed(2)} €`);
  setText('est-jours', days.length);
  setText('est-tds', formatHM(tdsTotal));
  setText('est-conduite', formatHM(condTotal));
  setText('est-km', `${kmTotal} km`);
}

function initPaieAndNotesAndParams() {
  document.getElementById('btn-save-baremes')?.addEventListener('click', () => {
    state.baremes = {
      pdj: num(getVal('tarif-pdj')),
      pdjEtr: num(getVal('tarif-pdj-etr')),
      midiFr: num(getVal('tarif-midi-fr')),
      midiEtr: num(getVal('tarif-midi-etr')),
      soirFr: num(getVal('tarif-soir-fr')),
      soirEtr: num(getVal('tarif-soir-etr')),
      decoucheFr: num(getVal('tarif-decouche-fr')),
      decoucheEtr: num(getVal('tarif-decouche-etr')),
      blocWeFr: num(getVal('tarif-bloc-we-fr')),
      blocWeEtr: num(getVal('tarif-bloc-we-etr')),
      blocFerieFr: num(getVal('tarif-bloc-ferie-fr')),
      blocFerieEtr: num(getVal('tarif-bloc-ferie-etr')),
      dimLt3: num(getVal('tarif-dim-lt3')),
      dimGe3: num(getVal('tarif-dim-ge3')),
      groupage: num(getVal('tarif-groupage')),
      referent: num(getVal('tarif-referent')),
      formation: num(getVal('tarif-formation')),
      heureNuit: num(getVal('tarif-heure-nuit'))
    };
    saveState();
    refreshAllViews();
    alert('Barèmes enregistrés !');
  });

  document.getElementById('btn-add-note')?.addEventListener('click', () => {
    const title = getVal('note-title').trim();
    const content = getVal('note-content').trim();
    if (!title && !content) return;
    state.notes.unshift({
      id: 'note_' + Date.now(),
      title: title || 'Note rapide',
      content,
      date: getTodayISO()
    });
    setVal('note-title', '');
    setVal('note-content', '');
    saveState();
    renderNotes();
  });

  document.getElementById('btn-save-params')?.addEventListener('click', () => {
    state.params.driverName = getVal('param-driver-name').trim();
    state.params.defaultTracteur = getVal('param-default-tracteur').trim();
    state.params.defaultRemorque = getVal('param-default-remorque').trim();
    saveState();
    alert('Préférences enregistrées !');
  });

  const fileInput = document.getElementById('file-import-input');
  const triggerImport = () => fileInput?.click();

  document.getElementById('btn-import-json')?.addEventListener('click', triggerImport);
  document.getElementById('btn-param-import')?.addEventListener('click', triggerImport);

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        mergeImportedData(parsed, true);
      } catch {
        alert('Fichier JSON invalide.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  document.getElementById('btn-quick-export')?.addEventListener('click', exportJsonBackup);
  document.getElementById('btn-export-json')?.addEventListener('click', exportJsonBackup);
  document.getElementById('btn-param-export')?.addEventListener('click', exportJsonBackup);

  document.getElementById('btn-export-csv')?.addEventListener('click', () => {
    exportCsvMonth(getVal('home-month-filter') || getCurrentMonthStr());
  });
  document.getElementById('stats-export-csv')?.addEventListener('click', () => {
    exportCsvMonth(getVal('stats-month') || getCurrentMonthStr());
  });

  document.getElementById('btn-param-clear')?.addEventListener('click', () => {
    if (confirm('Supprimer définitivement toutes les données locales de ce navigateur ? Pensez à exporter un JSON avant.')) {
      state.days = [];
      state.notes = [];
      saveState();
      loadDayIntoForm(getTodayISO());
      refreshAllViews();
    }
  });

  // Filtres archives / calendrier / stats
  ['arch-search', 'arch-status', 'arch-month'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', renderArchives);
    document.getElementById(id)?.addEventListener('change', renderArchives);
  });
  document.getElementById('home-search-input')?.addEventListener('input', renderAccueil);
  document.getElementById('home-month-filter')?.addEventListener('change', renderAccueil);
  document.getElementById('stats-month')?.addEventListener('change', renderStatistics);
  document.getElementById('paie-month')?.addEventListener('change', renderPaie);

  document.getElementById('cal-prev-month')?.addEventListener('click', () => {
    calViewDate.setMonth(calViewDate.getMonth() - 1);
    renderCalendar();
  });
  document.getElementById('cal-next-month')?.addEventListener('click', () => {
    calViewDate.setMonth(calViewDate.getMonth() + 1);
    renderCalendar();
  });
  document.getElementById('cal-today')?.addEventListener('click', () => {
    calViewDate = new Date();
    calSelectedDate = getTodayISO();
    renderCalendar();
  });
  document.getElementById('cal-open-day')?.addEventListener('click', () => {
    openPage('journee');
    loadDayIntoForm(calSelectedDate);
  });
}

function renderNotes() {
  const listEl = document.getElementById('notes-list');
  if (!listEl) return;
  if (state.notes.length === 0) {
    listEl.innerHTML = '<div class="card empty-box">Aucune note enregistrée pour le moment.</div>';
    return;
  }
  listEl.innerHTML = state.notes.map((n, idx) => `
    <div class="card">
      <div class="card-header">
        <div>
          <h3>${esc(n.title)}</h3>
          <span class="card-sub">${n.date}</span>
        </div>
        <button class="btn btn-red btn-sm" onclick="deleteNote(${idx})">Supprimer</button>
      </div>
      <p>${esc(n.content)}</p>
    </div>
  `).join('');
}

function deleteNote(idx) {
  state.notes.splice(idx, 1);
  saveState();
  renderNotes();
}

function renderParams() {
  setText('param-version', APP_VERSION);
  setText('sidebar-version', `Version ${APP_VERSION}`);
  setVal('param-driver-name', state.params.driverName);
  setVal('param-default-tracteur', state.params.defaultTracteur);
  setVal('param-default-remorque', state.params.defaultRemorque);
}

/* ==========================================================================
   BLOC 8 : UTILITAIRES & DÉMARRAGE
   ========================================================================== */
function num(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
function formatHM(totalMin) {
  const safe = Math.max(0, Math.round(num(totalMin)));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h} h ${String(m).padStart(2, '0')}`;
}
function getTodayISO() { return new Date().toISOString().slice(0, 10); }
function getCurrentMonthStr() { return new Date().toISOString().slice(0, 7); }
function shiftDateISO(dateStr, deltaDays) {
  const dt = new Date(dateStr + 'T12:00:00');
  dt.setDate(dt.getDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}
function getPreviousDayISO(dateStr) { return shiftDateISO(dateStr, -1); }
function getNextDayISO(dateStr) { return shiftDateISO(dateStr, 1); }
function getTypeColorClass(type) {
  const map = {
    travail: 'blue',
    referent: 'purple',
    repos: 'mint',
    conges: 'green', 
    formation: 'indigo',
    ferie: 'cyan' ,
    blocage: 'amber',
    maladie: 'red'
  };
  return map[String(type || '').toLowerCase()] || 'gray';
}
function setText(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }
function getVal(id) { const el = document.getElementById(id); return el ? el.value : ''; }
function setVal(id, v) { const el = document.getElementById(id); if (el) el.value = v ?? ''; }
function isChecked(id) { const el = document.getElementById(id); return Boolean(el && el.checked); }
function setChecked(id, c) { const el = document.getElementById(id); if (el) el.checked = Boolean(c); }
function setHMInputs(prefix, totalMin) {
  const safe = Math.max(0, Math.round(num(totalMin)));
  setVal(`${prefix}-h`, Math.floor(safe / 60));
  setVal(`${prefix}-m`, safe % 60);
}
function readHMInputs(prefix) { return num(getVal(`${prefix}-h`)) * 60 + num(getVal(`${prefix}-m`)); }
function setRadio(name, val) {
  const r = document.querySelector(`input[name="${name}"][value="${val || 'none'}"]`);
  if (r) r.checked = true;
}
function getRadio(name) {
  const r = document.querySelector(`input[name="${name}"]:checked`);
  return r ? r.value : 'none';
}
function esc(str) {
  return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

document.addEventListener('DOMContentLoaded', () => {
  loadState();
  initNavigation();
  initClockAndNetwork();
  initServiceWorkerUpdates();
  initDayEvents();
  initPaieAndNotesAndParams();
  loadDayIntoForm(getTodayISO());
  refreshAllViews();
});