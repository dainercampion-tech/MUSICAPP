/* ==========================================================================
   R2 Sound PWA — Motor de Audio, Estado por Perfil, Caché Offline y Catálogo
   ========================================================================== */

const R2_BUCKET_BASE = 'https://pub-af01a7fd574a4839ac70326651491603.r2.dev';
const STORAGE_KEY = 'r2_sound_pwa_state_v1';
const AUDIO_CACHE_NAME = 'r2-sound-v1.0.0-audio';
const COVER_CACHE_NAME = 'r2-sound-v1.0.0-covers';

const DEFAULT_PROFILE_ID = 'profile-default';

function createDefaultProfile(name = 'Dainer') {
  return {
    id: DEFAULT_PROFILE_ID,
    name,
    likes: [],
    playlists: [
      { id: 'pl-favoritas', name: 'Favoritas del viaje', tracks: [] }
    ],
    recent: [],
    lastTrackId: null,
    lastPosition: 0
  };
}

function createInitialState() {
  return {
    activeProfileId: DEFAULT_PROFILE_ID,
    profiles: [createDefaultProfile('Dainer')],
    // Ediciones de metadatos por id de canción: { [id]: { titulo, artista, album, urlPortada } }
    edits: {},
    // Canciones agregadas manualmente o fusionadas desde JSON externo
    addedTracks: [],
    // IDs de canciones quitadas/ocultadas del catálogo
    hiddenTrackIds: [],
    // Preferencias globales del dispositivo
    offlineMode: false,
    shuffle: false,
    repeatMode: 'off', // 'off' | 'queue' | 'one'
    pinHash: null,
    unlockedInSession: true,
    // Control de cambios pendientes para exportar canciones.json
    hasPendingChanges: false
  };
}

/* ==========================================================================
   Referencias DOM completas y verificadas
   ========================================================================== */
const DOM = {
  ambientBackdrop: document.getElementById('ambientBackdrop'),
  // Navegación y perfiles
  navButtons: Array.from(document.querySelectorAll('.nav-btn')),
  bottomNavButtons: Array.from(document.querySelectorAll('.bottom-nav-btn')),
  viewSections: {
    home: document.getElementById('view-home'),
    search: document.getElementById('view-search'),
    library: document.getElementById('view-library')
  },
  profileSwitchBtn: document.getElementById('profileSwitchBtn'),
  headerProfileAvatar: document.getElementById('headerProfileAvatar'),
  headerProfileName: document.getElementById('headerProfileName'),
  sidebarProfileBtn: document.getElementById('sidebarProfileBtn'),
  sidebarProfileAvatar: document.getElementById('sidebarProfileAvatar'),
  sidebarProfileName: document.getElementById('sidebarProfileName'),
  sidebarProfileMeta: document.getElementById('sidebarProfileMeta'),
  sidebarPlaylists: document.getElementById('sidebarPlaylists'),
  sidebarNewPlaylistBtn: document.getElementById('sidebarNewPlaylistBtn'),

  // Estado y herramientas superiores
  catalogChangesBadge: document.getElementById('catalogChangesBadge'),
  catalogChangesText: document.getElementById('catalogChangesText'),
  offlineModeToggle: document.getElementById('offlineModeToggle'),
  openCatalogToolsBtn: document.getElementById('openCatalogToolsBtn'),
  openSecurityBtn: document.getElementById('openSecurityBtn'),
  statusBanner: document.getElementById('statusBanner'),
  statusBannerText: document.getElementById('statusBannerText'),
  statusBannerAction: document.getElementById('statusBannerAction'),

  // Inicio
  heroGreeting: document.getElementById('heroGreeting'),
  heroTitle: document.getElementById('heroTitle'),
  heroSubtitle: document.getElementById('heroSubtitle'),
  heroPlayAllBtn: document.getElementById('heroPlayAllBtn'),
  heroShuffleBtn: document.getElementById('heroShuffleBtn'),
  statTotalTracks: document.getElementById('statTotalTracks'),
  statCachedTracks: document.getElementById('statCachedTracks'),
  downloadAllBtn: document.getElementById('downloadAllBtn'),
  downloadAllLabel: document.getElementById('downloadAllLabel'),
  clearCacheBtn: document.getElementById('clearCacheBtn'),
  exportJsonQuickBtn: document.getElementById('exportJsonQuickBtn'),
  recentCountLabel: document.getElementById('recentCountLabel'),
  recentTracksList: document.getElementById('recentTracksList'),
  catalogCountLabel: document.getElementById('catalogCountLabel'),
  homeTracksList: document.getElementById('homeTracksList'),

  // Búsqueda
  searchInput: document.getElementById('searchInput'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  searchFilters: Array.from(document.querySelectorAll('.filter-chip')),
  searchResultsTitle: document.getElementById('searchResultsTitle'),
  searchResultsCount: document.getElementById('searchResultsCount'),
  searchTracksList: document.getElementById('searchTracksList'),

  // Biblioteca
  libTabs: Array.from(document.querySelectorAll('.lib-tab')),
  libPanels: {
    playlists: document.getElementById('lib-playlists'),
    likes: document.getElementById('lib-likes'),
    artists: document.getElementById('lib-artists'),
    albums: document.getElementById('lib-albums'),
    catalog: document.getElementById('lib-catalog')
  },
  createPlaylistBtn: document.getElementById('createPlaylistBtn'),
  playlistsGrid: document.getElementById('playlistsGrid'),
  playlistDetailPanel: document.getElementById('playlistDetailPanel'),
  playlistDetailTitle: document.getElementById('playlistDetailTitle'),
  playlistDetailMeta: document.getElementById('playlistDetailMeta'),
  playPlaylistBtn: document.getElementById('playPlaylistBtn'),
  deletePlaylistBtn: document.getElementById('deletePlaylistBtn'),
  closePlaylistDetailBtn: document.getElementById('closePlaylistDetailBtn'),
  playlistTracksList: document.getElementById('playlistTracksList'),

  playLikesBtn: document.getElementById('playLikesBtn'),
  likesTracksList: document.getElementById('likesTracksList'),

  artistsCountLabel: document.getElementById('artistsCountLabel'),
  artistsGrid: document.getElementById('artistsGrid'),
  artistDetailPanel: document.getElementById('artistDetailPanel'),
  artistDetailTitle: document.getElementById('artistDetailTitle'),
  artistDetailMeta: document.getElementById('artistDetailMeta'),
  closeArtistDetailBtn: document.getElementById('closeArtistDetailBtn'),
  artistTracksList: document.getElementById('artistTracksList'),

  albumsCountLabel: document.getElementById('albumsCountLabel'),
  albumsGrid: document.getElementById('albumsGrid'),
  albumDetailPanel: document.getElementById('albumDetailPanel'),
  albumDetailTitle: document.getElementById('albumDetailTitle'),
  albumDetailMeta: document.getElementById('albumDetailMeta'),
  closeAlbumDetailBtn: document.getElementById('closeAlbumDetailBtn'),
  albumTracksList: document.getElementById('albumTracksList'),

  openAddTrackModalBtn: document.getElementById('openAddTrackModalBtn'),
  triggerMergeJsonBtn: document.getElementById('triggerMergeJsonBtn'),
  exportCatalogJsonBtn: document.getElementById('exportCatalogJsonBtn'),
  toggleHiddenTracksBtn: document.getElementById('toggleHiddenTracksBtn'),
  mergeJsonInput: document.getElementById('mergeJsonInput'),
  catalogSummaryBox: document.getElementById('catalogSummaryBox'),
  hiddenTracksSection: document.getElementById('hiddenTracksSection'),
  hiddenTracksList: document.getElementById('hiddenTracksList'),

  // Mini reproductor
  miniPlayer: document.getElementById('miniPlayer'),
  miniPlayerProgressBar: document.getElementById('miniPlayerProgressBar'),
  miniPlayerExpandBtn: document.getElementById('miniPlayerExpandBtn'),
  miniCoverWrap: document.getElementById('miniCoverWrap'),
  miniTitle: document.getElementById('miniTitle'),
  miniArtist: document.getElementById('miniArtist'),
  miniLikeBtn: document.getElementById('miniLikeBtn'),
  miniPlayPauseBtn: document.getElementById('miniPlayPauseBtn'),
  miniPlayIcon: document.getElementById('miniPlayIcon'),
  miniNextBtn: document.getElementById('miniNextBtn'),

  // Full Player
  fullPlayer: document.getElementById('fullPlayer'),
  fullPlayerBackdrop: document.getElementById('fullPlayerBackdrop'),
  fullCollapseBtn: document.getElementById('fullCollapseBtn'),
  fullContextName: document.getElementById('fullContextName'),
  fullTrackActionsBtn: document.getElementById('fullTrackActionsBtn'),
  fullCoverWrap: document.getElementById('fullCoverWrap'),
  fullTitle: document.getElementById('fullTitle'),
  fullArtistAlbum: document.getElementById('fullArtistAlbum'),
  fullOfflineBadge: document.getElementById('fullOfflineBadge'),
  fullLikeBtn: document.getElementById('fullLikeBtn'),
  seekTrack: document.getElementById('seekTrack'),
  seekFill: document.getElementById('seekFill'),
  seekThumb: document.getElementById('seekThumb'),
  currentTimeLabel: document.getElementById('currentTimeLabel'),
  durationTimeLabel: document.getElementById('durationTimeLabel'),
  shuffleBtn: document.getElementById('shuffleBtn'),
  prevBtn: document.getElementById('prevBtn'),
  fullPlayPauseBtn: document.getElementById('fullPlayPauseBtn'),
  fullPlayIcon: document.getElementById('fullPlayIcon'),
  nextBtn: document.getElementById('nextBtn'),
  repeatBtn: document.getElementById('repeatBtn'),
  repeatOneBadge: document.getElementById('repeatOneBadge'),
  queueCountLabel: document.getElementById('queueCountLabel'),
  queueList: document.getElementById('queueList'),

  // Modal
  modalBackdrop: document.getElementById('modalBackdrop'),
  modalTitle: document.getElementById('modalTitle'),
  modalBody: document.getElementById('modalBody'),
  modalFooter: document.getElementById('modalFooter'),
  modalCloseBtn: document.getElementById('modalCloseBtn'),

  // PIN Lock
  pinLockScreen: document.getElementById('pinLockScreen'),
  pinDots: Array.from(document.querySelectorAll('#pinDots span')),
  pinKeypad: document.querySelector('.pin-keypad'),
  pinErrorMsg: document.getElementById('pinErrorMsg'),

  // Toast
  toastContainer: document.getElementById('toastContainer')
};

/* ==========================================================================
   Motor de Audio (una sola instancia de Audio() con preload="none")
   ========================================================================== */
const audioEngine = new Audio();
audioEngine.preload = 'none';
audioEngine.crossOrigin = 'anonymous';

const runtime = {
  baseCatalog: [], // Raw canciones.json sin ocultar ni editar
  state: createInitialState(),
  currentTab: 'home',
  currentLibTab: 'playlists',
  searchFilter: 'all',
  selectedPlaylistId: null,
  selectedArtist: null,
  selectedAlbum: null,
  showHiddenTracks: false,

  // Estado de reproducción en memoria
  queue: [], // Array de track IDs
  shuffleBag: [], // Bolsa sin repetición inmediata hasta completar ciclo
  currentTrackId: null,
  contextLabel: 'Catálogo',
  isPlaying: false,
  isSeeking: false,
  recoveryAttempts: 0,
  cachedAudioUrls: new Set(),
  isDownloadingBatch: false,
  cancelBatchDownload: false,
  pinBuffer: ''
};

/* ==========================================================================
   Utilidades de URL, Normalización y Persistencia
   ========================================================================== */
function normalizeAudioUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const cleanPath = trimmed.replace(/^\/+/, '');
  return `${R2_BUCKET_BASE}/${cleanPath}`;
}

function normalizeCoverUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^(https?:\/\/|data:image\/)/i.test(trimmed)) return trimmed;
  const cleanPath = trimmed.replace(/^\/+/, '');
  return `${R2_BUCKET_BASE}/${cleanPath}`;
}

function slugifyId(text) {
  return String(text || 'track')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function sanitizeRawTrack(raw, index = 0) {
  const urlAudio = normalizeAudioUrl(raw.urlAudio || raw.url || raw.archivo || '');
  const id = raw.id
    ? String(raw.id)
    : `trk-${index + 1}-${slugifyId(raw.titulo || raw.title || urlAudio)}`;

  const extraFields = {};
  const knownKeys = new Set(['id', 'titulo', 'artista', 'album', 'urlAudio', 'urlPortada']);
  for (const [k, v] of Object.entries(raw || {})) {
    if (!knownKeys.has(k)) {
      extraFields[k] = v;
    }
  }

  return {
    ...extraFields,
    id,
    titulo: (raw.titulo || raw.title || 'Sin título').trim(),
    artista: (raw.artista || raw.artist || 'Artista desconocido').trim(),
    album: (raw.album || raw.albumTitle || 'Álbum general').trim(),
    urlAudio,
    urlPortada: normalizeCoverUrl(raw.urlPortada || raw.portada || raw.cover || '')
  };
}

function getEffectiveCatalog() {
  const hiddenSet = new Set(runtime.state.hiddenTrackIds || []);
  const combinedMap = new Map();

  for (const raw of runtime.baseCatalog) {
    const clean = sanitizeRawTrack(raw);
    if (clean.urlAudio) combinedMap.set(clean.id, clean);
  }
  for (const added of runtime.state.addedTracks || []) {
    const clean = sanitizeRawTrack(added);
    if (clean.urlAudio) combinedMap.set(clean.id, clean);
  }

  const result = [];
  for (const [id, baseTrack] of combinedMap.entries()) {
    if (hiddenSet.has(id)) continue;
    const edit = runtime.state.edits[id];
    result.push({
      ...baseTrack,
      titulo: edit && edit.titulo !== undefined ? edit.titulo : baseTrack.titulo,
      artista: edit && edit.artista !== undefined ? edit.artista : baseTrack.artista,
      album: edit && edit.album !== undefined ? edit.album : baseTrack.album,
      urlPortada:
        edit && edit.urlPortada !== undefined
          ? normalizeCoverUrl(edit.urlPortada)
          : baseTrack.urlPortada,
      _isEdited: Boolean(edit),
      _baseTrack: baseTrack
    });
  }
  return result;
}

function getTrackById(trackId) {
  if (!trackId) return null;
  return getEffectiveCatalog().find((t) => t.id === trackId) || null;
}

function getHiddenTracksList() {
  const hiddenSet = new Set(runtime.state.hiddenTrackIds || []);
  const all = [...runtime.baseCatalog, ...(runtime.state.addedTracks || [])].map((t) =>
    sanitizeRawTrack(t)
  );
  return all.filter((t) => hiddenSet.has(t.id));
}

function getActiveProfile() {
  const profiles = runtime.state.profiles || [];
  let active = profiles.find((p) => p.id === runtime.state.activeProfileId);
  if (!active && profiles.length > 0) {
    active = profiles[0];
    runtime.state.activeProfileId = active.id;
  }
  if (!active) {
    active = createDefaultProfile('Dainer');
    runtime.state.profiles = [active];
    runtime.state.activeProfileId = active.id;
  }
  return active;
}

function saveState() {
  try {
    const toPersist = {
      ...runtime.state,
      // No persistir unlockedInSession en disco si hay PIN
      unlockedInSession: runtime.state.unlockedInSession
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toPersist));
  } catch (err) {
    console.warn('No se pudo guardar estado en localStorage:', err);
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    runtime.state = {
      ...createInitialState(),
      ...parsed
    };
    if (!Array.isArray(runtime.state.profiles) || runtime.state.profiles.length === 0) {
      const def = createDefaultProfile('Dainer');
      runtime.state.profiles = [def];
      runtime.state.activeProfileId = def.id;
    }
    if (runtime.state.pinHash) {
      runtime.state.unlockedInSession = false;
    }
  } catch (err) {
    console.warn('Error leyendo localStorage, usando estado limpio:', err);
    runtime.state = createInitialState();
  }
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

function showToast(message, duration = 2600) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  DOM.toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.22s ease';
    setTimeout(() => el.remove(), 240);
  }, duration);
}

function setStatusBanner(message, actionLabel = null, onAction = null) {
  if (!message) {
    DOM.statusBanner.classList.add('hidden');
    return;
  }
  DOM.statusBannerText.textContent = message;
  DOM.statusBanner.classList.remove('hidden');

  if (actionLabel && typeof onAction === 'function') {
    DOM.statusBannerAction.textContent = actionLabel;
    DOM.statusBannerAction.classList.remove('hidden');
    DOM.statusBannerAction.onclick = onAction;
  } else {
    DOM.statusBannerAction.classList.add('hidden');
    DOM.statusBannerAction.onclick = null;
  }
}

/* ==========================================================================
   Portadas con caché local y fallback estético en azul pastel
   ========================================================================== */
function getInitials(text) {
  const clean = String(text || 'MP').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function renderCoverBox(container, urlPortada, fallbackLabel, extraClass = '') {
  container.className = `cover-box ${extraClass}`.trim();
  container.innerHTML = '';

  const fallbackEl = document.createElement('div');
  fallbackEl.className = 'cover-fallback';
  fallbackEl.innerHTML = `<span class="fallback-initials">${escapeHtml(getInitials(fallbackLabel))}</span>`;

  const normalized = normalizeCoverUrl(urlPortada);
  if (!normalized) {
    container.appendChild(fallbackEl);
    return;
  }

  const img = document.createElement('img');
  img.loading = 'lazy';
  img.decoding = 'async';
  img.alt = fallbackLabel || 'Portada';
  img.src = normalized;

  img.addEventListener('error', () => {
    if (img.parentNode === container) {
      container.replaceChild(fallbackEl, img);
    }
  });

  container.appendChild(img);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ==========================================================================
   Caché Offline (Cache API + Service Worker)
   ========================================================================== */
async function refreshCachedAudioSet() {
  runtime.cachedAudioUrls.clear();
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const requests = await cache.keys();
    for (const req of requests) {
      runtime.cachedAudioUrls.add(req.url);
    }
  } catch (_) {
    // Ignorar en entornos restringidos
  }
}

function isTrackCached(track) {
  if (!track || !track.urlAudio) return false;
  return runtime.cachedAudioUrls.has(normalizeAudioUrl(track.urlAudio));
}

async function downloadTrackOffline(track, silent = false) {
  if (!track || !track.urlAudio) return false;
  const url = normalizeAudioUrl(track.urlAudio);
  if (!('caches' in window)) {
    if (!silent) showToast('Cache API no disponible en este navegador.');
    return false;
  }

  try {
    const response = await fetch(url, { mode: 'cors' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const cache = await caches.open(AUDIO_CACHE_NAME);
    await cache.put(new Request(url, { method: 'GET' }), response);
    runtime.cachedAudioUrls.add(url);

    // Cachear portada si existe
    if (track.urlPortada) {
      const coverUrl = normalizeCoverUrl(track.urlPortada);
      fetch(coverUrl, { mode: 'cors' })
        .then((r) => {
          if (r.ok) {
            caches.open(COVER_CACHE_NAME).then((c) => c.put(coverUrl, r)).catch(() => null);
          }
        })
        .catch(() => null);
    }

    if (!silent) {
      showToast(`Guardada offline: ${track.titulo}`);
      updateStatsAndLabels();
      renderAllViews();
    }
    return true;
  } catch (err) {
    if (!silent) {
      showToast(`No se pudo descargar "${track.titulo}" (${err.message || 'red'})`);
    }
    return false;
  }
}

async function downloadAllTracks() {
  const catalog = getEffectiveCatalog();
  if (!catalog.length) {
    showToast('No hay canciones en el catálogo.');
    return;
  }
  if (runtime.isDownloadingBatch) {
    runtime.cancelBatchDownload = true;
    showToast('Deteniendo descarga por lotes...');
    return;
  }

  runtime.isDownloadingBatch = true;
  runtime.cancelBatchDownload = false;

  const pending = catalog.filter((t) => !isTrackCached(t));
  const total = catalog.length;
  let done = total - pending.length;

  DOM.downloadAllLabel.textContent = 'Cancelar descarga';
  setStatusBanner(`Descargadas ${done} de ${total}...`);

  // Concurrencia controlada (3 a la vez) para no congelar la UI ni saturar la red
  const concurrency = 3;
  let idx = 0;

  async function worker() {
    while (idx < pending.length && !runtime.cancelBatchDownload) {
      const current = pending[idx++];
      await downloadTrackOffline(current, true);
      done++;
      setStatusBanner(`Descargadas ${done} de ${total}...`);
      updateStatsAndLabels();
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, pending.length) }, worker);
  await Promise.all(workers);

  const cancelled = runtime.cancelBatchDownload;
  runtime.isDownloadingBatch = false;
  runtime.cancelBatchDownload = false;
  DOM.downloadAllLabel.textContent = 'Descargar todo';

  await refreshCachedAudioSet();
  updateStatsAndLabels();
  renderAllViews();

  if (cancelled) {
    setStatusBanner(`Descarga pausada: ${runtime.cachedAudioUrls.size} de ${total} guardadas.`, 'Cerrar', () =>
      setStatusBanner(null)
    );
  } else {
    setStatusBanner(`Caché offline lista: ${runtime.cachedAudioUrls.size} de ${total} canciones.`, 'Ocultar', () =>
      setStatusBanner(null)
    );
    showToast('Descarga completa para uso offline.');
  }
}

async function clearAllOfflineCache() {
  openConfirmModal({
    title: 'Borrar caché offline',
    message: 'Se eliminarán las canciones y portadas guardadas en el dispositivo para liberar espacio. Tus listas, perfiles y ediciones se conservarán.',
    confirmText: 'Borrar caché',
    onConfirm: async () => {
      try {
        if ('caches' in window) {
          await caches.delete(AUDIO_CACHE_NAME);
          await caches.delete(COVER_CACHE_NAME);
        }
        runtime.cachedAudioUrls.clear();
        updateStatsAndLabels();
        renderAllViews();
        setStatusBanner(null);
        showToast('Caché offline borrada.');
      } catch (_) {
        showToast('No se pudo limpiar la caché.');
      }
    }
  });
}

/* ==========================================================================
   Motor de Reproducción y Media Session API
   ========================================================================== */
function buildShuffleBag(queueIds, excludeId = null) {
  const pool = queueIds.filter((id) => id !== excludeId);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

function startQueue(trackIds, startIndex = 0, context = 'Catálogo', shouldPlay = true) {
  const validIds = trackIds.filter((id) => Boolean(getTrackById(id)));
  if (!validIds.length) {
    showToast('No hay canciones disponibles en esta lista.');
    return;
  }

  runtime.queue = validIds;
  runtime.contextLabel = context;

  const safeIdx = Math.max(0, Math.min(startIndex, validIds.length - 1));
  const chosenId = validIds[safeIdx];

  if (runtime.state.shuffle) {
    runtime.shuffleBag = buildShuffleBag(validIds, chosenId);
  }

  loadAndPlayTrack(chosenId, { autoplay: shouldPlay, startTime: 0 });
}

function loadAndPlayTrack(trackId, { autoplay = true, startTime = 0 } = {}) {
  const track = getTrackById(trackId);
  if (!track) return;

  const cached = isTrackCached(track);
  if (runtime.state.offlineMode && !cached) {
    showToast(`"${track.titulo}" no está descargada. Activa conexión o desactiva Solo offline.`);
    return;
  }

  runtime.currentTrackId = track.id;
  runtime.recoveryAttempts = 0;

  const profile = getActiveProfile();
  profile.lastTrackId = track.id;
  profile.lastPosition = startTime || 0;
  pushRecentTrack(track.id);
  saveState();

  const srcUrl = normalizeAudioUrl(track.urlAudio);
  audioEngine.pause();
  audioEngine.src = srcUrl;
  // Streaming bajo demanda sin precargar varias pistas por adelantado
  audioEngine.preload = 'none';

  if (startTime > 0) {
    const applyStartTime = () => {
      if (Number.isFinite(audioEngine.duration) && startTime < audioEngine.duration) {
        audioEngine.currentTime = startTime;
      } else if (startTime > 0) {
        try { audioEngine.currentTime = startTime; } catch (_) {}
      }
      audioEngine.removeEventListener('loadedmetadata', applyStartTime);
    };
    audioEngine.addEventListener('loadedmetadata', applyStartTime);
  }

  updatePlayerUI();
  updateMediaSessionMetadata(track);
  renderTrackHighlight();

  if (autoplay) {
    audioEngine.play().catch((err) => {
      console.warn('Error al iniciar reproducción:', err);
    });
  }
}

function togglePlayPause() {
  if (!runtime.currentTrackId) {
    const catalog = getEffectiveCatalog();
    if (catalog.length) {
      startQueue(catalog.map((t) => t.id), 0, 'Catálogo', true);
    }
    return;
  }

  if (audioEngine.paused) {
    const track = getTrackById(runtime.currentTrackId);
    if (runtime.state.offlineMode && track && !isTrackCached(track)) {
      showToast('Esta pista no está descargada para modo offline.');
      return;
    }
    if (!audioEngine.src && track) {
      audioEngine.src = normalizeAudioUrl(track.urlAudio);
    }
    audioEngine.play().catch(() => {});
  } else {
    audioEngine.pause();
  }
}

function getNextTrackId(manual = false) {
  if (!runtime.queue.length) return null;

  if (!manual && runtime.state.repeatMode === 'one' && runtime.currentTrackId) {
    return runtime.currentTrackId;
  }

  if (runtime.state.shuffle) {
    if (!runtime.shuffleBag.length) {
      runtime.shuffleBag = buildShuffleBag(runtime.queue, runtime.currentTrackId);
    }
    return runtime.shuffleBag.shift() || runtime.queue[0];
  }

  const idx = runtime.queue.indexOf(runtime.currentTrackId);
  if (idx === -1) return runtime.queue[0];

  if (idx + 1 < runtime.queue.length) {
    return runtime.queue[idx + 1];
  }

  if (runtime.state.repeatMode === 'queue' || manual) {
    return runtime.queue[0];
  }
  return null;
}

function getPrevTrackId() {
  if (!runtime.queue.length) return null;
  if (audioEngine.currentTime > 3) {
    return runtime.currentTrackId;
  }
  const idx = runtime.queue.indexOf(runtime.currentTrackId);
  if (idx <= 0) {
    return runtime.queue[runtime.queue.length - 1];
  }
  return runtime.queue[idx - 1];
}

function playNext(manual = false) {
  const nextId = getNextTrackId(manual);
  if (!nextId) {
    runtime.isPlaying = false;
    updatePlayerUI();
    updateMediaSessionPlaybackState();
    return;
  }
  if (nextId === runtime.currentTrackId && !manual && runtime.state.repeatMode === 'one') {
    audioEngine.currentTime = 0;
    audioEngine.play().catch(() => {});
    return;
  }
  loadAndPlayTrack(nextId, { autoplay: true, startTime: 0 });
}

function playPrev() {
  if (audioEngine.currentTime > 3) {
    audioEngine.currentTime = 0;
    updateSeekUI(0, audioEngine.duration || 0);
    return;
  }
  const prevId = getPrevTrackId();
  if (prevId) {
    loadAndPlayTrack(prevId, { autoplay: true, startTime: 0 });
  }
}

/* Eventos del elemento <audio> */
audioEngine.addEventListener('play', () => {
  runtime.isPlaying = true;
  updatePlayerUI();
  updateMediaSessionPlaybackState();
});

audioEngine.addEventListener('pause', () => {
  runtime.isPlaying = false;
  persistCurrentPosition();
  updatePlayerUI();
  updateMediaSessionPlaybackState();
});

audioEngine.addEventListener('loadedmetadata', () => {
  updateSeekUI(audioEngine.currentTime, audioEngine.duration);
  updateMediaSessionPositionState();
});

audioEngine.addEventListener('timeupdate', () => {
  if (!runtime.isSeeking) {
    updateSeekUI(audioEngine.currentTime, audioEngine.duration);
  }
  // Guardar posición periódicamente cada ~5s
  const sec = Math.floor(audioEngine.currentTime);
  if (sec > 0 && sec % 5 === 0) {
    const profile = getActiveProfile();
    profile.lastPosition = audioEngine.currentTime;
    saveState();
  }
});

audioEngine.addEventListener('waiting', () => {
  setStatusBanner('Cargando audio / señal variable...');
});

audioEngine.addEventListener('playing', () => {
  runtime.recoveryAttempts = 0;
  setStatusBanner(null);
  updateMediaSessionPositionState();
});

audioEngine.addEventListener('stalled', () => {
  setStatusBanner('Microcorte de red detectado, manteniendo búfer...');
});

audioEngine.addEventListener('ended', () => {
  const profile = getActiveProfile();
  profile.lastPosition = 0;
  saveState();
  playNext(false);
});

audioEngine.addEventListener('error', () => {
  const track = getTrackById(runtime.currentTrackId);
  if (!track) return;

  const cached = isTrackCached(track);
  if (runtime.state.offlineMode && !cached) {
    setStatusBanner('Canción no descargada en Modo Offline.', 'Desactivar', () => {
      runtime.state.offlineMode = false;
      DOM.offlineModeToggle.checked = false;
      saveState();
      setStatusBanner(null);
    });
    return;
  }

  // Reintento limpio ante microcortes de señal (Wi-Fi <-> datos móviles)
  if (!cached && runtime.recoveryAttempts < 2 && navigator.onLine) {
    runtime.recoveryAttempts++;
    const savedPos = audioEngine.currentTime || 0;
    setStatusBanner(`Reintentando conexión (${runtime.recoveryAttempts}/2)...`);
    setTimeout(() => {
      if (runtime.currentTrackId === track.id) {
        audioEngine.src = normalizeAudioUrl(track.urlAudio);
        if (savedPos > 0) {
          try { audioEngine.currentTime = savedPos; } catch (_) {}
        }
        audioEngine.play().catch(() => null);
      }
    }, 900);
    return;
  }

  setStatusBanner(
    `No se pudo reproducir "${track.titulo}" (posible error de red o archivo no disponible).`,
    'Opciones',
    () => openTrackActionsModal(track.id)
  );
});

function persistCurrentPosition() {
  if (!runtime.currentTrackId) return;
  const profile = getActiveProfile();
  profile.lastTrackId = runtime.currentTrackId;
  profile.lastPosition = audioEngine.currentTime || 0;
  saveState();
}

/* Media Session API para pantalla bloqueada, Bluetooth y controles del carro */
function updateMediaSessionMetadata(track) {
  if (!('mediaSession' in navigator) || !track) return;
  const artwork = [];
  const coverUrl = normalizeCoverUrl(track.urlPortada);
  if (coverUrl) {
    artwork.push({ src: coverUrl, sizes: '512x512', type: 'image/jpeg' });
  }
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.titulo,
      artist: track.artista,
      album: track.album,
      artwork
    });
  } catch (_) {}
}

function updateMediaSessionPlaybackState() {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = runtime.isPlaying ? 'playing' : 'paused';
  } catch (_) {}
}

function updateMediaSessionPositionState() {
  if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') {
    return;
  }
  const duration = audioEngine.duration;
  if (Number.isFinite(duration) && duration > 0) {
    try {
      navigator.mediaSession.setPositionState({
        duration,
        position: Math.min(audioEngine.currentTime || 0, duration),
        playbackRate: audioEngine.playbackRate || 1
      });
    } catch (_) {}
  }
}

function setupMediaSessionHandlers() {
  if (!('mediaSession' in navigator)) return;
  const handlers = {
    play: () => togglePlayPause(),
    pause: () => togglePlayPause(),
    previoustrack: () => playPrev(),
    nexttrack: () => playNext(true),
    seekto: (details) => {
      if (details && typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        audioEngine.currentTime = Math.max(0, Math.min(details.seekTime, audioEngine.duration || details.seekTime));
        updateSeekUI(audioEngine.currentTime, audioEngine.duration);
        updateMediaSessionPositionState();
      }
    }
  };

  for (const [action, fn] of Object.entries(handlers)) {
    try {
      navigator.mediaSession.setActionHandler(action, fn);
    } catch (_) {}
  }
}

/* ==========================================================================
   Interfaz de Reproductor (Mini Player + Full Player + Barra táctil)
   ========================================================================== */
function updateSeekUI(current, duration) {
  const safeDur = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const safeCur = Number.isFinite(current) && current >= 0 ? current : 0;
  const pct = safeDur > 0 ? Math.min(100, Math.max(0, (safeCur / safeDur) * 100)) : 0;

  DOM.miniPlayerProgressBar.style.width = `${pct}%`;
  DOM.seekFill.style.width = `${pct}%`;
  DOM.seekThumb.style.left = `${pct}%`;
  DOM.seekTrack.setAttribute('aria-valuenow', String(Math.round(pct)));

  DOM.currentTimeLabel.textContent = formatTime(safeCur);
  DOM.durationTimeLabel.textContent = formatTime(safeDur);
}

function setupSeekSlider() {
  const seekFromClientX = (clientX) => {
    const rect = DOM.seekTrack.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const dur = audioEngine.duration || 0;
    const targetTime = ratio * dur;
    updateSeekUI(targetTime, dur);
    if (runtime.isSeeking === false && dur > 0) {
      audioEngine.currentTime = targetTime;
      updateMediaSessionPositionState();
    }
    return targetTime;
  };

  DOM.seekTrack.addEventListener('pointerdown', (e) => {
    if (!audioEngine.duration || !Number.isFinite(audioEngine.duration)) return;
    runtime.isSeeking = true;
    DOM.seekTrack.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
  });

  DOM.seekTrack.addEventListener('pointermove', (e) => {
    if (!runtime.isSeeking) return;
    seekFromClientX(e.clientX);
  });

  const finishSeek = (e) => {
    if (!runtime.isSeeking) return;
    runtime.isSeeking = false;
    const targetTime = seekFromClientX(e.clientX);
    if (typeof targetTime === 'number' && Number.isFinite(targetTime)) {
      audioEngine.currentTime = targetTime;
      updateMediaSessionPositionState();
    }
  };

  DOM.seekTrack.addEventListener('pointerup', finishSeek);
  DOM.seekTrack.addEventListener('pointercancel', finishSeek);
}

const PLAY_PATH = 'M8 5v14l11-7z';
const PAUSE_PATH = 'M6 5h4v14H6zm8 0h4v14h-4z';

function updatePlayerUI() {
  const track = getTrackById(runtime.currentTrackId);
  const hasTrack = Boolean(track);

  DOM.miniPlayer.classList.toggle('is-hidden', !hasTrack);
  document.body.classList.toggle('no-mini-player', !hasTrack);

  // Actualizar botones shuffle y repeat
  DOM.shuffleBtn.classList.toggle('is-active', Boolean(runtime.state.shuffle));
  DOM.repeatBtn.classList.toggle('is-active', runtime.state.repeatMode !== 'off');
  DOM.repeatOneBadge.classList.toggle('hidden', runtime.state.repeatMode !== 'one');

  // Iconos play/pause
  const iconD = runtime.isPlaying ? PAUSE_PATH : PLAY_PATH;
  DOM.miniPlayIcon.innerHTML = `<path d="${iconD}"/>`;
  DOM.fullPlayIcon.innerHTML = `<path d="${iconD}"/>`;

  if (!hasTrack) return;

  const liked = isTrackLiked(track.id);
  const cached = isTrackCached(track);

  DOM.miniTitle.textContent = track.titulo;
  DOM.miniArtist.textContent = track.artista;
  renderCoverBox(DOM.miniCoverWrap, track.urlPortada, track.titulo, 'mini-cover');
  DOM.miniLikeBtn.classList.toggle('is-liked', liked);

  DOM.fullContextName.textContent = runtime.contextLabel || 'Catálogo';
  DOM.fullTitle.textContent = track.titulo;
  DOM.fullArtistAlbum.textContent = `${track.artista} • ${track.album}`;
  renderCoverBox(DOM.fullCoverWrap, track.urlPortada, track.titulo, 'full-cover');
  DOM.fullLikeBtn.classList.toggle('is-liked', liked);
  DOM.fullOfflineBadge.classList.toggle('hidden', !cached);

  // Fondo ambiental suave derivado de la carátula activa
  const coverUrl = normalizeCoverUrl(track.urlPortada);
  if (coverUrl) {
    DOM.ambientBackdrop.style.backgroundImage = `url("${coverUrl}")`;
    DOM.fullPlayerBackdrop.style.backgroundImage = `url("${coverUrl}")`;
  } else {
    DOM.ambientBackdrop.style.backgroundImage = '';
    DOM.fullPlayerBackdrop.style.backgroundImage = '';
  }

  renderQueueList();
}

function renderQueueList() {
  const queueIds = runtime.queue || [];
  DOM.queueCountLabel.textContent = `${queueIds.length} ${queueIds.length === 1 ? 'pista' : 'pistas'}`;
  DOM.queueList.innerHTML = '';

  if (!queueIds.length) {
    DOM.queueList.innerHTML = `<p class="muted-text">La cola está vacía.</p>`;
    return;
  }

  queueIds.forEach((id, idx) => {
    const t = getTrackById(id);
    if (!t) return;
    const isCurrent = id === runtime.currentTrackId;

    const item = document.createElement('div');
    item.className = `queue-item ${isCurrent ? 'is-current' : ''}`;
    item.innerHTML = `
      <div class="queue-item-main">
        <div class="queue-item-title">${escapeHtml(t.titulo)}</div>
        <div class="queue-item-sub">${escapeHtml(t.artista)}</div>
      </div>
      <button type="button" class="track-action-btn" title="Quitar de la cola" aria-label="Quitar de la cola">×</button>
    `;

    item.querySelector('.queue-item-main').addEventListener('click', () => {
      loadAndPlayTrack(t.id, { autoplay: true, startTime: 0 });
    });

    item.querySelector('.track-action-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      removeFromQueue(idx);
    });

    DOM.queueList.appendChild(item);
  });
}

function removeFromQueue(index) {
  if (index < 0 || index >= runtime.queue.length) return;
  const removedId = runtime.queue[index];
  runtime.queue.splice(index, 1);

  if (removedId === runtime.currentTrackId) {
    if (runtime.queue.length > 0) {
      const nextTrack = getTrackById(runtime.queue[Math.min(index, runtime.queue.length - 1)]);
      if (nextTrack) loadAndPlayTrack(nextTrack.id, { autoplay: runtime.isPlaying, startTime: 0 });
    } else {
      audioEngine.pause();
      audioEngine.src = '';
      runtime.currentTrackId = null;
      runtime.isPlaying = false;
      updatePlayerUI();
    }
  } else {
    renderQueueList();
  }
}

/* ==========================================================================
   Perfiles, Favoritos, Historial y Playlists por Perfil
   ========================================================================== */
function isTrackLiked(trackId) {
  const profile = getActiveProfile();
  return Array.isArray(profile.likes) && profile.likes.includes(trackId);
}

function toggleLikeTrack(trackId) {
  const profile = getActiveProfile();
  if (!Array.isArray(profile.likes)) profile.likes = [];
  const idx = profile.likes.indexOf(trackId);
  if (idx >= 0) {
    profile.likes.splice(idx, 1);
    showToast('Quitada de "Me gusta"');
  } else {
    profile.likes.unshift(trackId);
    showToast('Añadida a "Me gusta"');
  }
  saveState();
  updatePlayerUI();
  renderAllViews();
}

function pushRecentTrack(trackId) {
  const profile = getActiveProfile();
  if (!Array.isArray(profile.recent)) profile.recent = [];
  profile.recent = [trackId, ...profile.recent.filter((id) => id !== trackId)].slice(0, 25);
}

function openProfilesModal() {
  const profiles = runtime.state.profiles;
  const active = getActiveProfile();

  const listHtml = profiles
    .map((p) => {
      const isCurrent = p.id === active.id;
      return `
        <div class="action-sheet-btn" style="gap:10px;">
          <div style="flex:1; min-width:0;" data-select-profile="${p.id}">
            <strong>${escapeHtml(p.name)}</strong> ${isCurrent ? '<span class="offline-dot-badge">Activo</span>' : ''}
            <div class="muted-text" style="font-size:0.76rem;">
              ${(p.likes || []).length} me gusta • ${(p.playlists || []).length} playlists
            </div>
          </div>
          <button type="button" class="ghost-btn compact-btn" data-rename-profile="${p.id}">Renombrar</button>
          <button type="button" class="danger-btn compact-btn" data-delete-profile="${p.id}">Eliminar</button>
        </div>
      `;
    })
    .join('');

  openModal({
    title: 'Perfiles de usuario',
    bodyHtml: `
      <div class="action-sheet-list">${listHtml}</div>
      <div class="field-group" style="margin-top:8px;">
        <label for="newProfileNameInput">Crear nuevo perfil</label>
        <div style="display:flex; gap:8px;">
          <input type="text" id="newProfileNameInput" class="field-input" placeholder="Nombre del perfil..." maxlength="32" />
          <button type="button" id="confirmCreateProfileBtn" class="primary-btn compact-btn">Crear</button>
        </div>
      </div>
    `,
    footerHtml: `<button type="button" class="ghost-btn" data-close-modal="true">Cerrar</button>`,
    onMount: (backdrop) => {
      backdrop.querySelectorAll('[data-select-profile]').forEach((el) => {
        el.addEventListener('click', () => {
          const pid = el.getAttribute('data-select-profile');
          runtime.state.activeProfileId = pid;
          saveState();
          closeModal();
          onProfileChanged();
        });
      });

      backdrop.querySelectorAll('[data-rename-profile]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const pid = btn.getAttribute('data-rename-profile');
          const target = runtime.state.profiles.find((x) => x.id === pid);
          if (!target) return;
          const nextName = prompt('Nuevo nombre del perfil:', target.name);
          if (nextName && nextName.trim()) {
            target.name = nextName.trim().slice(0, 32);
            saveState();
            renderProfileHeader();
            openProfilesModal();
            showToast('Nombre de perfil actualizado.');
          }
        });
      });

      backdrop.querySelectorAll('[data-delete-profile]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const pid = btn.getAttribute('data-delete-profile');
          deleteProfile(pid);
          openProfilesModal();
        });
      });

      const createBtn = backdrop.querySelector('#confirmCreateProfileBtn');
      const nameInput = backdrop.querySelector('#newProfileNameInput');
      createBtn.addEventListener('click', () => {
        const val = (nameInput.value || '').trim();
        if (!val) {
          showToast('Escribe un nombre para el perfil.');
          return;
        }
        const newProf = {
          id: `prof-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: val.slice(0, 32),
          likes: [],
          playlists: [],
          recent: [],
          lastTrackId: null,
          lastPosition: 0
        };
        runtime.state.profiles.push(newProf);
        runtime.state.activeProfileId = newProf.id;
        saveState();
        closeModal();
        onProfileChanged();
        showToast(`Perfil "${newProf.name}" creado.`);
      });
    }
  });
}

function deleteProfile(profileId) {
  const profiles = runtime.state.profiles;
  const idx = profiles.findIndex((p) => p.id === profileId);
  if (idx === -1) return;

  const wasActive = runtime.state.activeProfileId === profileId;
  profiles.splice(idx, 1);

  if (profiles.length === 0) {
    // Nunca dejar la app sin perfil: recrear perfil base por defecto
    const fallback = createDefaultProfile('Dainer');
    profiles.push(fallback);
    runtime.state.activeProfileId = fallback.id;
    showToast('Se mantuvo el perfil base por defecto.');
  } else if (wasActive) {
    runtime.state.activeProfileId = profiles[0].id;
    showToast(`Cambiado a "${profiles[0].name}".`);
  } else {
    showToast('Perfil eliminado.');
  }

  saveState();
  onProfileChanged();
}

function onProfileChanged() {
  runtime.selectedPlaylistId = null;
  DOM.playlistDetailPanel.classList.add('hidden');
  renderProfileHeader();
  renderAllViews();
  updatePlayerUI();
}

function renderProfileHeader() {
  const profile = getActiveProfile();
  const initial = getInitials(profile.name)[0] || 'U';
  DOM.headerProfileAvatar.textContent = initial;
  DOM.headerProfileName.textContent = profile.name;
  DOM.sidebarProfileAvatar.textContent = initial;
  DOM.sidebarProfileName.textContent = profile.name;
  DOM.sidebarProfileMeta.textContent = `${(profile.playlists || []).length} playlists`;
  DOM.heroGreeting.textContent = `Hola, ${profile.name}`;
}

/* Playlists */
function createPlaylist(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const profile = getActiveProfile();
  if (!Array.isArray(profile.playlists)) profile.playlists = [];
  const pl = {
    id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    name: clean.slice(0, 50),
    tracks: []
  };
  profile.playlists.push(pl);
  saveState();
  renderLibraryPlaylists();
  renderSidebarPlaylists();
  renderProfileHeader();
  showToast(`Playlist "${pl.name}" creada.`);
  return pl;
}

function openCreatePlaylistModal() {
  openModal({
    title: 'Nueva playlist',
    bodyHtml: `
      <div class="field-group">
        <label for="plNameField">Nombre de la playlist</label>
        <input type="text" id="plNameField" class="field-input" placeholder="Ej. Carretera Campeche, Metal..." maxlength="50" />
      </div>
    `,
    footerHtml: `
      <button type="button" class="ghost-btn" data-close-modal="true">Cancelar</button>
      <button type="button" id="savePlBtn" class="primary-btn compact-btn">Crear</button>
    `,
    onMount: (backdrop) => {
      const input = backdrop.querySelector('#plNameField');
      input.focus();
      backdrop.querySelector('#savePlBtn').addEventListener('click', () => {
        if (!input.value.trim()) {
          showToast('Ingresa un nombre.');
          return;
        }
        createPlaylist(input.value);
        closeModal();
      });
    }
  });
}

function openAddToPlaylistModal(trackId) {
  const track = getTrackById(trackId);
  if (!track) return;
  const profile = getActiveProfile();
  const playlists = profile.playlists || [];

  const optionsHtml = playlists
    .map((pl) => {
      const already = (pl.tracks || []).includes(trackId);
      return `<button type="button" class="action-sheet-btn" data-pl-id="${pl.id}">
        <span>${escapeHtml(pl.name)}</span>
        <span class="muted-text">${already ? 'Ya incluida' : '+ Añadir'}</span>
      </button>`;
    })
    .join('');

  openModal({
    title: `Añadir "${track.titulo}" a playlist`,
    bodyHtml: `
      <div class="action-sheet-list">${optionsHtml || '<p class="muted-text">Aún no tienes playlists.</p>'}</div>
      <div class="field-group" style="margin-top:10px;">
        <label for="quickNewPlInput">O crear una nueva en el momento</label>
        <div style="display:flex; gap:8px;">
          <input type="text" id="quickNewPlInput" class="field-input" placeholder="Nombre de nueva playlist..." maxlength="50" />
          <button type="button" id="quickCreateAndAddBtn" class="primary-btn compact-btn">Crear y añadir</button>
        </div>
      </div>
    `,
    footerHtml: `<button type="button" class="ghost-btn" data-close-modal="true">Cerrar</button>`,
    onMount: (backdrop) => {
      backdrop.querySelectorAll('[data-pl-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const plId = btn.getAttribute('data-pl-id');
          const pl = playlists.find((x) => x.id === plId);
          if (!pl) return;
          if (!pl.tracks.includes(trackId)) {
            pl.tracks.push(trackId);
            saveState();
            renderLibraryPlaylists();
            renderSidebarPlaylists();
            showToast(`Añadida a "${pl.name}".`);
          } else {
            showToast(`Ya está en "${pl.name}".`);
          }
          closeModal();
        });
      });

      backdrop.querySelector('#quickCreateAndAddBtn').addEventListener('click', () => {
        const input = backdrop.querySelector('#quickNewPlInput');
        const created = createPlaylist(input.value);
        if (!created) {
          showToast('Escribe un nombre para la playlist.');
          return;
        }
        created.tracks.push(trackId);
        saveState();
        renderLibraryPlaylists();
        renderSidebarPlaylists();
        showToast(`Creada "${created.name}" y canción añadida.`);
        closeModal();
      });
    }
  });
}

/* ==========================================================================
   Edición de Metadatos, Agregar Canción, Ocultar, Fusionar y Exportar JSON
   ========================================================================== */
function openEditTrackModal(trackId) {
  const track = getTrackById(trackId);
  if (!track) return;
  const base = track._baseTrack || track;

  openModal({
    title: 'Editar / Renombrar canción',
    bodyHtml: `
      <div class="field-group">
        <label for="editTitulo">Título</label>
        <input type="text" id="editTitulo" class="field-input" value="${escapeHtml(track.titulo)}" />
      </div>
      <div class="field-group">
        <label for="editArtista">Artista</label>
        <input type="text" id="editArtista" class="field-input" value="${escapeHtml(track.artista)}" />
      </div>
      <div class="field-group">
        <label for="editAlbum">Álbum</label>
        <input type="text" id="editAlbum" class="field-input" value="${escapeHtml(track.album)}" />
      </div>
      <div class="field-group">
        <label for="editPortada">URL de portada (opcional)</label>
        <input type="text" id="editPortada" class="field-input" value="${escapeHtml(track.urlPortada || '')}" placeholder="https://... o vacío para portada por defecto" />
      </div>
    `,
    footerHtml: `
      ${track._isEdited ? `<button type="button" id="revertEditBtn" class="ghost-btn compact-btn">Revertir original</button>` : ''}
      <button type="button" class="ghost-btn compact-btn" data-close-modal="true">Cancelar</button>
      <button type="button" id="saveEditTrackBtn" class="primary-btn compact-btn">Guardar</button>
    `,
    onMount: (backdrop) => {
      backdrop.querySelector('#saveEditTrackBtn').addEventListener('click', () => {
        const titulo = (backdrop.querySelector('#editTitulo').value || '').trim() || base.titulo;
        const artista = (backdrop.querySelector('#editArtista').value || '').trim() || base.artista;
        const album = (backdrop.querySelector('#editAlbum').value || '').trim() || base.album;
        const urlPortada = (backdrop.querySelector('#editPortada').value || '').trim();

        runtime.state.edits[track.id] = { titulo, artista, album, urlPortada };
        runtime.state.hasPendingChanges = true;
        saveState();
        closeModal();
        updateChangesBadge();
        renderAllViews();
        if (runtime.currentTrackId === track.id) {
          const updated = getTrackById(track.id);
          updatePlayerUI();
          if (updated) updateMediaSessionMetadata(updated);
        }
        showToast('Metadatos actualizados.');
      });

      const revertBtn = backdrop.querySelector('#revertEditBtn');
      if (revertBtn) {
        revertBtn.addEventListener('click', () => {
          delete runtime.state.edits[track.id];
          runtime.state.hasPendingChanges = true;
          saveState();
          closeModal();
          updateChangesBadge();
          renderAllViews();
          if (runtime.currentTrackId === track.id) {
            const reverted = getTrackById(track.id);
            updatePlayerUI();
            if (reverted) updateMediaSessionMetadata(reverted);
          }
          showToast('Revertido a datos originales del catálogo.');
        });
      }
    }
  });
}

function openAddTrackModal() {
  openModal({
    title: 'Agregar canción manualmente',
    bodyHtml: `
      <div class="field-group">
        <label for="addUrlAudio">URL de audio o nombre de archivo en R2 *</label>
        <input type="text" id="addUrlAudio" class="field-input" placeholder="Ej. rock/tema01.mp3 o https://pub-af01a7fd574a4839ac70326651491603.r2.dev/..." />
      </div>
      <div class="field-group">
        <label for="addTitulo">Título *</label>
        <input type="text" id="addTitulo" class="field-input" placeholder="Título de la canción" />
      </div>
      <div class="field-group">
        <label for="addArtista">Artista</label>
        <input type="text" id="addArtista" class="field-input" placeholder="Artista" />
      </div>
      <div class="field-group">
        <label for="addAlbum">Álbum</label>
        <input type="text" id="addAlbum" class="field-input" placeholder="Álbum" />
      </div>
      <div class="field-group">
        <label for="addPortada">URL de portada (opcional)</label>
        <input type="text" id="addPortada" class="field-input" placeholder="https://... o vacío" />
      </div>
    `,
    footerHtml: `
      <button type="button" class="ghost-btn compact-btn" data-close-modal="true">Cancelar</button>
      <button type="button" id="confirmAddTrackBtn" class="primary-btn compact-btn">Agregar</button>
    `,
    onMount: (backdrop) => {
      backdrop.querySelector('#confirmAddTrackBtn').addEventListener('click', () => {
        const rawUrl = (backdrop.querySelector('#addUrlAudio').value || '').trim();
        const titulo = (backdrop.querySelector('#addTitulo').value || '').trim();
        const artista = (backdrop.querySelector('#addArtista').value || '').trim() || 'Artista desconocido';
        const album = (backdrop.querySelector('#addAlbum').value || '').trim() || 'Álbum general';
        const urlPortada = normalizeCoverUrl(backdrop.querySelector('#addPortada').value || '');

        if (!rawUrl || !titulo) {
          showToast('Completa al menos la URL/archivo de audio y el título.');
          return;
        }

        const urlAudio = normalizeAudioUrl(rawUrl);
        const existing = getEffectiveCatalog().find(
          (t) => normalizeAudioUrl(t.urlAudio).toLowerCase() === urlAudio.toLowerCase()
        );
        if (existing) {
          showToast('Esa URL de audio ya existe en el catálogo.');
          return;
        }

        const id = `custom-${Date.now()}-${slugifyId(titulo)}`;
        runtime.state.addedTracks.push({
          id,
          titulo,
          artista,
          album,
          urlAudio,
          urlPortada
        });
        // Si estaba oculta previamente, quitar de ocultas
        runtime.state.hiddenTrackIds = (runtime.state.hiddenTrackIds || []).filter((x) => x !== id);
        runtime.state.hasPendingChanges = true;
        saveState();
        closeModal();
        updateChangesBadge();
        renderAllViews();
        showToast(`Canción "${titulo}" agregada.`);
      });
    }
  });
}

function hideTrackFromCatalog(trackId, askConfirmation = true) {
  const track = getTrackById(trackId);
  if (!track) return;

  const doHide = () => {
    if (!runtime.state.hiddenTrackIds.includes(trackId)) {
      runtime.state.hiddenTrackIds.push(trackId);
    }
    runtime.state.hasPendingChanges = true;
    saveState();

    if (runtime.currentTrackId === trackId) {
      playNext(true);
    }
    updateChangesBadge();
    renderAllViews();
    showToast(`"${track.titulo}" quitada del catálogo.`);
  };

  if (askConfirmation) {
    openConfirmModal({
      title: 'Quitar canción del catálogo',
      message: `¿Deseas ocultar/quitar "${track.titulo}" del catálogo? Se conservará esta decisión al exportar canciones.json.`,
      confirmText: 'Quitar',
      onConfirm: doHide
    });
  } else {
    doHide();
  }
}

function restoreHiddenTrack(trackId) {
  runtime.state.hiddenTrackIds = (runtime.state.hiddenTrackIds || []).filter((id) => id !== trackId);
  runtime.state.hasPendingChanges = true;
  saveState();
  updateChangesBadge();
  renderAllViews();
  showToast('Canción restaurada al catálogo.');
}

/**
 * Fusiona un JSON externo (por ejemplo, un lote nuevo generado desde MP3) con el catálogo actual:
 * - Conserva ediciones de metadatos de canciones existentes
 * - Respeta canciones quitadas/ocultas
 * - Evita duplicados por id o urlAudio normalizada
 * - Suma las canciones nuevas
 */
function mergeExternalCatalogJson(rawJsonText) {
  let incoming;
  try {
    incoming = JSON.parse(rawJsonText);
  } catch (_) {
    showToast('El archivo seleccionado no es un JSON válido.');
    return;
  }

  const list = Array.isArray(incoming)
    ? incoming
    : Array.isArray(incoming?.canciones)
      ? incoming.canciones
      : null;

  if (!list) {
    showToast('El JSON debe contener un arreglo de canciones.');
    return;
  }

  const hiddenSet = new Set(runtime.state.hiddenTrackIds || []);
  const existingIds = new Set([
    ...runtime.baseCatalog.map((t) => String(sanitizeRawTrack(t).id)),
    ...(runtime.state.addedTracks || []).map((t) => String(sanitizeRawTrack(t).id))
  ]);
  const existingUrls = new Set([
    ...runtime.baseCatalog.map((t) => normalizeAudioUrl(t.urlAudio || '').toLowerCase()),
    ...(runtime.state.addedTracks || []).map((t) => normalizeAudioUrl(t.urlAudio || '').toLowerCase())
  ]);

  let addedCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < list.length; i++) {
    const clean = sanitizeRawTrack(list[i], i);
    const normUrl = normalizeAudioUrl(clean.urlAudio).toLowerCase();

    if (!normUrl) {
      skippedCount++;
      continue;
    }

    if (hiddenSet.has(clean.id) || existingIds.has(clean.id) || existingUrls.has(normUrl)) {
      skippedCount++;
      continue;
    }

    runtime.state.addedTracks.push(clean);
    existingIds.add(clean.id);
    existingUrls.add(normUrl);
    addedCount++;
  }

  if (addedCount > 0) {
    runtime.state.hasPendingChanges = true;
    saveState();
    updateChangesBadge();
    renderAllViews();
  }

  showToast(`Fusión completada: +${addedCount} nuevas, ${skippedCount} omitidas/existentes.`);
}

function buildExportableCatalogArray() {
  const hiddenSet = new Set(runtime.state.hiddenTrackIds || []);
  const merged = new Map();

  for (const raw of runtime.baseCatalog) {
    const clean = sanitizeRawTrack(raw);
    if (clean.urlAudio) merged.set(clean.id, clean);
  }
  for (const added of runtime.state.addedTracks || []) {
    const clean = sanitizeRawTrack(added);
    if (clean.urlAudio) merged.set(clean.id, clean);
  }

  const exported = [];
  for (const [id, track] of merged.entries()) {
    if (hiddenSet.has(id)) continue;
    const edit = runtime.state.edits[id];
    const finalTrack = {
      ...track,
      titulo: edit && edit.titulo !== undefined ? edit.titulo : track.titulo,
      artista: edit && edit.artista !== undefined ? edit.artista : track.artista,
      album: edit && edit.album !== undefined ? edit.album : track.album,
      urlPortada:
        edit && edit.urlPortada !== undefined
          ? normalizeCoverUrl(edit.urlPortada)
          : track.urlPortada
    };

    // Eliminar propiedades internas temporales si existieran
    delete finalTrack._isEdited;
    delete finalTrack._baseTrack;
    exported.push(finalTrack);
  }

  return exported;
}

function exportCancionesJson() {
  const data = buildExportableCatalogArray();
  const formatted = JSON.stringify(data, null, 2);
  const blob = new Blob([formatted], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = 'canciones.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  runtime.state.hasPendingChanges = false;
  saveState();
  updateChangesBadge();
  renderCatalogManager();
  showToast(`Exportado canciones.json (${data.length} pistas).`);
}

function getPendingChangesCount() {
  const editsCount = Object.keys(runtime.state.edits || {}).length;
  const addedCount = (runtime.state.addedTracks || []).length;
  const hiddenCount = (runtime.state.hiddenTrackIds || []).length;
  return editsCount + addedCount + hiddenCount;
}

function updateChangesBadge() {
  const total = getPendingChangesCount();
  const show = runtime.state.hasPendingChanges || total > 0;
  DOM.catalogChangesBadge.classList.toggle('hidden', !show);
  DOM.catalogChangesText.textContent = `${total} ${total === 1 ? 'cambio' : 'cambios'}`;
}

/* ==========================================================================
   PIN Opcional de 4 Dígitos (Hash en localStorage + Teclado en escritorio)
   ========================================================================== */
async function hashPin(pin) {
  const clean = String(pin || '');
  if (crypto && crypto.subtle) {
    const enc = new TextEncoder().encode(`r2-sound-pin:${clean}`);
    const buf = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback ligero si no hay SubtleCrypto
  let h = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return String(h >>> 0);
}

function openSecurityModal() {
  const hasPin = Boolean(runtime.state.pinHash);
  openModal({
    title: 'Bloqueo opcional por PIN',
    bodyHtml: `
      <p class="muted-text" style="margin-top:0;">
        Bloqueo ligero de 4 dígitos guardado como hash en el navegador (no es autenticación de servidor). Recomendamos dejarlo desactivado si buscas acceso rápido en el teléfono o al subir al carro.
      </p>
      <div class="field-group">
        <label for="pinConfigInput">${hasPin ? 'Cambiar PIN de 4 dígitos' : 'Configurar PIN de 4 dígitos'}</label>
        <input type="password" id="pinConfigInput" class="field-input" inputmode="numeric" maxlength="4" pattern="\d{4}" placeholder="••••" />
      </div>
    `,
    footerHtml: `
      ${hasPin ? `<button type="button" id="disablePinBtn" class="danger-btn compact-btn">Quitar PIN</button>` : ''}
      <button type="button" class="ghost-btn compact-btn" data-close-modal="true">Cerrar</button>
      <button type="button" id="savePinBtn" class="primary-btn compact-btn">Guardar PIN</button>
    `,
    onMount: (backdrop) => {
      backdrop.querySelector('#savePinBtn').addEventListener('click', async () => {
        const val = (backdrop.querySelector('#pinConfigInput').value || '').trim();
        if (!/^\d{4}$/.test(val)) {
          showToast('El PIN debe tener exactamente 4 números.');
          return;
        }
        runtime.state.pinHash = await hashPin(val);
        runtime.state.unlockedInSession = true;
        saveState();
        closeModal();
        showToast('PIN de 4 dígitos activado.');
      });

      const disableBtn = backdrop.querySelector('#disablePinBtn');
      if (disableBtn) {
        disableBtn.addEventListener('click', () => {
          runtime.state.pinHash = null;
          runtime.state.unlockedInSession = true;
          saveState();
          closeModal();
          showToast('PIN desactivado.');
        });
      }
    }
  });
}

function checkPinLockOnBoot() {
  if (runtime.state.pinHash && !runtime.state.unlockedInSession) {
    runtime.pinBuffer = '';
    updatePinDots();
    DOM.pinErrorMsg.classList.add('hidden');
    DOM.pinLockScreen.classList.remove('hidden');
  } else {
    DOM.pinLockScreen.classList.add('hidden');
  }
}

function updatePinDots() {
  DOM.pinDots.forEach((dot, i) => {
    dot.classList.toggle('is-filled', i < runtime.pinBuffer.length);
  });
}

async function handlePinDigit(digit) {
  if (runtime.pinBuffer.length >= 4) return;
  runtime.pinBuffer += String(digit);
  updatePinDots();
  DOM.pinErrorMsg.classList.add('hidden');

  if (runtime.pinBuffer.length === 4) {
    const attemptHash = await hashPin(runtime.pinBuffer);
    if (attemptHash === runtime.state.pinHash) {
      runtime.state.unlockedInSession = true;
      runtime.pinBuffer = '';
      DOM.pinLockScreen.classList.add('hidden');
      showToast('Acceso desbloqueado.');
    } else {
      DOM.pinErrorMsg.classList.remove('hidden');
      runtime.pinBuffer = '';
      setTimeout(updatePinDots, 180);
    }
  }
}

function setupPinKeypad() {
  DOM.pinKeypad.addEventListener('click', (e) => {
    const btn = e.target.closest('.pin-key');
    if (!btn) return;
    const digit = btn.getAttribute('data-digit');
    const action = btn.getAttribute('data-action');
    if (digit !== null) handlePinDigit(digit);
    else if (action === 'clear') {
      runtime.pinBuffer = '';
      updatePinDots();
    } else if (action === 'back') {
      runtime.pinBuffer = runtime.pinBuffer.slice(0, -1);
      updatePinDots();
    }
  });

  // Soporte de teclado numérico en escritorio cuando el modal de PIN está abierto
  document.addEventListener('keydown', (e) => {
    if (DOM.pinLockScreen.classList.contains('hidden')) return;
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      handlePinDigit(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      runtime.pinBuffer = runtime.pinBuffer.slice(0, -1);
      updatePinDots();
    } else if (e.key === 'Escape') {
      runtime.pinBuffer = '';
      updatePinDots();
    }
  });
}

/* ==========================================================================
   Modal Genérico y Menú de Acciones por Canción
   ========================================================================== */
function openModal({ title, bodyHtml = '', footerHtml = '', onMount = null }) {
  DOM.modalTitle.textContent = title;
  DOM.modalBody.innerHTML = bodyHtml;
  DOM.modalFooter.innerHTML = footerHtml;
  DOM.modalBackdrop.classList.remove('hidden');

  DOM.modalBackdrop.querySelectorAll('[data-close-modal="true"]').forEach((el) => {
    el.addEventListener('click', closeModal);
  });

  if (typeof onMount === 'function') {
    onMount(DOM.modalBackdrop);
  }
}

function closeModal() {
  DOM.modalBackdrop.classList.add('hidden');
  DOM.modalBody.innerHTML = '';
  DOM.modalFooter.innerHTML = '';
}

function openConfirmModal({ title, message, confirmText = 'Confirmar', onConfirm }) {
  openModal({
    title,
    bodyHtml: `<p class="muted-text" style="margin:0;">${escapeHtml(message)}</p>`,
    footerHtml: `
      <button type="button" class="ghost-btn compact-btn" data-close-modal="true">Cancelar</button>
      <button type="button" id="modalConfirmActionBtn" class="primary-btn compact-btn">${escapeHtml(confirmText)}</button>
    `,
    onMount: (backdrop) => {
      backdrop.querySelector('#modalConfirmActionBtn').addEventListener('click', async () => {
        closeModal();
        if (typeof onConfirm === 'function') await onConfirm();
      });
    }
  });
}

function openTrackActionsModal(trackId, extraOptions = {}) {
  const track = getTrackById(trackId);
  if (!track) return;
  const cached = isTrackCached(track);
  const liked = isTrackLiked(track.id);

  openModal({
    title: track.titulo,
    bodyHtml: `
      <p class="muted-text" style="margin:0 0 8px;">${escapeHtml(track.artista)} • ${escapeHtml(track.album)}</p>
      <div class="action-sheet-list">
        <button type="button" class="action-sheet-btn" id="actLike">
          <span>${liked ? 'Quitar de "Me gusta"' : 'Añadir a "Me gusta"'}</span>
        </button>
        <button type="button" class="action-sheet-btn" id="actPlaylist">
          <span>Añadir a playlist...</span>
        </button>
        <button type="button" class="action-sheet-btn" id="actQueueNext">
          <span>Reproducir a continuación</span>
        </button>
        <button type="button" class="action-sheet-btn" id="actDownload">
          <span>${cached ? 'Ya guardada offline (actualizar)' : 'Descargar para uso offline'}</span>
        </button>
        <button type="button" class="action-sheet-btn" id="actEdit">
          <span>Editar / Renombrar</span>
        </button>
        ${
          extraOptions.playlistId
            ? `<button type="button" class="action-sheet-btn" id="actRemoveFromPl"><span>Quitar de esta playlist</span></button>`
            : ''
        }
        <button type="button" class="action-sheet-btn danger" id="actHide">
          <span>Quitar / ocultar del catálogo</span>
        </button>
      </div>
    `,
    footerHtml: `<button type="button" class="ghost-btn compact-btn" data-close-modal="true">Cerrar</button>`,
    onMount: (backdrop) => {
      backdrop.querySelector('#actLike').addEventListener('click', () => {
        closeModal();
        toggleLikeTrack(track.id);
      });
      backdrop.querySelector('#actPlaylist').addEventListener('click', () => {
        closeModal();
        openAddToPlaylistModal(track.id);
      });
      backdrop.querySelector('#actQueueNext').addEventListener('click', () => {
        closeModal();
        if (!runtime.queue.length) {
          startQueue([track.id], 0, 'Cola', true);
        } else {
          const curIdx = runtime.queue.indexOf(runtime.currentTrackId);
          const insertAt = curIdx >= 0 ? curIdx + 1 : runtime.queue.length;
          runtime.queue.splice(insertAt, 0, track.id);
          renderQueueList();
          showToast(`"${track.titulo}" se reproducirá a continuación.`);
        }
      });
      backdrop.querySelector('#actDownload').addEventListener('click', () => {
        closeModal();
        downloadTrackOffline(track, false);
      });
      backdrop.querySelector('#actEdit').addEventListener('click', () => {
        closeModal();
        openEditTrackModal(track.id);
      });
      const remPlBtn = backdrop.querySelector('#actRemoveFromPl');
      if (remPlBtn) {
        remPlBtn.addEventListener('click', () => {
          closeModal();
          const profile = getActiveProfile();
          const pl = (profile.playlists || []).find((x) => x.id === extraOptions.playlistId);
          if (pl) {
            pl.tracks = pl.tracks.filter((id) => id !== track.id);
            saveState();
            renderPlaylistDetail(pl.id);
            renderLibraryPlaylists();
            showToast('Quitada de la playlist.');
          }
        });
      }
      backdrop.querySelector('#actHide').addEventListener('click', () => {
        closeModal();
        hideTrackFromCatalog(track.id, true);
      });
    }
  });
}

function openCatalogToolsModal() {
  const catalog = getEffectiveCatalog();
  const changes = getPendingChangesCount();
  openModal({
    title: 'Catálogo y exportación JSON',
    bodyHtml: `
      <p class="muted-text" style="margin-top:0;">
        Pistas activas: <strong>${catalog.length}</strong> • Cambios registrados: <strong>${changes}</strong>
      </p>
      <div class="action-sheet-list">
        <button type="button" class="action-sheet-btn" id="toolAddBtn">
          <span>+ Agregar canción manualmente</span>
        </button>
        <button type="button" class="action-sheet-btn" id="toolMergeBtn">
          <span>Fusionar JSON externo (sumar canciones nuevas)</span>
        </button>
        <button type="button" class="action-sheet-btn" id="toolExportBtn">
          <span>Exportar canciones.json actualizado</span>
        </button>
      </div>
    `,
    footerHtml: `<button type="button" class="ghost-btn compact-btn" data-close-modal="true">Cerrar</button>`,
    onMount: (backdrop) => {
      backdrop.querySelector('#toolAddBtn').addEventListener('click', () => {
        closeModal();
        openAddTrackModal();
      });
      backdrop.querySelector('#toolMergeBtn').addEventListener('click', () => {
        closeModal();
        DOM.mergeJsonInput.click();
      });
      backdrop.querySelector('#toolExportBtn').addEventListener('click', () => {
        closeModal();
        exportCancionesJson();
      });
    }
  });
}

/* ==========================================================================
   Renderizado de Vistas (Inicio, Buscar, Biblioteca)
   ========================================================================== */
function createTrackRowElement(track, listIds, index, contextName, extraOpts = {}) {
  const cached = isTrackCached(track);
  const liked = isTrackLiked(track.id);
  const isPlayingThis = runtime.currentTrackId === track.id;
  const disabledByOffline = Boolean(runtime.state.offlineMode && !cached);

  const row = document.createElement('div');
  row.className = `track-row ${isPlayingThis ? 'is-playing' : ''} ${disabledByOffline ? 'is-disabled-offline' : ''}`;
  row.dataset.trackId = track.id;

  row.innerHTML = `
    <div class="cover-box track-cover"></div>
    <div class="track-main">
      <div class="track-title-line">
        <span class="track-title">${escapeHtml(track.titulo)}</span>
        ${cached ? '<span class="offline-dot-badge">Offline</span>' : ''}
      </div>
      <div class="track-sub">${escapeHtml(track.artista)} • ${escapeHtml(track.album)}</div>
    </div>
    <div class="track-actions">
      <button type="button" class="track-action-btn ${liked ? 'is-active' : ''}" title="Me gusta" aria-label="Me gusta">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="${liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
        </svg>
      </button>
      <button type="button" class="track-action-btn" title="Más acciones" aria-label="Más acciones">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
          <circle cx="12" cy="5" r="2"/>
          <circle cx="12" cy="12" r="2"/>
          <circle cx="12" cy="19" r="2"/>
        </svg>
      </button>
    </div>
  `;

  renderCoverBox(row.querySelector('.track-cover'), track.urlPortada, track.titulo, 'track-cover');

  row.addEventListener('click', () => {
    if (disabledByOffline) {
      showToast(`"${track.titulo}" no está descargada para Modo Offline.`);
      return;
    }
    startQueue(listIds, index, contextName, true);
  });

  const btns = row.querySelectorAll('.track-action-btn');
  btns[0].addEventListener('click', (e) => {
    e.stopPropagation();
    toggleLikeTrack(track.id);
  });
  btns[1].addEventListener('click', (e) => {
    e.stopPropagation();
    openTrackActionsModal(track.id, extraOpts);
  });

  return row;
}

function renderTrackHighlight() {
  document.querySelectorAll('.track-row').forEach((row) => {
    row.classList.toggle('is-playing', row.dataset.trackId === runtime.currentTrackId);
  });
}

function updateStatsAndLabels() {
  const catalog = getEffectiveCatalog();
  const cachedCount = catalog.filter((t) => isTrackCached(t)).length;
  DOM.statTotalTracks.textContent = String(catalog.length);
  DOM.statCachedTracks.textContent = String(cachedCount);
  DOM.catalogCountLabel.textContent = `${catalog.length} ${catalog.length === 1 ? 'canción' : 'canciones'}`;
}

function renderHomeView() {
  const catalog = getEffectiveCatalog();
  const profile = getActiveProfile();
  const allIds = catalog.map((t) => t.id);

  updateStatsAndLabels();

  // Recientes
  const recentTracks = (profile.recent || [])
    .map((id) => getTrackById(id))
    .filter(Boolean)
    .slice(0, 8);

  DOM.recentTracksList.innerHTML = '';
  DOM.recentCountLabel.textContent = recentTracks.length ? `${recentTracks.length} recientes` : '';

  if (!recentTracks.length) {
    DOM.recentTracksList.innerHTML = `<p class="muted-text">Aún no has reproducido pistas en este perfil.</p>`;
  } else {
    const recentIds = recentTracks.map((t) => t.id);
    recentTracks.forEach((t, i) => {
      DOM.recentTracksList.appendChild(createTrackRowElement(t, recentIds, i, 'Recientes'));
    });
  }

  // Catálogo principal
  DOM.homeTracksList.innerHTML = '';
  if (!catalog.length) {
    DOM.homeTracksList.innerHTML = `<p class="muted-text">No hay canciones en canciones.json o todas están ocultas.</p>`;
  } else {
    catalog.forEach((t, i) => {
      DOM.homeTracksList.appendChild(createTrackRowElement(t, allIds, i, 'Catálogo'));
    });
  }
}

function renderSearchView() {
  const catalog = getEffectiveCatalog();
  const q = (DOM.searchInput.value || '').trim().toLowerCase();
  const filter = runtime.searchFilter;

  DOM.clearSearchBtn.classList.toggle('hidden', !q);

  let matches = catalog.filter((t) => {
    if (filter === 'offline' && !isTrackCached(t)) return false;
    if (!q) return true;

    const title = (t.titulo || '').toLowerCase();
    const artist = (t.artista || '').toLowerCase();
    const album = (t.album || '').toLowerCase();

    if (filter === 'title') return title.includes(q);
    if (filter === 'artist') return artist.includes(q);
    if (filter === 'album') return album.includes(q);
    return title.includes(q) || artist.includes(q) || album.includes(q);
  });

  DOM.searchResultsTitle.textContent = q ? `Resultados para "${DOM.searchInput.value.trim()}"` : 'Explorar pistas';
  DOM.searchResultsCount.textContent = `${matches.length} ${matches.length === 1 ? 'coincidencia' : 'coincidencias'}`;
  DOM.searchTracksList.innerHTML = '';

  if (!matches.length) {
    DOM.searchTracksList.innerHTML = `<p class="muted-text">No se encontraron canciones con ese criterio.</p>`;
    return;
  }

  const ids = matches.map((t) => t.id);
  matches.slice(0, 120).forEach((t, i) => {
    DOM.searchTracksList.appendChild(createTrackRowElement(t, ids, i, 'Búsqueda'));
  });
}

function renderSidebarPlaylists() {
  const profile = getActiveProfile();
  const playlists = profile.playlists || [];
  DOM.sidebarPlaylists.innerHTML = '';

  if (!playlists.length) {
    DOM.sidebarPlaylists.innerHTML = `<span class="muted-text" style="padding:0 10px; font-size:0.78rem;">Sin playlists</span>`;
    return;
  }

  playlists.forEach((pl) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sidebar-pl-btn';
    btn.textContent = pl.name;
    btn.addEventListener('click', () => {
      switchTab('library');
      switchLibTab('playlists');
      renderPlaylistDetail(pl.id);
    });
    DOM.sidebarPlaylists.appendChild(btn);
  });
}

function renderLibraryPlaylists() {
  const profile = getActiveProfile();
  const playlists = profile.playlists || [];
  DOM.playlistsGrid.innerHTML = '';

  if (!playlists.length) {
    DOM.playlistsGrid.innerHTML = `<p class="muted-text">Crea tu primera playlist para organizar tu música.</p>`;
    return;
  }

  playlists.forEach((pl) => {
    const firstTrack = (pl.tracks || []).map((id) => getTrackById(id)).find(Boolean);
    const card = document.createElement('div');
    card.className = 'entity-card';
    card.innerHTML = `
      <div class="cover-box entity-cover"></div>
      <div class="entity-title">${escapeHtml(pl.name)}</div>
      <div class="entity-sub">${(pl.tracks || []).length} ${(pl.tracks || []).length === 1 ? 'canción' : 'canciones'}</div>
    `;
    renderCoverBox(
      card.querySelector('.entity-cover'),
      firstTrack ? firstTrack.urlPortada : '',
      pl.name,
      'entity-cover'
    );
    card.addEventListener('click', () => renderPlaylistDetail(pl.id));
    DOM.playlistsGrid.appendChild(card);
  });

  if (runtime.selectedPlaylistId) {
    renderPlaylistDetail(runtime.selectedPlaylistId);
  }
}

function renderPlaylistDetail(playlistId) {
  const profile = getActiveProfile();
  const pl = (profile.playlists || []).find((x) => x.id === playlistId);
  if (!pl) {
    DOM.playlistDetailPanel.classList.add('hidden');
    return;
  }

  runtime.selectedPlaylistId = pl.id;
  DOM.playlistDetailPanel.classList.remove('hidden');
  DOM.playlistDetailTitle.textContent = pl.name;

  const validTracks = (pl.tracks || []).map((id) => getTrackById(id)).filter(Boolean);
  DOM.playlistDetailMeta.textContent = `${validTracks.length} ${validTracks.length === 1 ? 'canción' : 'canciones'}`;

  DOM.playPlaylistBtn.onclick = () => {
    if (validTracks.length) startQueue(validTracks.map((t) => t.id), 0, `Playlist: ${pl.name}`, true);
    else showToast('Esta playlist está vacía.');
  };

  DOM.deletePlaylistBtn.onclick = () => {
    openConfirmModal({
      title: 'Eliminar playlist',
      message: `¿Eliminar la playlist "${pl.name}"?`,
      confirmText: 'Eliminar',
      onConfirm: () => {
        profile.playlists = profile.playlists.filter((x) => x.id !== pl.id);
        runtime.selectedPlaylistId = null;
        DOM.playlistDetailPanel.classList.add('hidden');
        saveState();
        renderLibraryPlaylists();
        renderSidebarPlaylists();
        renderProfileHeader();
        showToast('Playlist eliminada.');
      }
    });
  };

  DOM.playlistTracksList.innerHTML = '';
  if (!validTracks.length) {
    DOM.playlistTracksList.innerHTML = `<p class="muted-text">Añade canciones desde el menú de tres puntos de cualquier pista.</p>`;
    return;
  }

  const ids = validTracks.map((t) => t.id);
  validTracks.forEach((t, i) => {
    DOM.playlistTracksList.appendChild(
      createTrackRowElement(t, ids, i, `Playlist: ${pl.name}`, { playlistId: pl.id })
    );
  });
}

function renderLibraryLikes() {
  const profile = getActiveProfile();
  const likedTracks = (profile.likes || []).map((id) => getTrackById(id)).filter(Boolean);
  DOM.likesTracksList.innerHTML = '';

  if (!likedTracks.length) {
    DOM.likesTracksList.innerHTML = `<p class="muted-text">Aún no has marcado canciones con "Me gusta".</p>`;
    return;
  }

  const ids = likedTracks.map((t) => t.id);
  likedTracks.forEach((t, i) => {
    DOM.likesTracksList.appendChild(createTrackRowElement(t, ids, i, 'Me gusta'));
  });
}

function renderLibraryArtists() {
  const catalog = getEffectiveCatalog();
  const map = new Map();
  for (const t of catalog) {
    const key = t.artista || 'Artista desconocido';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(t);
  }

  const artists = Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  DOM.artistsCountLabel.textContent = `${artists.length} ${artists.length === 1 ? 'artista' : 'artistas'}`;
  DOM.artistsGrid.innerHTML = '';

  artists.forEach(([artistName, tracks]) => {
    const card = document.createElement('div');
    card.className = 'entity-card';
    card.innerHTML = `
      <div class="cover-box entity-cover"></div>
      <div class="entity-title">${escapeHtml(artistName)}</div>
      <div class="entity-sub">${tracks.length} ${tracks.length === 1 ? 'canción' : 'canciones'}</div>
    `;
    renderCoverBox(card.querySelector('.entity-cover'), tracks[0].urlPortada, artistName, 'entity-cover');
    card.addEventListener('click', () => {
      runtime.selectedArtist = artistName;
      DOM.artistDetailPanel.classList.remove('hidden');
      DOM.artistDetailTitle.textContent = artistName;
      DOM.artistDetailMeta.textContent = `${tracks.length} pistas`;
      DOM.artistTracksList.innerHTML = '';
      const ids = tracks.map((x) => x.id);
      tracks.forEach((trk, idx) => {
        DOM.artistTracksList.appendChild(createTrackRowElement(trk, ids, idx, `Artista: ${artistName}`));
      });
    });
    DOM.artistsGrid.appendChild(card);
  });
}

function renderLibraryAlbums() {
  const catalog = getEffectiveCatalog();
  const map = new Map();
  for (const t of catalog) {
    const key = t.album || 'Álbum general';
    if (!map.has(key)) map.set(key, { album: key, artist: t.artista, tracks: [] });
    map.get(key).tracks.push(t);
  }

  const albums = Array.from(map.values()).sort((a, b) => a.album.localeCompare(b.album));
  DOM.albumsCountLabel.textContent = `${albums.length} ${albums.length === 1 ? 'álbum' : 'álbumes'}`;
  DOM.albumsGrid.innerHTML = '';

  albums.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'entity-card';
    card.innerHTML = `
      <div class="cover-box entity-cover"></div>
      <div class="entity-title">${escapeHtml(item.album)}</div>
      <div class="entity-sub">${escapeHtml(item.artist)} • ${item.tracks.length} pistas</div>
    `;
    renderCoverBox(card.querySelector('.entity-cover'), item.tracks[0].urlPortada, item.album, 'entity-cover');
    card.addEventListener('click', () => {
      runtime.selectedAlbum = item.album;
      DOM.albumDetailPanel.classList.remove('hidden');
      DOM.albumDetailTitle.textContent = item.album;
      DOM.albumDetailMeta.textContent = `${item.artist} • ${item.tracks.length} pistas`;
      DOM.albumTracksList.innerHTML = '';
      const ids = item.tracks.map((x) => x.id);
      item.tracks.forEach((trk, idx) => {
        DOM.albumTracksList.appendChild(createTrackRowElement(trk, ids, idx, `Álbum: ${item.album}`));
      });
    });
    DOM.albumsGrid.appendChild(card);
  });
}

function renderCatalogManager() {
  const activeCount = getEffectiveCatalog().length;
  const editsCount = Object.keys(runtime.state.edits || {}).length;
  const addedCount = (runtime.state.addedTracks || []).length;
  const hiddenCount = (runtime.state.hiddenTrackIds || []).length;

  DOM.toggleHiddenTracksBtn.textContent = `Ver ocultas (${hiddenCount})`;
  DOM.catalogSummaryBox.innerHTML = `
    <strong>Estado del catálogo:</strong> ${activeCount} pistas activas •
    ${editsCount} editadas • ${addedCount} agregadas/fusionadas • ${hiddenCount} quitadas/ocultas.
  `;

  DOM.hiddenTracksSection.classList.toggle('hidden', !runtime.showHiddenTracks);
  if (runtime.showHiddenTracks) {
    const hiddenList = getHiddenTracksList();
    DOM.hiddenTracksList.innerHTML = '';
    if (!hiddenList.length) {
      DOM.hiddenTracksList.innerHTML = `<p class="muted-text">No hay canciones ocultas.</p>`;
    } else {
      hiddenList.forEach((t) => {
        const div = document.createElement('div');
        div.className = 'track-row';
        div.innerHTML = `
          <div class="track-main">
            <div class="track-title">${escapeHtml(t.titulo)}</div>
            <div class="track-sub">${escapeHtml(t.artista)} • ${escapeHtml(t.album)}</div>
          </div>
          <button type="button" class="secondary-btn compact-btn">Restaurar</button>
        `;
        div.querySelector('button').addEventListener('click', () => restoreHiddenTrack(t.id));
        DOM.hiddenTracksList.appendChild(div);
      });
    }
  }
}

function renderAllViews() {
  renderHomeView();
  renderSearchView();
  renderSidebarPlaylists();
  renderLibraryPlaylists();
  renderLibraryLikes();
  renderLibraryArtists();
  renderLibraryAlbums();
  renderCatalogManager();
}

/* ==========================================================================
   Navegación y Eventos Globales
   ========================================================================== */
function switchTab(tabName) {
  if (!DOM.viewSections[tabName]) return;
  runtime.currentTab = tabName;

  for (const [key, sec] of Object.entries(DOM.viewSections)) {
    sec.classList.toggle('is-active', key === tabName);
  }
  DOM.navButtons.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.tab === tabName));
  DOM.bottomNavButtons.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.tab === tabName));

  if (tabName === 'search') {
    setTimeout(() => DOM.searchInput.focus(), 60);
  }
}

function switchLibTab(libTabName) {
  if (!DOM.libPanels[libTabName]) return;
  runtime.currentLibTab = libTabName;
  DOM.libTabs.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.libtab === libTabName));
  for (const [key, panel] of Object.entries(DOM.libPanels)) {
    panel.classList.toggle('is-active', key === libTabName);
  }
}

function openFullPlayer() {
  if (!runtime.currentTrackId) return;
  DOM.fullPlayer.classList.remove('hidden');
  updatePlayerUI();
}

function closeFullPlayer() {
  DOM.fullPlayer.classList.add('hidden');
}

function bindEvents() {
  // Tabs escritorio y móvil
  [...DOM.navButtons, ...DOM.bottomNavButtons].forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
      closeFullPlayer();
    });
  });

  // Perfiles
  DOM.profileSwitchBtn.addEventListener('click', openProfilesModal);
  DOM.sidebarProfileBtn.addEventListener('click', openProfilesModal);

  // Badges y herramientas
  DOM.catalogChangesBadge.addEventListener('click', () => {
    switchTab('library');
    switchLibTab('catalog');
  });
  DOM.openCatalogToolsBtn.addEventListener('click', openCatalogToolsModal);
  DOM.openSecurityBtn.addEventListener('click', openSecurityModal);

  // Modo Offline
  DOM.offlineModeToggle.checked = Boolean(runtime.state.offlineMode);
  DOM.offlineModeToggle.addEventListener('change', () => {
    runtime.state.offlineMode = DOM.offlineModeToggle.checked;
    saveState();
    renderAllViews();
    updatePlayerUI();
    showToast(runtime.state.offlineMode ? 'Modo Solo Offline activado.' : 'Modo Offline desactivado.');
  });

  // Hero y Caché
  DOM.heroPlayAllBtn.addEventListener('click', () => {
    const ids = getEffectiveCatalog().map((t) => t.id);
    startQueue(ids, 0, 'Catálogo completo', true);
  });

  DOM.heroShuffleBtn.addEventListener('click', () => {
    const ids = getEffectiveCatalog().map((t) => t.id);
    if (!ids.length) return;
    runtime.state.shuffle = true;
    saveState();
    const startIdx = Math.floor(Math.random() * ids.length);
    startQueue(ids, startIdx, 'Aleatorio', true);
  });

  DOM.downloadAllBtn.addEventListener('click', downloadAllTracks);
  DOM.clearCacheBtn.addEventListener('click', clearAllOfflineCache);
  DOM.exportJsonQuickBtn.addEventListener('click', exportCancionesJson);

  // Búsqueda
  DOM.searchInput.addEventListener('input', renderSearchView);
  DOM.clearSearchBtn.addEventListener('click', () => {
    DOM.searchInput.value = '';
    renderSearchView();
    DOM.searchInput.focus();
  });
  DOM.searchFilters.forEach((chip) => {
    chip.addEventListener('click', () => {
      runtime.searchFilter = chip.dataset.filter;
      DOM.searchFilters.forEach((c) => c.classList.toggle('is-active', c === chip));
      renderSearchView();
    });
  });

  // Biblioteca
  DOM.libTabs.forEach((tab) => {
    tab.addEventListener('click', () => switchLibTab(tab.dataset.libtab));
  });
  DOM.createPlaylistBtn.addEventListener('click', openCreatePlaylistModal);
  DOM.sidebarNewPlaylistBtn.addEventListener('click', openCreatePlaylistModal);
  DOM.closePlaylistDetailBtn.addEventListener('click', () => {
    runtime.selectedPlaylistId = null;
    DOM.playlistDetailPanel.classList.add('hidden');
  });
  DOM.playLikesBtn.addEventListener('click', () => {
    const profile = getActiveProfile();
    const valid = (profile.likes || []).map((id) => getTrackById(id)).filter(Boolean);
    if (valid.length) startQueue(valid.map((t) => t.id), 0, 'Me gusta', true);
    else showToast('No tienes canciones en "Me gusta".');
  });
  DOM.closeArtistDetailBtn.addEventListener('click', () => DOM.artistDetailPanel.classList.add('hidden'));
  DOM.closeAlbumDetailBtn.addEventListener('click', () => DOM.albumDetailPanel.classList.add('hidden'));

  // Gestión de catálogo y JSON
  DOM.openAddTrackModalBtn.addEventListener('click', openAddTrackModal);
  DOM.triggerMergeJsonBtn.addEventListener('click', () => DOM.mergeJsonInput.click());
  DOM.exportCatalogJsonBtn.addEventListener('click', exportCancionesJson);
  DOM.toggleHiddenTracksBtn.addEventListener('click', () => {
    runtime.showHiddenTracks = !runtime.showHiddenTracks;
    renderCatalogManager();
  });
  DOM.mergeJsonInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => mergeExternalCatalogJson(String(reader.result || ''));
    reader.readAsText(file);
    e.target.value = '';
  });

  // Mini Player & Full Player
  DOM.miniPlayerExpandBtn.addEventListener('click', openFullPlayer);
  DOM.miniPlayPauseBtn.addEventListener('click', togglePlayPause);
  DOM.miniNextBtn.addEventListener('click', () => playNext(true));
  DOM.miniLikeBtn.addEventListener('click', () => {
    if (runtime.currentTrackId) toggleLikeTrack(runtime.currentTrackId);
  });

  DOM.fullCollapseBtn.addEventListener('click', closeFullPlayer);
  DOM.fullPlayPauseBtn.addEventListener('click', togglePlayPause);
  DOM.nextBtn.addEventListener('click', () => playNext(true));
  DOM.prevBtn.addEventListener('click', playPrev);
  DOM.fullLikeBtn.addEventListener('click', () => {
    if (runtime.currentTrackId) toggleLikeTrack(runtime.currentTrackId);
  });
  DOM.fullTrackActionsBtn.addEventListener('click', () => {
    if (runtime.currentTrackId) openTrackActionsModal(runtime.currentTrackId);
  });

  DOM.shuffleBtn.addEventListener('click', () => {
    runtime.state.shuffle = !runtime.state.shuffle;
    if (runtime.state.shuffle && runtime.queue.length) {
      runtime.shuffleBag = buildShuffleBag(runtime.queue, runtime.currentTrackId);
    }
    saveState();
    updatePlayerUI();
    showToast(runtime.state.shuffle ? 'Modo aleatorio activado.' : 'Modo aleatorio desactivado.');
  });

  DOM.repeatBtn.addEventListener('click', () => {
    const order = ['off', 'queue', 'one'];
    const nextIdx = (order.indexOf(runtime.state.repeatMode) + 1) % order.length;
    runtime.state.repeatMode = order[nextIdx];
    saveState();
    updatePlayerUI();
    const labels = {
      off: 'Repetir desactivado',
      queue: 'Repetir cola',
      one: 'Repetir una canción'
    };
    showToast(labels[runtime.state.repeatMode]);
  });

  // Modal y eventos de red
  DOM.modalCloseBtn.addEventListener('click', closeModal);
  DOM.modalBackdrop.addEventListener('click', (e) => {
    if (e.target === DOM.modalBackdrop) closeModal();
  });

  window.addEventListener('offline', () => {
    setStatusBanner('Sin conexión a internet. Reproduciendo desde caché offline si está disponible.');
  });

  window.addEventListener('online', () => {
    setStatusBanner('Conexión restablecida.');
    setTimeout(() => setStatusBanner(null), 2400);
  });

  window.addEventListener('pagehide', persistCurrentPosition);
}

/* ==========================================================================
   Carga Inicial del Catálogo y Service Worker
   ========================================================================== */
async function loadBaseCatalog() {
  try {
    const res = await fetch('./canciones.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    runtime.baseCatalog = Array.isArray(data) ? data : Array.isArray(data?.canciones) ? data.canciones : [];
  } catch (err) {
    console.warn('No se pudo cargar canciones.json:', err);
    runtime.baseCatalog = [];
    showToast('No se encontró o no pudo leerse canciones.json. Puedes agregar pistas o fusionar un JSON.');
  }
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('./sw.js', { scope: './' });
  } catch (err) {
    console.warn('Error registrando Service Worker:', err);
  }
}

async function initApp() {
  loadState();
  bindEvents();
  setupSeekSlider();
  setupMediaSessionHandlers();
  setupPinKeypad();
  checkPinLockOnBoot();

  renderProfileHeader();
  updateChangesBadge();

  await Promise.all([loadBaseCatalog(), refreshCachedAudioSet(), registerServiceWorker()]);

  const catalog = getEffectiveCatalog();
  if (catalog.length) {
    runtime.queue = catalog.map((t) => t.id);
    const profile = getActiveProfile();
    const lastTrack = profile.lastTrackId ? getTrackById(profile.lastTrackId) : null;
    if (lastTrack) {
      runtime.currentTrackId = lastTrack.id;
      audioEngine.src = normalizeAudioUrl(lastTrack.urlAudio);
      if (profile.lastPosition > 0) {
        updateSeekUI(profile.lastPosition, 0);
      }
      updateMediaSessionMetadata(lastTrack);
    }
  }

  renderAllViews();
  updatePlayerUI();
}

document.addEventListener('DOMContentLoaded', initApp);
