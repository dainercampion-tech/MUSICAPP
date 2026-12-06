/* Dainer Music - Vanilla JS PWA Engine */
const R2_BASE_URL = "https://pub-af01a7fd574a4839ac70326651491603.r2.dev";
const AUDIO_CACHE_NAME = "dainer-music-audio-v1";
const COVER_CACHE_NAME = "dainer-music-covers-v3";

const STORAGE_KEYS = {
  PROFILES: "dainer_music_profiles_v1",
  ACTIVE_PROFILE: "dainer_music_active_profile_v1",
  PROFILE_DATA: "dainer_music_profile_data_v1",
  EDITS: "dainer_music_edits_v1",
  ADDED_TRACKS: "dainer_music_added_tracks_v1",
  REMOVED_IDS: "dainer_music_removed_ids_v1",
  R2_PENDING: "dainer_music_r2_pending_v1",
  PORTADAS_MAP: "dainer_music_portadas_map_v1",
  OFFLINE_MODE: "dainer_music_offline_mode_v1",
  SESSION: "dainer_music_session_v1",
  CACHED_TRACK_IDS: "dainer_music_cached_ids_v1",
  BASE_CATALOG_SNAPSHOT: "dainer_music_base_catalog_v1",
  KEEP_AWAKE: "dainer_music_keep_awake_v1",
  PLAYBACK_RATE: "dainer_music_playback_rate_v1",
  BOOST: "dainer_music_boost_db_v1"
};

function normalizeId(rawId) {
  if (rawId === undefined || rawId === null) return "";
  return String(rawId).trim();
}

function normalizeUrl(rawUrl) {
  if (rawUrl === undefined || rawUrl === null) return "";
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return "";
  if (/^(https?:\/\/|data:|blob:|\.\/|\/)\S*/i.test(trimmed)) {
    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("./") || trimmed.startsWith("/") || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
      return trimmed;
    }
  }
  const cleanPath = trimmed.replace(/^\/+/, "");
  return `${R2_BASE_URL}/${cleanPath}`;
}

function extractR2Key(urlOrKey) {
  const val = String(urlOrKey || "").trim();
  if (!val) return "";
  const prefix = `${R2_BASE_URL}/`;
  if (val.startsWith(prefix)) {
    return decodeURIComponent(val.slice(prefix.length).split("?")[0]);
  }
  try {
    const parsed = new URL(val);
    if (parsed.hostname.endsWith(".r2.dev")) {
      return decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
    }
  } catch (_) {}
  return val.replace(/^\/+/, "").split("?")[0];
}

function getInitials(text) {
  const clean = String(text || "").trim();
  if (!clean) return "♪";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

function safeCall(fn, fallback = undefined) {
  try {
    return fn();
  } catch (err) {
    return fallback;
  }
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const state = {
  baseCatalog: [],
  catalog: [],
  profiles: [],
  activeProfileId: "",
  profileData: {},
  edits: {},
  addedTracks: [],
  removedTrackIds: [],
  r2PendingDelete: [],
  portadasMap: {},
  offlineMode: false,
  cachedTrackIds: new Set(),
  queue: [],
  originalQueue: [],
  currentIndex: -1,
  contextLabel: "Catálogo Principal",
  shuffle: false,
  repeatMode: "off",
  isPlaying: false,
  isSeeking: false,
  activeView: "home",
  activeLibraryTab: "playlists",
  selectedPlaylistId: null,
  searchQuery: "",
  searchFilter: "all",
  actionTargetTrackId: null,
  pickerTargetTrackId: null,
  audioStats: { count: 0, bytes: 0, byUrl: new Map() },
  storageEstimate: null,
  dl: {
    active: false, cancelled: false, skipCurrent: false, label: "",
    queue: [], total: 0, done: 0, failed: [], lastDoneId: "",
    currentId: "", currentTitle: "", currentLoaded: 0, currentTotal: 0,
    savedBytes: 0, controller: null, waitingOnline: false, retryAttempt: 0,
    hidden: false, finishedAt: 0
  },
  hasUserInteractedWithPlayback: false,
  wantPlay: false,
  selectMode: false,
  selectedIds: new Set(),
  pickerTargetTrackIds: [],
  lastResumeTries: [],
  toastTimer: null,
  loadToken: 0,
  switching: false,
  loadedTrackId: "",
  preloadedTrackId: "",
  preloadFailedId: "",
  preloadChecked: false,
  retriedTrackId: "",
  consecutiveErrors: 0,
  audioUnlocked: false,
  keepAwake: true,
  wakeLock: null,
  wakeLockPending: false,
  playbackRate: 1,
  boostDb: 0,
  sleep: { mode: "off", endAt: 0, minutes: 0, timerId: 0, fadeFactor: 1 }
};

// Dos elementos <audio>: uno suena y el otro va cargando la siguiente canción (cambio sin silencio).
let audioEl = new Audio();
audioEl.preload = "none";
let standbyEl = new Audio();
standbyEl.preload = "auto";

// Preferencias de reproducción (se leen antes de que ningún <audio> cargue nada).
state.playbackRate = 1; // función de velocidad eliminada
try { localStorage.removeItem(STORAGE_KEYS.PLAYBACK_RATE); localStorage.removeItem(STORAGE_KEYS.BOOST); } catch (_) {}
// Limpieza: la normalización de volumen ya no existe; se borran sus datos guardados.
try { localStorage.removeItem("dainer_music_normalize_v1"); localStorage.removeItem("dainer_music_loudness_v1"); } catch (_) {}
state.boostDb = 0; // potenciador eliminado: el audio nunca pasa por Web Audio

const MAX_CONSECUTIVE_ERRORS = 5;
const SILENT_WAV = "data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";

const dom = {
  ambientGlowPrimary: document.getElementById("ambient-glow-primary"),
  ambientGlowSecondary: document.getElementById("ambient-glow-secondary"),
  mainContent: document.getElementById("main-content"),
  mobileHeaderTitle: document.getElementById("mobile-header-title"),
  mobileProfileAvatar: document.getElementById("mobile-profile-avatar"),
  mobileProfileName: document.getElementById("mobile-profile-name"),
  sidebarProfileAvatar: document.getElementById("sidebar-profile-avatar"),
  sidebarProfileName: document.getElementById("sidebar-profile-name"),
  sidebarPlaylistList: document.getElementById("sidebar-playlist-list"),
  mobileChangesBadge: document.getElementById("mobile-changes-badge"),
  desktopChangesBadge: document.getElementById("desktop-changes-badge"),

  viewHome: document.getElementById("view-home"),
  viewSearch: document.getElementById("view-search"),
  viewLibrary: document.getElementById("view-library"),
  homeGreeting: document.getElementById("home-greeting"),
  homeSubtitle: document.getElementById("home-subtitle"),
  recentStrip: document.getElementById("recent-strip"),
  recentCountLabel: document.getElementById("recent-count-label"),
  artistsStrip: document.getElementById("artists-strip"),
  artistsCountLabel: document.getElementById("artists-count-label"),
  albumsStrip: document.getElementById("albums-strip"),
  albumsCountLabel: document.getElementById("albums-count-label"),
  homeTrackList: document.getElementById("home-track-list"),

  searchInput: document.getElementById("search-input"),
  btnClearSearch: document.getElementById("btn-clear-search"),
  searchPromptState: document.getElementById("search-prompt-state"),
  searchArtistsGroup: document.getElementById("search-artists-group"),
  searchArtistsStrip: document.getElementById("search-artists-strip"),
  searchAlbumsGroup: document.getElementById("search-albums-group"),
  searchAlbumsStrip: document.getElementById("search-albums-strip"),
  searchTracksGroup: document.getElementById("search-tracks-group"),
  searchTracksCount: document.getElementById("search-tracks-count"),
  searchTrackList: document.getElementById("search-track-list"),

  libraryProfileSubtitle: document.getElementById("library-profile-subtitle"),
  libraryPlaylistsGrid: document.getElementById("library-playlists-grid"),
  playlistDetailView: document.getElementById("playlist-detail-view"),
  playlistDetailTitle: document.getElementById("playlist-detail-title"),
  playlistDetailMeta: document.getElementById("playlist-detail-meta"),
  playlistDetailTracks: document.getElementById("playlist-detail-tracks"),
  likesCountMeta: document.getElementById("likes-count-meta"),
  likesTrackList: document.getElementById("likes-track-list"),
  offlineCountMeta: document.getElementById("offline-count-meta"),
  offlineTrackList: document.getElementById("offline-track-list"),
  manageChangesSummary: document.getElementById("manage-changes-summary"),
  manageBadgesRow: document.getElementById("manage-badges-row"),
  r2PendingCountLabel: document.getElementById("r2-pending-count-label"),
  r2PendingList: document.getElementById("r2-pending-list"),
  removedTracksCountLabel: document.getElementById("removed-tracks-count-label"),
  removedTracksList: document.getElementById("removed-tracks-list"),

  toggleOfflineSidebar: document.getElementById("toggle-offline-mode-sidebar"),
  toggleOfflineMobile: document.getElementById("toggle-offline-mode-mobile"),
  offlineStatusText: document.getElementById("offline-mode-status-text"),
  offlineStatusMobile: document.getElementById("offline-mode-status-mobile"),

  miniPlayer: document.getElementById("mini-player"),
  miniProgressFill: document.getElementById("mini-player-progress-fill"),
  miniTitle: document.getElementById("mini-title"),
  miniArtist: document.getElementById("mini-artist"),
  miniBtnLike: document.getElementById("mini-btn-like"),
  miniBtnPlay: document.getElementById("mini-btn-play"),
  miniBtnNext: document.getElementById("mini-btn-next"),

  fullPlayer: document.getElementById("full-player"),
  fullContextLabel: document.getElementById("full-context-label"),
  fullTitle: document.getElementById("full-title"),
  fullArtist: document.getElementById("full-artist"),
  fullAlbum: document.getElementById("full-album"),
  fullBtnLike: document.getElementById("full-btn-like"),
  fullProgressTrack: document.getElementById("full-progress-track"),
  fullProgressFill: document.getElementById("full-progress-fill"),
  fullProgressThumb: document.getElementById("full-progress-thumb"),
  fullCurrentTime: document.getElementById("full-current-time"),
  fullDurationTime: document.getElementById("full-duration-time"),
  fullBtnShuffle: document.getElementById("full-btn-shuffle"),
  fullBtnPrev: document.getElementById("full-btn-prev"),
  fullBtnPlay: document.getElementById("full-btn-play"),
  fullBtnNext: document.getElementById("full-btn-next"),
  fullBtnRepeat: document.getElementById("full-btn-repeat"),
  fullBtnDownload: document.getElementById("full-btn-download"),
  fullBtnPlaylist: document.getElementById("full-btn-playlist"),
  fullBtnEdit: document.getElementById("full-btn-edit"),
  fullBtnAwake: document.getElementById("full-btn-awake"),
  queueCountLabel: document.getElementById("queue-count-label"),
  fullQueueList: document.getElementById("full-queue-list"),

  modalGroupDetail: document.getElementById("modal-group-detail"),
  groupDetailEyebrow: document.getElementById("group-detail-eyebrow"),
  groupDetailTitle: document.getElementById("group-detail-title"),
  groupDetailMeta: document.getElementById("group-detail-meta"),
  groupDetailTrackList: document.getElementById("group-detail-track-list"),

  modalEditTrack: document.getElementById("modal-edit-track"),
  formEditTrack: document.getElementById("form-edit-track"),
  editTrackId: document.getElementById("edit-track-id"),
  editTrackTitle: document.getElementById("edit-track-title"),
  editTrackArtist: document.getElementById("edit-track-artist"),
  editTrackAlbum: document.getElementById("edit-track-album"),
  editTrackCover: document.getElementById("edit-track-cover"),

  modalTrackActions: document.getElementById("modal-track-actions"),
  actionSheetTitle: document.getElementById("action-sheet-title"),
  actionSheetSubtitle: document.getElementById("action-sheet-subtitle"),

  modalPlaylistPicker: document.getElementById("modal-playlist-picker"),
  pickerPlaylistList: document.getElementById("picker-playlist-list"),
  formQuickPlaylist: document.getElementById("form-quick-playlist"),
  quickPlaylistName: document.getElementById("quick-playlist-name"),

  modalProfiles: document.getElementById("modal-profiles"),
  profilesList: document.getElementById("profiles-list"),
  formCreateProfile: document.getElementById("form-create-profile"),
  newProfileName: document.getElementById("new-profile-name"),

  formAddTrack: document.getElementById("form-add-track"),
  addTrackTitle: document.getElementById("add-track-title"),
  addTrackArtist: document.getElementById("add-track-artist"),
  addTrackAlbum: document.getElementById("add-track-album"),
  addTrackAudio: document.getElementById("add-track-audio"),
  addTrackCover: document.getElementById("add-track-cover"),

  toastBanner: document.getElementById("toast-banner"),

  fullBtnAudio: document.getElementById("full-btn-audio"),
  modalAudio: document.getElementById("modal-audio-settings")
};

function showToast(message) {
  safeCall(() => {
    const banner = dom.toastBanner || document.getElementById("toast-banner");
    if (!banner) return;
    banner.textContent = String(message || "");
    banner.classList.remove("hidden");
    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
    }
    state.toastTimer = setTimeout(() => {
      banner.classList.add("hidden");
    }, 2600);
  });
}

function saveJson(key, value) {
  safeCall(() => {
    localStorage.setItem(key, JSON.stringify(value));
  });
}

function loadJson(key, fallback) {
  return safeCall(() => {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  }, fallback);
}

function ensureProfilesInitialized() {
  safeCall(() => {
    let profiles = loadJson(STORAGE_KEYS.PROFILES, []);
    if (!Array.isArray(profiles) || profiles.length === 0) {
      profiles = [{ id: "perfil-dainer", name: "Dainer" }];
      saveJson(STORAGE_KEYS.PROFILES, profiles);
    }
    state.profiles = profiles;

    let activeId = loadJson(STORAGE_KEYS.ACTIVE_PROFILE, "");
    if (!state.profiles.some((p) => p.id === activeId)) {
      activeId = state.profiles[0].id;
      saveJson(STORAGE_KEYS.ACTIVE_PROFILE, activeId);
    }
    state.activeProfileId = activeId;

    const rawProfileData = loadJson(STORAGE_KEYS.PROFILE_DATA, {});
    state.profileData = typeof rawProfileData === "object" && rawProfileData !== null ? rawProfileData : {};
    for (const p of state.profiles) {
      ensureProfileBucket(p.id);
    }
    saveJson(STORAGE_KEYS.PROFILE_DATA, state.profileData);
  });
}

function ensureProfileBucket(profileId) {
  const pid = String(profileId || "perfil-dainer");
  if (!state.profileData[pid]) {
    state.profileData[pid] = {
      likes: [],
      playlists: [],
      recentIds: [],
      lastTrackId: ""
    };
  }
  const bucket = state.profileData[pid];
  bucket.likes = Array.isArray(bucket.likes) ? bucket.likes.map(normalizeId).filter(Boolean) : [];
  bucket.playlists = Array.isArray(bucket.playlists)
    ? bucket.playlists.map((pl) => ({
        id: String(pl.id || `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
        name: String(pl.name || "Playlist"),
        trackIds: Array.isArray(pl.trackIds) ? pl.trackIds.map(normalizeId).filter(Boolean) : []
      }))
    : [];
  bucket.recentIds = Array.isArray(bucket.recentIds) ? bucket.recentIds.map(normalizeId).filter(Boolean) : [];
  bucket.lastTrackId = normalizeId(bucket.lastTrackId || "");
  return bucket;
}

function getActiveProfile() {
  if (!Array.isArray(state.profiles) || state.profiles.length === 0) {
    state.profiles = [{ id: "perfil-dainer", name: "Dainer" }];
  }
  return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
}

function getActiveBucket() {
  return ensureProfileBucket(state.activeProfileId || getActiveProfile().id);
}

function persistProfileData() {
  saveJson(STORAGE_KEYS.PROFILE_DATA, state.profileData);
}

function switchProfile(profileId) {
  if (!state.profiles.some((p) => p.id === profileId)) return;
  state.activeProfileId = profileId;
  saveJson(STORAGE_KEYS.ACTIVE_PROFILE, profileId);
  ensureProfileBucket(profileId);
  const prof = getActiveProfile();
  showToast(`Perfil activo: ${prof.name}`);
  renderProfileChrome();
  renderAllViews();
  updateLikeButtonsUI();
}

function createProfile(name) {
  const cleanName = String(name || "").trim();
  if (!cleanName) return;
  const id = `perfil-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  state.profiles.push({ id, name: cleanName });
  ensureProfileBucket(id);
  saveJson(STORAGE_KEYS.PROFILES, state.profiles);
  persistProfileData();
  switchProfile(id);
  renderProfilesModal();
}

function renameProfile(profileId, newName) {
  const cleanName = String(newName || "").trim();
  if (!cleanName) return;
  const target = state.profiles.find((p) => p.id === profileId);
  if (!target) return;
  target.name = cleanName;
  saveJson(STORAGE_KEYS.PROFILES, state.profiles);
  renderProfileChrome();
  renderProfilesModal();
  showToast("Nombre de perfil actualizado");
}

function deleteProfile(profileId) {
  const remaining = state.profiles.filter((p) => p.id !== profileId);
  delete state.profileData[profileId];

  if (remaining.length === 0) {
    const baseProfile = { id: "perfil-dainer", name: "Dainer" };
    state.profiles = [baseProfile];
    ensureProfileBucket(baseProfile.id);
    state.activeProfileId = baseProfile.id;
  } else {
    state.profiles = remaining;
    if (state.activeProfileId === profileId) {
      state.activeProfileId = remaining[0].id;
    }
  }

  saveJson(STORAGE_KEYS.PROFILES, state.profiles);
  saveJson(STORAGE_KEYS.ACTIVE_PROFILE, state.activeProfileId);
  persistProfileData();
  renderProfileChrome();
  renderProfilesModal();
  renderAllViews();
  showToast("Perfil eliminado");
}

function extractCoverValue(raw) {
  if (!raw || typeof raw !== "object") return "";
  const candidates = [
    raw.urlPortada,
    raw.urlportada,
    raw.portada,
    raw.coverUrl,
    raw.cover,
    raw.artwork,
    raw.imagen,
    raw.image,
    raw.img,
    raw.thumb,
    raw.thumbnail
  ];
  for (const val of candidates) {
    if (typeof val === "string" && val.trim() !== "") {
      return val.trim();
    }
  }
  return "";
}

function extractAudioValue(raw) {
  if (!raw || typeof raw !== "object") return "";
  const candidates = [
    raw.urlAudio,
    raw.urlaudio,
    raw.audioUrl,
    raw.audio,
    raw.url,
    raw.src,
    raw.archivo
  ];
  for (const val of candidates) {
    if (typeof val === "string" && val.trim() !== "") {
      return val.trim();
    }
  }
  return "";
}

function sanitizeRawTrack(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = normalizeId(raw.id ?? raw.trackId ?? raw.codigo);
  if (!id) return null;
  const titulo = String(raw.titulo ?? raw.title ?? raw.nombre ?? "Sin título").trim() || "Sin título";
  const artista = String(raw.artista ?? raw.artist ?? raw.autor ?? "Artista desconocido").trim() || "Artista desconocido";
  const album = String(raw.album ?? "Álbum").trim() || "Álbum";
  const urlAudio = normalizeUrl(extractAudioValue(raw));
  const urlPortada = normalizeUrl(extractCoverValue(raw));
  if (!urlAudio) return null;

  const extra = {};
  for (const [k, v] of Object.entries(raw)) {
    if (![
      "id", "trackId", "codigo",
      "titulo", "title", "nombre",
      "artista", "artist", "autor",
      "album",
      "urlAudio", "urlaudio", "audioUrl", "audio", "url", "src", "archivo",
      "urlPortada", "urlportada", "portada", "coverUrl", "cover", "artwork", "imagen", "image", "img", "thumb", "thumbnail"
    ].includes(k)) {
      extra[k] = v;
    }
  }

  return { ...extra, id, titulo, artista, album, urlAudio, urlPortada };
}

function applyPortadasSource(portadasObj, replaceAll = false) {
  if (!portadasObj || typeof portadasObj !== "object") return;
  const nextMap = replaceAll ? {} : { ...state.portadasMap };

  const keyToIds = new Map();
  for (const raw of [...(state.baseCatalog || []), ...(state.addedTracks || [])]) {
    if (!raw || typeof raw !== "object") continue;
    const tid = normalizeId(raw.id ?? raw.trackId ?? raw.codigo);
    if (!tid) continue;
    keyToIds.set(tid, tid);
    const audioVal = extractAudioValue(raw);
    if (audioVal) {
      const r2Key = extractR2Key(audioVal);
      if (r2Key) {
        keyToIds.set(r2Key, tid);
        const baseName = r2Key.split("/").pop();
        if (baseName) {
          keyToIds.set(baseName, tid);
          keyToIds.set(baseName.replace(/\.[^.]+$/, ""), tid);
        }
      }
    }
  }

  const entries = Array.isArray(portadasObj)
    ? portadasObj.map((item) => {
        if (!item || typeof item !== "object") return [null, ""];
        const rawId = normalizeId(item.id ?? item.trackId ?? item.codigo ?? item.key ?? item.archivo);
        return [rawId, extractCoverValue(item)];
      })
    : Object.entries(portadasObj);

  for (const [rawId, rawCover] of entries) {
    const cleanKey = normalizeId(rawId);
    if (!cleanKey) continue;
    let coverStr = "";
    if (typeof rawCover === "string") {
      coverStr = rawCover.trim();
    } else if (rawCover && typeof rawCover === "object") {
      coverStr = extractCoverValue(rawCover);
    }
    const normCover = normalizeUrl(coverStr);
    const resolvedId = keyToIds.get(cleanKey) || cleanKey;

    if (normCover) {
      nextMap[resolvedId] = normCover;
      if (resolvedId !== cleanKey) {
        nextMap[cleanKey] = normCover;
      }
    } else {
      delete nextMap[resolvedId];
      delete nextMap[cleanKey];
    }

    if (state.edits[resolvedId] && state.edits[resolvedId].urlPortada === undefined) {
      state.edits[resolvedId].urlPortada = normCover;
    }
  }
  state.portadasMap = nextMap;
  saveJson(STORAGE_KEYS.PORTADAS_MAP, state.portadasMap);
  saveJson(STORAGE_KEYS.EDITS, state.edits);
  if (navigator.onLine) {
    const uniqueCovers = Array.from(new Set(Object.values(nextMap).filter(Boolean)));
    uniqueCovers.slice(0, 60).forEach((u) => {
      cacheCoverIfPossible(u);
    });
  }
}

function reconcileR2PendingAgainstCatalog(remoteBaseCatalog) {
  if (!Array.isArray(state.r2PendingDelete) || state.r2PendingDelete.length === 0) return;

  const baseIds = new Set((remoteBaseCatalog || []).map((t) => normalizeId(t.id)));
  const baseKeys = new Set((remoteBaseCatalog || []).map((t) => extractR2Key(t.urlAudio)).filter(Boolean));
  const addedIds = new Set((state.addedTracks || []).map((t) => normalizeId(t.id)));
  const addedKeys = new Set((state.addedTracks || []).map((t) => extractR2Key(t.urlAudio)).filter(Boolean));

  const seenKeys = new Set();
  const reconciled = [];

  for (const item of state.r2PendingDelete) {
    const id = normalizeId(item.id);
    const key = extractR2Key(item.key || item.urlAudio);
    const dedupKey = `${id}::${key}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const stillInBase = (id && baseIds.has(id)) || (key && baseKeys.has(key));
    const stillInAdded = (id && addedIds.has(id)) || (key && addedKeys.has(key));

    if ((stillInBase || stillInAdded) && !state.removedTrackIds.includes(id)) {
      continue;
    }

    reconciled.push({
      id,
      key,
      urlAudio: normalizeUrl(item.urlAudio || key),
      titulo: item.titulo || "Pista eliminada",
      artista: item.artista || "",
      markedAt: item.markedAt || new Date().toISOString()
    });
  }

  state.r2PendingDelete = reconciled;
  saveJson(STORAGE_KEYS.R2_PENDING, state.r2PendingDelete);
}

function rebuildEffectiveCatalog() {
  safeCall(() => {
    const removedSet = new Set((state.removedTrackIds || []).map(normalizeId));
    const byId = new Map();

    for (const raw of (state.baseCatalog || [])) {
      const clean = sanitizeRawTrack(raw);
      if (!clean || removedSet.has(clean.id)) continue;
      byId.set(clean.id, { ...clean });
    }

    for (const raw of (state.addedTracks || [])) {
      const clean = sanitizeRawTrack(raw);
      if (!clean || removedSet.has(clean.id)) continue;
      byId.set(clean.id, { ...clean });
    }

    for (const [id, track] of byId.entries()) {
      if (state.portadasMap) {
        const r2Key = extractR2Key(track.urlAudio);
        const baseName = r2Key ? r2Key.split("/").pop() : "";
        const baseNoExt = baseName ? baseName.replace(/\.[^.]+$/, "") : "";
        const candidateKeys = [id, r2Key, baseName, baseNoExt].filter(Boolean);
        for (const k of candidateKeys) {
          if (Object.prototype.hasOwnProperty.call(state.portadasMap, k)) {
            const mappedCover = normalizeUrl(state.portadasMap[k]);
            if (mappedCover) {
              track.urlPortada = mappedCover;
              break;
            }
          }
        }
      }
      const edit = state.edits && state.edits[id];
      if (edit && typeof edit === "object") {
        if (typeof edit.titulo === "string" && edit.titulo.trim() !== "") {
          track.titulo = edit.titulo.trim();
        }
        if (typeof edit.artista === "string" && edit.artista.trim() !== "") {
          track.artista = edit.artista.trim();
        }
        if (typeof edit.album === "string" && edit.album.trim() !== "") {
          track.album = edit.album.trim();
        }
        if (typeof edit.urlPortada === "string") {
          track.urlPortada = edit.urlPortada.trim() !== "" ? normalizeUrl(edit.urlPortada) : "";
        }
      }
    }

    state.catalog = Array.from(byId.values());
  });
}

async function fetchJsonSafe(url) {
  try {
    const resp = await fetch(`${url}?t=${Date.now()}`, { cache: "no-store" });
    if (!resp.ok) return null;
    return await resp.json();
  } catch (err) {
    return null;
  }
}

async function loadCatalogAndCovers(fromNetworkReload = false) {
  const cachedBase = loadJson(STORAGE_KEYS.BASE_CATALOG_SNAPSHOT, []);
  if (Array.isArray(cachedBase) && cachedBase.length > 0 && state.baseCatalog.length === 0) {
    state.baseCatalog = cachedBase;
  }

  const remoteCatalog = await fetchJsonSafe("./canciones.json");
  if (Array.isArray(remoteCatalog)) {
    state.baseCatalog = remoteCatalog.map(sanitizeRawTrack).filter(Boolean);
    saveJson(STORAGE_KEYS.BASE_CATALOG_SNAPSHOT, state.baseCatalog);
    if (fromNetworkReload) {
      reconcileR2PendingAgainstCatalog(state.baseCatalog);
    }
  } else if (state.baseCatalog.length === 0) {
    state.baseCatalog = [];
  }

  const remotePortadas = await fetchJsonSafe("./portadas.json");
  if (remotePortadas && typeof remotePortadas === "object") {
    applyPortadasSource(remotePortadas, fromNetworkReload);
  }

  rebuildEffectiveCatalog();
}

async function cacheCoverIfPossible(coverUrl) {
  if (!coverUrl || !("caches" in window)) return;
  try {
    const cache = await caches.open(COVER_CACHE_NAME);
    const existing = await cache.match(coverUrl);
    if (!existing) {
      const resp = await fetch(coverUrl, { mode: "cors" }).catch(() => fetch(coverUrl, { mode: "no-cors" }));
      if (resp && (resp.ok || resp.type === "opaque")) {
        await cache.put(coverUrl, resp);
      }
    }
  } catch (err) {}
}

/* ===================== Almacén offline de audio (IndexedDB) ===================== */
// Cada canción descargada se guarda como Blob. El service worker lee de aquí y sirve SOLO el trozo
// que pide el reproductor (Blob.slice), así que un FLAC largo ya no se carga entero en memoria.
// El esquema debe coincidir EXACTO con el de sw.js.
const AUDIO_DB_NAME = "dainer-music-db";
const AUDIO_DB_VERSION = 1;
const AUDIO_STORE = "audio";
let audioDbPromise = null;

function openAudioDb() {
  if (audioDbPromise) return audioDbPromise;
  audioDbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB no disponible"));
      return;
    }
    let req;
    try {
      req = indexedDB.open(AUDIO_DB_NAME, AUDIO_DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(AUDIO_STORE)) {
        db.createObjectStore(AUDIO_STORE, { keyPath: "url" });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); audioDbPromise = null; };
      db.onclose = () => { audioDbPromise = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB bloqueada"));
  }).catch((err) => {
    audioDbPromise = null;
    throw err;
  });
  return audioDbPromise;
}

// Ejecuta una operación y espera a que la transacción TERMINE (así el Blob ya está escrito en disco).
async function audioDbTx(mode, run) {
  const db = await openAudioDb();
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(AUDIO_STORE, mode);
    } catch (err) {
      audioDbPromise = null;
      reject(err);
      return;
    }
    let req = null;
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Transacción cancelada"));
    req = run(tx.objectStore(AUDIO_STORE));
  });
}

function audioStorePut(record) {
  return audioDbTx("readwrite", (s) => s.put(record));
}

function audioStoreHas(url) {
  return audioDbTx("readonly", (s) => s.getKey(url)).then((key) => key !== undefined);
}

function audioStoreDelete(url) {
  return audioDbTx("readwrite", (s) => s.delete(url));
}

function audioStoreClearAll() {
  return audioDbTx("readwrite", (s) => s.clear());
}

// Recorre los registros solo para sumar tamaños (el Blob es una referencia: no se lee su contenido).
async function audioStoreStats() {
  const db = await openAudioDb();
  return new Promise((resolve, reject) => {
    const byUrl = new Map();
    let bytes = 0;
    const tx = db.transaction(AUDIO_STORE, "readonly");
    const req = tx.objectStore(AUDIO_STORE).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const val = cursor.value || {};
      const size = Number(val.size) || (val.blob ? val.blob.size : 0) || 0;
      byUrl.set(String(cursor.key), size);
      bytes += size;
      cursor.continue();
    };
    tx.oncomplete = () => resolve({ count: byUrl.size, bytes, byUrl });
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Transacción cancelada"));
  });
}

function isQuotaError(err) {
  return Boolean(err && (err.name === "QuotaExceededError" || err.code === 22 || /quota/i.test(String(err.message || ""))));
}

function guessAudioMime(url) {
  const m = /\.([a-z0-9]+)(\?.*)?$/i.exec(String(url || ""));
  const ext = m ? m[1].toLowerCase() : "";
  const map = {
    mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg",
    opus: "audio/ogg", wav: "audio/wav", flac: "audio/flac"
  };
  return map[ext] || "";
}

function pickAudioMime(headerType, url) {
  const t = String(headerType || "").split(";")[0].trim().toLowerCase();
  if (t.startsWith("audio/")) return t;
  return guessAudioMime(url) || "audio/mpeg";
}

/* ---- Compatibilidad con descargas antiguas (Cache API) ---- */
async function legacyCacheKeys() {
  try {
    if (!("caches" in window)) return [];
    if (!(await caches.has(AUDIO_CACHE_NAME))) return [];
    const cache = await caches.open(AUDIO_CACHE_NAME);
    return (await cache.keys()).map((req) => req.url);
  } catch (_) {
    return [];
  }
}

async function hasStoredAudio(url) {
  try {
    if (await audioStoreHas(url)) return true;
  } catch (_) {}
  try {
    if ("caches" in window && (await caches.has(AUDIO_CACHE_NAME))) {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      return Boolean(await cache.match(url));
    }
  } catch (_) {}
  return false;
}

async function removeStoredAudio(url) {
  try { await audioStoreDelete(url); } catch (_) {}
  try {
    if ("caches" in window && (await caches.has(AUDIO_CACHE_NAME))) {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      await cache.delete(url);
    }
  } catch (_) {}
}

async function storeAudioBlob(track, blob, mime) {
  const record = {
    url: track.urlAudio,
    trackId: track.id,
    blob,
    size: blob.size,
    type: mime,
    savedAt: Date.now()
  };
  try {
    await audioStorePut(record);
  } catch (err) {
    if (isQuotaError(err)) throw err;
    // Respaldo si IndexedDB no funciona en este navegador: Cache API (el SW también la entiende).
    if (!("caches" in window)) throw err;
    const cache = await caches.open(AUDIO_CACHE_NAME);
    await cache.put(track.urlAudio, new Response(blob, {
      status: 200,
      headers: { "Content-Type": mime, "Content-Length": String(blob.size) }
    }));
  }
}

// Mueve lo descargado con versiones anteriores (Cache API) al nuevo almacén, de una en una.
async function migrateLegacyAudioCache() {
  try {
    if (!("caches" in window)) return;
    if (!(await caches.has(AUDIO_CACHE_NAME))) return;
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const keys = await cache.keys();
    if (keys.length === 0) {
      await caches.delete(AUDIO_CACHE_NAME);
      return;
    }
    await openAudioDb();
    let moved = 0;
    for (const req of keys) {
      try {
        const resp = await cache.match(req);
        if (!resp) continue;
        const blob = await resp.blob();
        if (!blob || blob.size === 0) {
          await cache.delete(req);
          continue;
        }
        const track = state.catalog.find((t) => t.urlAudio === req.url);
        const mime = pickAudioMime(resp.headers.get("Content-Type"), req.url);
        await audioStorePut({
          url: req.url,
          trackId: track ? track.id : "",
          blob,
          size: blob.size,
          type: mime,
          savedAt: Date.now()
        });
        await cache.delete(req);
        moved += 1;
      } catch (err) {
        if (isQuotaError(err)) break;
      }
    }
    const left = await cache.keys();
    if (left.length === 0) await caches.delete(AUDIO_CACHE_NAME);
    if (moved > 0) {
      await refreshCachedTrackIds();
      renderAllViews();
      showToast(`Descargas migradas al nuevo almacén (${moved})`);
    }
  } catch (_) {}
}

async function refreshCachedTrackIds() {
  const byUrl = new Map();
  let idbOk = true;
  try {
    const stats = await audioStoreStats();
    stats.byUrl.forEach((size, url) => byUrl.set(url, size));
  } catch (_) {
    idbOk = false;
  }
  const legacy = await legacyCacheKeys();
  legacy.forEach((url) => {
    if (!byUrl.has(url)) byUrl.set(url, 0);
  });

  let nextSet = new Set();
  if (!idbOk && byUrl.size === 0) {
    // Sin acceso a ningún almacén: se conserva la última lista conocida en vez de vaciarla.
    const fallback = loadJson(STORAGE_KEYS.CACHED_TRACK_IDS, []);
    nextSet = new Set(Array.isArray(fallback) ? fallback : []);
  } else {
    for (const track of state.catalog) {
      if (byUrl.has(track.urlAudio)) nextSet.add(track.id);
    }
  }
  state.cachedTrackIds = nextSet;
  saveJson(STORAGE_KEYS.CACHED_TRACK_IDS, Array.from(nextSet));

  state.audioStats = { count: 0, bytes: 0, byUrl };
  recalcAudioStats();
  renderStorageUI();
  refreshStorageEstimate();
}

function recalcAudioStats() {
  let bytes = 0;
  state.audioStats.byUrl.forEach((size) => { bytes += size || 0; });
  state.audioStats.bytes = bytes;
  state.audioStats.count = state.audioStats.byUrl.size;
}

/* ---- Espacio usado ---- */
function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "0 MB";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  const mb = n / (1024 * 1024);
  if (mb < 1024) return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

async function refreshStorageEstimate() {
  try {
    if (navigator.storage && typeof navigator.storage.estimate === "function") {
      const est = await navigator.storage.estimate();
      state.storageEstimate = { usage: est.usage || 0, quota: est.quota || 0 };
    }
  } catch (_) {}
  renderStorageUI();
}

function renderStorageUI() {
  safeCall(() => {
    const stats = state.audioStats;
    const usedText = stats.count > 0
      ? `${formatBytes(stats.bytes)} · ${stats.count} ${stats.count === 1 ? "canción" : "canciones"}`
      : "Sin descargas todavía";

    const est = state.storageEstimate;
    let freeText = "";
    let pct = 0;
    if (est && est.quota > 0) {
      const free = Math.max(0, est.quota - est.usage);
      freeText = `Disponible en el dispositivo: ~${formatBytes(free)}`;
      pct = Math.min(100, (stats.bytes / est.quota) * 100);
      if (stats.bytes > 0 && pct < 1) pct = 1;
    }

    const usedEl = document.getElementById("storage-used-text");
    const freeEl = document.getElementById("storage-free-text");
    const fillEl = document.getElementById("storage-fill");
    const sideEl = document.getElementById("sidebar-storage-text");
    if (usedEl) usedEl.textContent = usedText;
    if (freeEl) freeEl.textContent = freeText;
    if (fillEl) fillEl.style.width = `${pct}%`;
    if (sideEl) {
      sideEl.textContent = stats.count > 0
        ? `${formatBytes(stats.bytes)} en ${stats.count} ${stats.count === 1 ? "descarga" : "descargas"}`
        : "";
    }
  });
}

function buildTrackSubHtml(track) {
  const saved = state.cachedTrackIds.has(track.id);
  let tag = "";
  if (saved) {
    const size = state.audioStats.byUrl.get(track.urlAudio);
    tag = `<span class="offline-dot">● Offline${size ? " · " + formatBytes(size) : ""}</span> · `;
  }
  return `${tag}<span>${escapeHtml(track.artista)} · ${escapeHtml(track.album)}</span>`;
}

function cssEscape(value) {
  const s = String(value);
  if (window.CSS && typeof CSS.escape === "function") return CSS.escape(s);
  return s.replace(/["\\]/g, "\\$&");
}

function refreshTrackRowSubs(trackId) {
  safeCall(() => {
    const track = getTrackById(trackId);
    if (!track) return;
    document.querySelectorAll(`.track-row[data-track-id="${cssEscape(trackId)}"] .track-row-sub`).forEach((el) => {
      el.innerHTML = buildTrackSubHtml(track);
    });
  });
}

/* ===================== Descargas con control ===================== */
// Una cola, una canción a la vez. Cada canción se baja en streaming (con progreso), se reintenta si
// se corta (reanudando con Range cuando el servidor lo permite) y se guarda como Blob.

const DL_MAX_ATTEMPTS = 5;
const DL_CONSOLIDATE_BYTES = 4 * 1024 * 1024;

function makeAbortError() {
  const err = new Error("Descarga cancelada");
  err.name = "AbortError";
  return err;
}

function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(makeAbortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(makeAbortError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function waitForOnline(signal) {
  return new Promise((resolve, reject) => {
    if (navigator.onLine) {
      resolve();
      return;
    }
    const cleanup = () => {
      window.removeEventListener("online", onOnline);
      signal.removeEventListener("abort", onAbort);
    };
    const onOnline = () => { cleanup(); resolve(); };
    const onAbort = () => { cleanup(); reject(makeAbortError()); };
    window.addEventListener("online", onOnline);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function describeDownloadError(err) {
  if (!err) return "Error desconocido";
  if (isQuotaError(err)) return "Sin espacio en el dispositivo";
  if (err.status) return `Error del servidor (${err.status})`;
  if (err.name === "TypeError") return "Fallo de red";
  return String(err.message || "Error desconocido");
}

async function fetchAudioToBlob(url, signal, onProgress) {
  let parts = [];
  let pending = [];
  let pendingBytes = 0;
  let received = 0;
  let total = 0;
  let mime = "";
  let rangeOk = true;
  let lastError = null;

  // Los trozos se van agrupando en Blobs de ~4 MB: el navegador puede llevarlos a disco y la
  // memoria de la página no crece con el tamaño de la canción.
  const flushPending = () => {
    if (pending.length > 0) {
      parts = [new Blob([...parts, ...pending])];
      pending = [];
      pendingBytes = 0;
    }
  };
  const resetBuffers = () => {
    parts = [];
    pending = [];
    pendingBytes = 0;
    received = 0;
  };

  for (let attempt = 0; attempt < DL_MAX_ATTEMPTS; attempt++) {
    if (signal.aborted) throw makeAbortError();

    if (!navigator.onLine) {
      state.dl.waitingOnline = true;
      renderDownloadUI();
      try {
        await waitForOnline(signal);
      } finally {
        state.dl.waitingOnline = false;
      }
    }

    state.dl.retryAttempt = attempt;
    if (attempt > 0) {
      renderDownloadUI();
      await abortableSleep(Math.min(8000, 600 * 2 ** attempt), signal);
    }

    const resuming = received > 0 && rangeOk;
    if (!resuming) resetBuffers();
    let gotBytes = 0;

    try {
      const init = { signal };
      if (resuming) init.headers = { Range: `bytes=${received}-` };
      const resp = await fetch(url, init);

      let expectedTotal = 0;
      if (resuming && resp.status === 206) {
        const cr = /bytes\s+(\d+)-(\d+)?\/(\d+|\*)/i.exec(resp.headers.get("Content-Range") || "");
        if (!cr || Number(cr[1]) !== received) throw new Error("Rango de reanudación inválido");
        expectedTotal = cr[3] !== "*" ? Number(cr[3]) : 0;
      } else if (resp.status === 200) {
        if (resuming) {
          // El servidor ignoró el Range y envía el archivo completo: se empieza de cero.
          resetBuffers();
          rangeOk = false;
        }
        expectedTotal = Number(resp.headers.get("Content-Length")) || 0;
      } else if (resp.status === 416 && resuming) {
        rangeOk = false;
        throw new Error("Rango no satisfacible");
      } else {
        const httpErr = new Error(`HTTP ${resp.status}`);
        httpErr.status = resp.status;
        httpErr.fatal = resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429;
        throw httpErr;
      }

      if (expectedTotal) total = expectedTotal;
      mime = resp.headers.get("Content-Type") || mime;
      onProgress(received, total);

      if (resp.body && typeof resp.body.getReader === "function") {
        const reader = resp.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          pending.push(value);
          pendingBytes += value.byteLength;
          received += value.byteLength;
          gotBytes += value.byteLength;
          if (pendingBytes >= DL_CONSOLIDATE_BYTES) flushPending();
          onProgress(received, total);
        }
      } else {
        // Navegador sin streams: se baja entero (sin progreso intermedio).
        const whole = await resp.blob();
        parts = [new Blob([...parts, whole])];
        received += whole.size;
        gotBytes += whole.size;
        onProgress(received, total || received);
      }

      flushPending();
      if (received === 0) throw new Error("Archivo vacío");
      if (total > 0 && received !== total) throw new Error("Descarga incompleta");

      onProgress(received, total || received);
      return { blob: new Blob(parts, { type: pickAudioMime(mime, url) }), mime: pickAudioMime(mime, url) };
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      if (isQuotaError(err)) throw err;
      lastError = err;
      if (err && err.fatal) throw err;
      flushPending();
      // Si el intento de reanudar ni siquiera recibió datos (p. ej. el navegador bloquea el Range
      // por CORS), el siguiente intento empieza desde cero en vez de insistir.
      if (resuming && gotBytes === 0) rangeOk = false;
    }
  }
  throw lastError || new Error("No se pudo descargar");
}

async function downloadTrackToStorage(track, signal) {
  const { blob, mime } = await fetchAudioToBlob(track.urlAudio, signal, (loaded, total) => {
    state.dl.currentLoaded = loaded;
    state.dl.currentTotal = total;
    scheduleDownloadUI();
  });
  await storeAudioBlob(track, blob, mime);
  const cover = resolveTrackCoverUrl(track);
  if (cover) {
    cacheCoverIfPossible(cover);
  }
  return blob.size;
}

function startBatchDownload(trackIds, label) {
  const dl = state.dl;
  if (!navigator.onLine) {
    showToast("Conéctate a internet para descargar");
    return;
  }
  const wanted = Array.from(new Set((trackIds || []).map(normalizeId))).filter((id) => {
    return Boolean(getTrackById(id)) && !state.cachedTrackIds.has(id);
  });
  if (wanted.length === 0) {
    showToast("Todo eso ya está descargado");
    return;
  }

  if (dl.active) {
    const known = new Set(dl.queue);
    if (dl.currentId) known.add(dl.currentId);
    const fresh = wanted.filter((id) => !known.has(id));
    if (fresh.length === 0) {
      showToast("Ya están en la descarga en curso");
      return;
    }
    dl.queue.push(...fresh);
    dl.total += fresh.length;
    if (label && label !== dl.label) dl.label = "Varias selecciones";
    showToast(`Añadidas ${fresh.length} a la descarga en curso`);
    renderDownloadUI();
    return;
  }

  dl.active = true;
  dl.cancelled = false;
  dl.skipCurrent = false;
  dl.label = label || "Descarga";
  dl.queue = [...wanted];
  dl.total = wanted.length;
  dl.done = 0;
  dl.failed = [];
  dl.savedBytes = 0;
  dl.hidden = false;
  dl.finishedAt = 0;
  dl.currentId = "";
  dl.currentTitle = "";
  dl.currentLoaded = 0;
  dl.currentTotal = 0;
  dl.retryAttempt = 0;
  dl.waitingOnline = false;
  renderDownloadUI();
  runDownloadQueue();
}

async function runDownloadQueue() {
  const dl = state.dl;

  while (dl.queue.length > 0 && !dl.cancelled) {
    const id = dl.queue.shift();
    const track = getTrackById(id);
    if (!track) {
      dl.total = Math.max(0, dl.total - 1);
      continue;
    }
    if (state.cachedTrackIds.has(id)) {
      dl.done += 1;
      continue;
    }

    dl.currentId = id;
    dl.currentTitle = track.titulo;
    dl.currentLoaded = 0;
    dl.currentTotal = 0;
    dl.retryAttempt = 0;
    dl.controller = new AbortController();
    renderDownloadUI();

    try {
      const size = await downloadTrackToStorage(track, dl.controller.signal);
      dl.done += 1;
      dl.lastDoneId = id;
      dl.savedBytes += size;
      state.cachedTrackIds.add(id);
      saveJson(STORAGE_KEYS.CACHED_TRACK_IDS, Array.from(state.cachedTrackIds));
      state.audioStats.byUrl.set(track.urlAudio, size);
      recalcAudioStats();
      renderStorageUI();
      refreshTrackRowSubs(id);
      const cur = getCurrentTrack();
      if (cur && cur.id === id) renderPlayerChrome();
    } catch (err) {
      if (err && err.name === "AbortError") {
        if (dl.cancelled) break;
        if (dl.skipCurrent) {
          // El usuario canceló solo esta pista desde su menú.
          dl.skipCurrent = false;
          dl.total = Math.max(0, dl.total - 1);
        }
      } else if (isQuotaError(err)) {
        dl.failed.push({ id, reason: "Sin espacio en el dispositivo" });
        while (dl.queue.length > 0) {
          dl.failed.push({ id: dl.queue.shift(), reason: "Sin espacio en el dispositivo" });
        }
        showToast("Sin espacio en el dispositivo · Libera espacio y reintenta");
        break;
      } else {
        dl.failed.push({ id, reason: describeDownloadError(err) });
      }
    }
    dl.currentId = "";
    dl.controller = null;
    renderDownloadUI();
  }

  const wasCancelled = dl.cancelled;
  dl.active = false;
  dl.currentId = "";
  dl.controller = null;
  dl.retryAttempt = 0;
  dl.waitingOnline = false;

  if (wasCancelled) {
    dl.queue = [];
    dl.failed = [];
    dl.hidden = true;
    dl.finishedAt = 0;
    showToast(dl.done > 0 ? `Descarga cancelada · ${dl.done} guardadas` : "Descarga cancelada");
  } else {
    dl.finishedAt = Date.now();
    if (dl.failed.length > 0) {
      showToast(`Descargadas ${dl.done} · ${dl.failed.length} fallaron`);
    } else {
      showToast((dl.total === 1 && dl.done === 1) ? `Guardada offline: ${(getTrackById(dl.lastDoneId) || {}).titulo || "pista"}` : `Descarga completa · ${dl.done} canciones`);
      setTimeout(() => renderDownloadUI(), 4200);
    }
  }

  renderDownloadUI();
  renderAllViews();
  updateFullPlayerUI();
  refreshStorageEstimate();
}

function cancelDownloads() {
  const dl = state.dl;
  if (!dl.active) return;
  dl.cancelled = true;
  dl.queue = [];
  if (dl.controller) dl.controller.abort();
}

function cancelSingleDownload(trackId) {
  const dl = state.dl;
  if (!dl.active) return false;
  const qi = dl.queue.indexOf(trackId);
  if (qi !== -1) {
    dl.queue.splice(qi, 1);
    dl.total = Math.max(0, dl.total - 1);
    renderDownloadUI();
    showToast("Quitada de la cola de descargas");
    return true;
  }
  if (dl.currentId === trackId && dl.controller) {
    dl.skipCurrent = true;
    dl.controller.abort();
    showToast("Descarga cancelada");
    return true;
  }
  return false;
}

function retryFailedDownloads() {
  const dl = state.dl;
  if (dl.active || dl.failed.length === 0) return;
  const ids = dl.failed.map((f) => f.id);
  const label = dl.label;
  dl.failed = [];
  startBatchDownload(ids, label);
}

function downloadAllTracks() {
  startBatchDownload(state.catalog.map((t) => t.id), "Todo el catálogo");
}

async function toggleTrackDownload(trackId) {
  const track = getTrackById(trackId);
  if (!track) return;

  if (cancelSingleDownload(track.id)) return;

  if (state.cachedTrackIds.has(track.id)) {
    try {
      await removeStoredAudio(track.urlAudio);
      state.cachedTrackIds.delete(track.id);
      saveJson(STORAGE_KEYS.CACHED_TRACK_IDS, Array.from(state.cachedTrackIds));
      state.audioStats.byUrl.delete(track.urlAudio);
      recalcAudioStats();
      showToast("Eliminada de las descargas");
      renderAllViews();
      updateFullPlayerUI();
      refreshStorageEstimate();
    } catch (_) {
      showToast("No se pudo eliminar la descarga");
    }
  } else {
    startBatchDownload([track.id], track.titulo);
  }
}

async function clearAudioCache() {
  const stats = state.audioStats;
  if (stats.count === 0 && state.cachedTrackIds.size === 0) {
    showToast("No hay descargas que borrar");
    return;
  }
  const ok = window.confirm(`¿Borrar ${stats.count} ${stats.count === 1 ? "canción descargada" : "canciones descargadas"} (${formatBytes(stats.bytes)})?`);
  if (!ok) return;

  if (state.dl.active) cancelDownloads();
  try {
    try { await audioStoreClearAll(); } catch (_) {}
    if ("caches" in window) {
      await caches.delete(AUDIO_CACHE_NAME);
    }
    state.cachedTrackIds.clear();
    saveJson(STORAGE_KEYS.CACHED_TRACK_IDS, []);
    state.audioStats = { count: 0, bytes: 0, byUrl: new Map() };
    showToast("Descargas borradas");
    renderAllViews();
    updateFullPlayerUI();
    refreshStorageEstimate();
  } catch (err) {
    showToast("Error al borrar las descargas");
  }
}

/* ---- Interfaz de progreso (tarjeta en barra lateral, inicio y biblioteca) ---- */
let dlCards = [];
let dlUiRaf = 0;
let dlRowBarId = "";

function buildDownloadCards() {
  dlCards = [];
  document.querySelectorAll("[data-dl-card]").forEach((root) => {
    root.innerHTML = `
      <div class="dl-card-head">
        <div class="dl-card-titles">
          <div class="dl-card-title"></div>
          <div class="dl-card-sub"></div>
        </div>
        <div class="dl-card-actions">
          <button type="button" class="btn-link-sm dl-btn-retry hidden">Reintentar</button>
          <button type="button" class="btn-link-sm dl-btn-cancel hidden">Cancelar</button>
          <button type="button" class="btn-link-sm dl-btn-hide hidden">Ocultar</button>
        </div>
      </div>
      <div class="download-progress-track"><div class="download-progress-fill dl-fill-all"></div></div>
      <div class="dl-card-current hidden">
        <div class="download-progress-track dl-track-cur"><div class="download-progress-fill dl-fill-cur"></div></div>
        <div class="dl-card-current-text"></div>
      </div>`;
    const card = {
      root,
      title: root.querySelector(".dl-card-title"),
      sub: root.querySelector(".dl-card-sub"),
      fillAll: root.querySelector(".dl-fill-all"),
      current: root.querySelector(".dl-card-current"),
      fillCur: root.querySelector(".dl-fill-cur"),
      curText: root.querySelector(".dl-card-current-text"),
      btnRetry: root.querySelector(".dl-btn-retry"),
      btnCancel: root.querySelector(".dl-btn-cancel"),
      btnHide: root.querySelector(".dl-btn-hide")
    };
    card.btnRetry.addEventListener("click", () => retryFailedDownloads());
    card.btnCancel.addEventListener("click", () => cancelDownloads());
    card.btnHide.addEventListener("click", () => {
      state.dl.hidden = true;
      renderDownloadUI();
    });
    dlCards.push(card);
  });
}

function scheduleDownloadUI() {
  if (dlUiRaf) return;
  dlUiRaf = requestAnimationFrame(() => {
    dlUiRaf = 0;
    renderDownloadUI();
  });
}

function syncRowProgressBars() {
  const dl = state.dl;
  const activeId = dl.active ? dl.currentId : "";
  if (dlRowBarId && dlRowBarId !== activeId) {
    document.querySelectorAll(`.track-row[data-track-id="${cssEscape(dlRowBarId)}"] .track-dl-bar`).forEach((n) => n.remove());
  }
  dlRowBarId = activeId;
  if (!activeId) return;
  const pct = dl.currentTotal > 0 ? Math.min(100, (dl.currentLoaded / dl.currentTotal) * 100) : 0;
  document.querySelectorAll(`.track-row[data-track-id="${cssEscape(activeId)}"]`).forEach((row) => {
    let bar = row.querySelector(".track-dl-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "track-dl-bar";
      bar.innerHTML = '<div class="track-dl-fill"></div>';
      row.appendChild(bar);
    }
    bar.firstChild.style.width = `${pct}%`;
  });
}

function renderDownloadUI() {
  safeCall(() => {
    const dl = state.dl;
    const failedN = dl.failed.length;
    const finishedRecently = dl.finishedAt > 0 && Date.now() - dl.finishedAt < 4000;
    const showSummary = !dl.active && dl.finishedAt > 0 && !dl.hidden && (failedN > 0 || finishedRecently);
    const visible = dl.active || showSummary;

    const processed = dl.done + failedN;
    const curFrac = dl.active && dl.currentTotal > 0 ? Math.min(1, dl.currentLoaded / dl.currentTotal) : 0;
    const overallPct = dl.total > 0
      ? Math.min(100, ((processed + (dl.active ? curFrac : 0)) / dl.total) * 100)
      : 0;

    let title;
    let sub;
    if (dl.active) {
      if (dl.waitingOnline) title = "Esperando conexión…";
      else if (dl.retryAttempt > 0) title = `Reintentando (${dl.retryAttempt + 1}/${DL_MAX_ATTEMPTS})…`;
      else title = `Descargando · ${dl.label}`;
      const shown = Math.min(dl.total, processed + (dl.currentId ? 1 : 0));
      sub = `${shown} de ${dl.total}${dl.currentTitle ? " · " + dl.currentTitle : ""}`;
    } else if (failedN > 0) {
      title = `Terminó con ${failedN} ${failedN === 1 ? "fallo" : "fallos"}`;
      sub = `${dl.done} de ${dl.total} guardadas · ${dl.failed[0].reason}`;
    } else {
      title = "✓ Descarga completa";
      sub = `${dl.done} de ${dl.total} guardadas · ${formatBytes(dl.savedBytes)}`;
    }

    let curPct = 0;
    let curText = "";
    if (dl.active && dl.currentId) {
      curPct = dl.currentTotal > 0 ? Math.min(100, (dl.currentLoaded / dl.currentTotal) * 100) : 0;
      curText = dl.currentTotal > 0
        ? `${Math.round(curPct)}% · ${formatBytes(dl.currentLoaded)} de ${formatBytes(dl.currentTotal)}`
        : `${formatBytes(dl.currentLoaded)} descargados`;
    }

    for (const card of dlCards) {
      card.root.classList.toggle("hidden", !visible);
      if (!visible) continue;
      card.root.classList.toggle("has-errors", !dl.active && failedN > 0);
      card.title.textContent = title;
      card.sub.textContent = sub;
      card.fillAll.style.width = `${overallPct}%`;
      const showCur = dl.active && Boolean(dl.currentId);
      card.current.classList.toggle("hidden", !showCur);
      card.fillCur.style.width = `${curPct}%`;
      card.curText.textContent = curText;
      card.btnCancel.classList.toggle("hidden", !dl.active);
      card.btnRetry.classList.toggle("hidden", dl.active || failedN === 0);
      card.btnRetry.textContent = failedN > 0 ? `Reintentar (${failedN})` : "Reintentar";
      card.btnHide.classList.toggle("hidden", dl.active);
    }
    syncRowProgressBars();
  });
}

function setOfflineMode(enabled) {
  state.offlineMode = Boolean(enabled);
  saveJson(STORAGE_KEYS.OFFLINE_MODE, state.offlineMode);
  if (dom.toggleOfflineSidebar) dom.toggleOfflineSidebar.checked = state.offlineMode;
  if (dom.toggleOfflineMobile) dom.toggleOfflineMobile.checked = state.offlineMode;
  const label = state.offlineMode ? "Activo · Solo pistas locales" : "Desactivado · Streaming + local";
  if (dom.offlineStatusText) dom.offlineStatusText.textContent = label;
  if (dom.offlineStatusMobile) dom.offlineStatusMobile.textContent = label;
  showToast(state.offlineMode ? "Modo Offline activado" : "Modo Offline desactivado");
  renderAllViews();
  ensurePreload();
}

function isTrackPlayable(track) {
  if (!track) return false;
  if (!state.offlineMode) return true;
  return state.cachedTrackIds.has(track.id);
}

function buildCoverImageElement(coverUrl, titleText, frame) {
  const img = document.createElement("img");
  img.className = "cover-img";
  img.decoding = "async";
  img.alt = titleText;
  img.dataset.currentSrc = coverUrl;

  const markLoaded = () => {
    if (!frame) return;
    if (frame.dataset.activeCoverUrl !== coverUrl) return;
    frame.classList.remove("is-broken", "is-empty");
    frame.classList.add("has-valid-image");
    const validSrc = img.currentSrc || img.src;
    if (validSrc && !validSrc.startsWith("blob:") && !validSrc.startsWith("data:")) {
      cacheCoverIfPossible(validSrc);
    }
  };

  const markBroken = () => {
    if (!frame) return;
    if (frame.dataset.activeCoverUrl !== coverUrl) return;
    frame.classList.remove("has-valid-image");
    frame.classList.add("is-broken");
  };

  img.addEventListener("load", markLoaded);
  img.addEventListener("error", markBroken);

  img.referrerPolicy = "no-referrer";
  img.src = coverUrl;

  if (img.complete) {
    if (img.naturalWidth > 0) {
      markLoaded();
    } else {
      markBroken();
    }
  }

  return img;
}

function createCoverElement(track, extraClass = "") {
  const frame = document.createElement("div");
  frame.className = `cover-frame ${extraClass}`.trim();

  const fallback = document.createElement("div");
  fallback.className = "cover-fallback";
  fallback.textContent = getInitials(track ? track.titulo : "DM");
  frame.appendChild(fallback);

  syncCoverFrame(frame, track);
  return frame;
}

function resolveTrackCoverUrl(track) {
  if (!track) return "";
  const id = normalizeId(track.id);
  const edit = (id && state.edits && state.edits[id] && typeof state.edits[id] === "object")
    ? state.edits[id]
    : null;
  if (edit && typeof edit.urlPortada === "string") {
    return edit.urlPortada.trim() !== "" ? normalizeUrl(edit.urlPortada) : "";
  }
  if (state.portadasMap) {
    const r2Key = extractR2Key(track.urlAudio);
    const baseName = r2Key ? r2Key.split("/").pop() : "";
    const baseNoExt = baseName ? baseName.replace(/\.[^.]+$/, "") : "";
    const candidateKeys = [id, r2Key, baseName, baseNoExt].filter(Boolean);
    for (const k of candidateKeys) {
      if (Object.prototype.hasOwnProperty.call(state.portadasMap, k)) {
        const mapped = normalizeUrl(state.portadasMap[k]);
        if (mapped) return mapped;
      }
    }
  }
  return normalizeUrl(track.urlPortada || "");
}

function syncCoverFrame(frame, track) {
  if (!frame) return;
  let fallback = frame.querySelector(".cover-fallback");
  if (!fallback) {
    fallback = document.createElement("div");
    fallback.className = "cover-fallback";
    frame.appendChild(fallback);
  }

  const titleText = track && track.titulo ? track.titulo : "DM";
  fallback.textContent = getInitials(titleText);

  const coverUrl = resolveTrackCoverUrl(track);
  const prevUrl = frame.dataset.activeCoverUrl || "";
  const existingImgs = Array.from(frame.querySelectorAll("img.cover-img"));

  if (!coverUrl) {
    frame.dataset.activeCoverUrl = "";
    existingImgs.forEach((node) => {
      node.onload = null;
      node.onerror = null;
      node.removeAttribute("src");
      node.remove();
    });
    frame.classList.remove("has-valid-image", "is-broken");
    frame.classList.add("is-empty");
    return;
  }

  if (prevUrl === coverUrl && existingImgs.length === 1) {
    const currentImg = existingImgs[0];
    currentImg.alt = titleText;
    if (currentImg.complete && currentImg.naturalWidth > 0) {
      frame.classList.remove("is-broken", "is-empty");
      frame.classList.add("has-valid-image");
    } else if (currentImg.complete && currentImg.naturalWidth === 0) {
      frame.classList.remove("has-valid-image");
      frame.classList.add("is-broken");
    }
    return;
  }

  frame.dataset.activeCoverUrl = coverUrl;
  frame.classList.remove("is-empty", "is-broken", "has-valid-image");

  existingImgs.forEach((node) => {
    node.onload = null;
    node.onerror = null;
    node.removeAttribute("src");
    node.remove();
  });

  const freshImg = buildCoverImageElement(coverUrl, titleText, frame);
  frame.appendChild(freshImg);
  void frame.offsetWidth;
}

function applyAmbientColorFromCover(coverUrl) {
  const defaultPrimary = "147, 197, 253";
  const defaultSecondary = "56, 97, 156";

  if (!coverUrl) {
    document.documentElement.style.setProperty("--ambient-rgb", defaultPrimary);
    document.documentElement.style.setProperty("--ambient-secondary-rgb", defaultSecondary);
    return;
  }

  try {
    const probe = new Image();
    probe.crossOrigin = "anonymous";
    probe.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(probe, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let r = 0, g = 0, b = 0, count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const pr = data[i];
          const pg = data[i + 1];
          const pb = data[i + 2];
          const lum = 0.299 * pr + 0.587 * pg + 0.114 * pb;
          if (lum > 24 && lum < 235) {
            r += pr;
            g += pg;
            b += pb;
            count++;
          }
        }
        if (count > 0) {
          const ar = Math.min(220, Math.max(70, Math.round(r / count)));
          const ag = Math.min(220, Math.max(85, Math.round(g / count)));
          const ab = Math.min(240, Math.max(110, Math.round(b / count)));
          document.documentElement.style.setProperty("--ambient-rgb", `${ar}, ${ag}, ${ab}`);
          document.documentElement.style.setProperty(
            "--ambient-secondary-rgb",
            `${Math.round(ar * 0.55)}, ${Math.round(ag * 0.65)}, ${Math.round(ab * 0.85)}`
          );
        }
      } catch (_) {
        document.documentElement.style.setProperty("--ambient-rgb", defaultPrimary);
        document.documentElement.style.setProperty("--ambient-secondary-rgb", defaultSecondary);
      }
    };
    probe.onerror = () => {
      document.documentElement.style.setProperty("--ambient-rgb", defaultPrimary);
      document.documentElement.style.setProperty("--ambient-secondary-rgb", defaultSecondary);
    };
    probe.src = coverUrl;
  } catch (_) {
    document.documentElement.style.setProperty("--ambient-rgb", defaultPrimary);
    document.documentElement.style.setProperty("--ambient-secondary-rgb", defaultSecondary);
  }
}

function getTrackById(id) {
  const norm = normalizeId(id);
  return state.catalog.find((t) => t.id === norm) || null;
}

function getCurrentTrack() {
  if (state.currentIndex < 0 || state.currentIndex >= state.queue.length) return null;
  const id = state.queue[state.currentIndex];
  return getTrackById(id);
}

function isLiked(trackId) {
  const bucket = getActiveBucket();
  return bucket.likes.includes(normalizeId(trackId));
}

function toggleLike(trackId) {
  const id = normalizeId(trackId);
  if (!id) return;
  const bucket = getActiveBucket();
  const idx = bucket.likes.indexOf(id);
  if (idx >= 0) {
    bucket.likes.splice(idx, 1);
    showToast("Quitado de Me gusta");
  } else {
    bucket.likes.unshift(id);
    showToast("Añadido a Me gusta");
  }
  persistProfileData();
  updateLikeButtonsUI();
  if (state.activeView === "library") {
    renderLibraryView();
  }
}

function recordRecentTrack(trackId) {
  const id = normalizeId(trackId);
  if (!id) return;
  const bucket = getActiveBucket();
  bucket.recentIds = [id, ...bucket.recentIds.filter((item) => item !== id)].slice(0, 25);
  bucket.lastTrackId = id;
  persistProfileData();
  saveSessionState();
}

function buildShuffledQueue(trackIds, startTrackId = null) {
  const pool = [...trackIds];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  if (startTrackId) {
    const idx = pool.indexOf(startTrackId);
    if (idx > 0) {
      pool.splice(idx, 1);
      pool.unshift(startTrackId);
    } else if (idx === -1) {
      pool.unshift(startTrackId);
    }
  }
  return pool;
}

function startPlayback(trackIds, startIndex = 0, contextLabel = "Catálogo Principal", autoPlay = true) {
  const validIds = (trackIds || [])
    .map(normalizeId)
    .filter((id) => {
      const tr = getTrackById(id);
      return tr && isTrackPlayable(tr);
    });

  if (validIds.length === 0) {
    showToast(state.offlineMode ? "No hay pistas locales disponibles en esta selección" : "No hay pistas para reproducir");
    return;
  }

  state.hasUserInteractedWithPlayback = true;
  unlockAudioElements();
  state.originalQueue = [...validIds];
  state.contextLabel = contextLabel;

  const targetId = validIds[Math.max(0, Math.min(startIndex, validIds.length - 1))];
  if (state.shuffle) {
    state.queue = buildShuffledQueue(validIds, targetId);
    state.currentIndex = 0;
  } else {
    state.queue = [...validIds];
    state.currentIndex = Math.max(0, state.queue.indexOf(targetId));
  }

  loadTrackAtIndex(state.currentIndex, autoPlay, 0);
}

/* ===================== Reproducción confiable ===================== */

// Se prepara el segundo <audio> con un gesto del usuario para que el navegador (sobre todo iOS)
// permita luego cambiar de canción automáticamente aunque la app esté en segundo plano.
function unlockAudioElements() {
  // Gesto del usuario: buen momento para crear / reanudar el contexto de Web Audio.
  if (fxWanted()) ensureAudioFx();
  resumeAudioFx();
  // Un solo <audio> activo: ya no se usa el segundo elemento (daba problemas en segundo plano).
  state.audioUnlocked = true;
}

// Índice de la siguiente pista reproducible según cola, modo offline y repetición.
// Devuelve -1 si la cola terminó (repetición apagada) o no hay nada reproducible.
function findNextPlayableIndex(requireAvailable = false) {
  const len = state.queue.length;
  if (len === 0 || state.currentIndex < 0) return -1;
  for (let step = 1; step <= len; step++) {
    let idx = state.currentIndex + step;
    if (idx >= len) {
      if (state.repeatMode !== "all") break;
      idx -= len;
    }
    const tr = getTrackById(state.queue[idx]);
    if (!tr || !isTrackPlayable(tr)) continue;
    if (requireAvailable && !navigator.onLine && !state.cachedTrackIds.has(tr.id)) continue;
    return idx;
  }
  return -1;
}

function clearPreload() {
  state.preloadedTrackId = "";
  safeCall(() => {
    if (standbyEl.getAttribute("src")) {
      standbyEl.pause();
      standbyEl.removeAttribute("src");
      standbyEl.load();
    }
  });
}

// Mientras suena una pista, deja lista la URL local de la siguiente (si está descargada),
// para que el cambio de canción sea instantáneo y sin esperas en segundo plano.
async function prepareNextLocalUrl() {
  try {
    if (state.repeatMode === "one" || state.currentIndex < 0) return;
    const idx = findNextPlayableIndex();
    if (idx === -1 || idx === state.currentIndex) return;
    const track = getTrackById(state.queue[idx]);
    if (!track || !state.cachedTrackIds.has(track.id)) return;
    if (nextLocal.trackId === track.id && nextLocal.url) return;
    const url = await getLocalAudioUrl(track);
    if (!url) return;
    if (nextLocal.url) { try { URL.revokeObjectURL(nextLocal.url); } catch (_) {} }
    nextLocal.trackId = track.id;
    nextLocal.url = url;
  } catch (_) {}
}

// Carga la siguiente canción en el segundo <audio> para que el cambio sea casi instantáneo.
function ensurePreload() {
  // Precarga desactivada a propósito: se usa UN solo <audio> para que Android mantenga viva la
  // sesión multimedia (pantalla de bloqueo) al cambiar de canción con la app en segundo plano.
  clearPreload();
  prepareNextLocalUrl();
  return;
  // eslint-disable-next-line no-unreachable
  safeCall(() => {
    if (state.currentIndex < 0 || state.queue.length === 0) return;
    if (state.repeatMode === "one") {
      clearPreload();
      return;
    }
    const idx = findNextPlayableIndex();
    if (idx === -1 || idx === state.currentIndex) {
      clearPreload();
      return;
    }
    const nextId = state.queue[idx];
    const track = getTrackById(nextId);
    if (!track || !isTrackPlayable(track)) {
      clearPreload();
      return;
    }
    if (state.preloadedTrackId === nextId) return;
    if (state.preloadFailedId === nextId) return;
    if (!navigator.onLine && !state.cachedTrackIds.has(track.id)) return;
    const conn = navigator.connection;
    if (conn && conn.saveData) return;

    standbyEl.preload = "auto";
    standbyEl.src = track.urlAudio;
    standbyEl.load();
    state.preloadedTrackId = nextId;
  });
}

function updatePlayButtons() {
  const glyph = state.isPlaying ? "❚❚" : "▶";
  if (dom.miniBtnPlay) dom.miniBtnPlay.textContent = glyph;
  if (dom.fullBtnPlay) dom.fullBtnPlay.textContent = glyph;
}

// Único punto donde cambia "reproduciendo / en pausa": todo lo demás se entera desde aquí.
function setPlayingState(playing) {
  const changed = state.isPlaying !== playing;
  state.isPlaying = playing;
  if (playing && typeof window.__dmStartBackground === "function") safeCall(() => window.__dmStartBackground());
  updatePlayButtons();
  updateMediaSessionPlaybackState();
  if (playing) requestWakeLock();
  else releaseWakeLock();
  if (changed && !playing) saveSessionState();
}

// Compara la interfaz con el estado REAL del <audio> (por si se perdió algún evento).
function syncPlayingStateFromAudio() {
  const actuallyPlaying = Boolean(audioEl.getAttribute("src")) && !audioEl.paused && !audioEl.ended;
  if (state.isPlaying !== actuallyPlaying) setPlayingState(actuallyPlaying);
}

/* ===================== Audio avanzado: velocidad, temporizador y potenciador ===================== */

const SLEEP_FADE_SECONDS = 12;

const FX_TICK_MS = 200;

const audioFx = {
  ctx: null,
  created: false,
  failed: false,
  master: null,           // GainNode general (fundido del temporizador)
  chains: new Map(),      // <audio> -> MediaElementSource
  tickId: 0,
  corsOk: false,
  corsChecked: false,
  suspendedTicks: 0,
  suspendedWarned: false
};

function fxWanted() {
  return false; // potenciador eliminado
}

function clampRate(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.min(2, Math.max(0.5, n));
}

function formatRate(r) {
  return `${String(Math.round(r * 100) / 100)}×`;
}

function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function dbToLinear(db) {
  return Math.pow(10, db / 20);
}

/* ---- Preferencias aplicadas a los dos <audio> ---- */

// Si el potenciador está activo, el audio se pide con CORS (R2 ya lo permite para las descargas).
// Es obligatorio ANTES de enrutar el <audio> por Web Audio; si no, el navegador lo deja mudo.
function applyCorsPolicy() {
  const need = fxWanted() || audioFx.created;
  [audioEl, standbyEl].forEach((el) => {
    safeCall(() => {
      if (need) {
        if (el.crossOrigin !== "anonymous") el.crossOrigin = "anonymous";
      } else if (el.hasAttribute("crossorigin")) {
        el.removeAttribute("crossorigin");
      }
    });
  });
}

function applyPlaybackRate() {
  const r = state.playbackRate;
  [audioEl, standbyEl].forEach((el) => {
    safeCall(() => {
      el.defaultPlaybackRate = r;   // al cambiar de pista el navegador vuelve a este valor
      el.playbackRate = r;
      if ("preservesPitch" in el) el.preservesPitch = true;
      if ("webkitPreservesPitch" in el) el.webkitPreservesPitch = true;
    });
  });
  updateMediaSessionPosition();
}

function applyAudioPrefsToElements() {
  applyCorsPolicy();
  applyPlaybackRate();
}

function setPlaybackRate(rate) {
  return; // velocidad eliminada
  state.playbackRate = clampRate(rate);
  saveJson(STORAGE_KEYS.PLAYBACK_RATE, state.playbackRate);
  applyPlaybackRate();
  updateAudioPill();
  renderAudioSettings();
  showToast(`Velocidad ${formatRate(state.playbackRate)}`);
}

/* ---- Web Audio: ganancia por pista + limitador ---- */

function buildFxChain(ctx, el, destination) {
  const src = ctx.createMediaElementSource(el);
  src.connect(destination);
  return src;
}

function ensureAudioFx() {
  if (audioFx.created) return true;
  if (audioFx.failed || !fxWanted()) return false;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) {
    audioFx.failed = true;
    return false;
  }
  try {
    const ctx = new Ctx({ latencyHint: "playback" });

    // Limitador: evita saturación cuando se sube una pista que suena muy bajo.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;

    const preamp = ctx.createGain();
    preamp.gain.value = dbToLinear(state.boostDb);
    preamp.connect(limiter);

    const master = ctx.createGain();
    master.gain.value = state.sleep.fadeFactor;
    limiter.connect(master);
    master.connect(ctx.destination);

    audioFx.ctx = ctx;
    audioFx.master = master;
    audioFx.preamp = preamp;
    audioFx.created = true;

    // Cada <audio> se enruta por su propia cadena; así sigue el cambio sin silencio entre canciones.
    [audioEl, standbyEl].forEach((el) => {
      try {
        audioFx.chains.set(el, buildFxChain(ctx, el, preamp));
      } catch (_) {}
    });

    applyCorsPolicy();
    // El volumen del <audio> se queda en 1: el fundido se hace con el GainNode general.
    [audioEl, standbyEl].forEach((el) => safeCall(() => { el.volume = 1; }));

    audioFx.tickId = setInterval(fxTick, FX_TICK_MS);
    ctx.addEventListener("statechange", () => {
      if (ctx.state === "running") {
        audioFx.suspendedTicks = 0;
        audioFx.suspendedWarned = false;
      }
    });
    resumeAudioFx();
    return true;
  } catch (_) {
    audioFx.failed = true;
    return false;
  }
}

function resumeAudioFx() {
  const ctx = audioFx.ctx;
  if (!ctx || ctx.state === "running") return;
  try {
    const p = ctx.resume();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch (_) {}
}

function fxTick() {
  const fx = audioFx;
  if (!fx.created) return;
  const active = audioEl;

  // Vigilancia: si el navegador suspendió el contexto mientras suena, se intenta reanudar.
  if (fx.ctx.state !== "running") {
    if (!active.paused && !active.ended) {
      resumeAudioFx();
      fx.suspendedTicks += 1;
      if (fx.suspendedTicks === 15 && !fx.suspendedWarned) {
        fx.suspendedWarned = true;
        showToast("Toca la pantalla para activar el audio");
      }
    }
    return;
  }
}

// Si R2 respondiera sin CORS el <audio> fallaría; se detecta y se apaga la función sola.
function maybeCheckCorsFailure() {
  if (!fxWanted() || !audioEl.crossOrigin || audioFx.corsOk || audioFx.corsChecked) return;
  if (!navigator.onLine) return;
  const url = audioEl.currentSrc || audioEl.getAttribute("src") || "";
  if (!url || url.startsWith("data:") || url.startsWith("blob:")) return;
  audioFx.corsChecked = true;
  (async () => {
    let corsFails = false;
    try {
      await fetch(url, { method: "HEAD", mode: "cors", cache: "no-store" });
    } catch (_) {
      corsFails = true;
    }
    if (!corsFails) {
      audioFx.corsChecked = false;
      return;
    }
    let reachable = false;
    try {
      await fetch(url, { method: "HEAD", mode: "no-cors", cache: "no-store" });
      reachable = true;
    } catch (_) {}
    if (!reachable) {
      audioFx.corsChecked = false;
      return;
    }
    saveJson(STORAGE_KEYS.BOOST, 0);
    saveSessionState();
    showToast("R2 no permite CORS: se desactiva el potenciador y se reinicia la app");
    setTimeout(() => location.reload(), 1800);
  })();
}

function reloadCurrentForFx() {
  const cur = getCurrentTrack();
  if (!cur || !audioEl.getAttribute("src")) return;
  const pos = Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0;
  const wasPlaying = !audioEl.paused;
  clearPreload();
  loadTrackAtIndex(state.currentIndex, wasPlaying, pos, { noSwap: true, isRetry: true });
}

// Una vez que un <audio> pasa por Web Audio no puede volver atrás sin recargar la página.
// Al apagar todo, se reinicia para que la música suene exactamente como antes (sin ningún procesado).
function restartToRestoreNativeAudio() {
  saveSessionState();
  showToast("Restaurando el audio original · reiniciando…");
  setTimeout(() => location.reload(), 1200);
}

function applyBoost() {
  if (!audioFx.created || !audioFx.preamp) return;
  const t = audioFx.ctx.currentTime;
  const lin = dbToLinear(state.boostDb);
  try {
    audioFx.preamp.gain.cancelScheduledValues(t);
    audioFx.preamp.gain.setTargetAtTime(lin, t, 0.05);
  } catch (_) {
    audioFx.preamp.gain.value = lin;
  }
}

function setBoost(db) {
  return; // potenciador eliminado
  const v = Math.max(0, Math.min(12, Number(db) || 0));
  if (v === state.boostDb) return;
  const previous = state.boostDb;
  state.boostDb = v;
  saveJson(STORAGE_KEYS.BOOST, v);

  if (v > 0) {
    if (!audioFx.created) {
      applyCorsPolicy();
      if (!ensureAudioFx()) {
        state.boostDb = previous;
        saveJson(STORAGE_KEYS.BOOST, previous);
        showToast("Tu navegador no admite el potenciador de volumen");
        renderAudioSettings();
        return;
      }
      reloadCurrentForFx();
    } else {
      applyBoost();
    }
    showToast(`Volumen potenciado +${v} dB`);
  } else if (audioFx.created) {
    restartToRestoreNativeAudio();
    return;
  } else {
    applyBoost();
    showToast("Potenciador desactivado");
  }
  renderAudioSettings();
}

/* ---- Temporizador de apagado ---- */

function setFadeFactor(f) {
  const factor = Math.max(0, Math.min(1, f));
  state.sleep.fadeFactor = factor;
  if (audioFx.created && audioFx.master) {
    try {
      audioFx.master.gain.setTargetAtTime(factor, audioFx.ctx.currentTime, 0.08);
    } catch (_) {
      audioFx.master.gain.value = factor;
    }
  } else {
    // Sin Web Audio se usa el volumen del <audio> (en iPhone no se puede cambiar: ahí el corte es directo).
    [audioEl, standbyEl].forEach((el) => safeCall(() => { el.volume = factor; }));
  }
}

function clearSleepTimer(restoreVolume = true) {
  const s = state.sleep;
  if (s.timerId) clearInterval(s.timerId);
  s.timerId = 0;
  s.mode = "off";
  s.endAt = 0;
  s.minutes = 0;
  if (restoreVolume) setFadeFactor(1);
}

function setSleepTimer(option) {
  clearSleepTimer(true);
  const s = state.sleep;
  if (option === "track") {
    s.mode = "track";
    showToast("Se detendrá al terminar la canción");
  } else if (option !== "off" && Number(option) > 0) {
    const minutes = Number(option);
    s.mode = "time";
    s.minutes = minutes;
    s.endAt = Date.now() + minutes * 60000;
    s.timerId = setInterval(sleepTick, 250);
    showToast(`Se detendrá en ${minutes} min`);
  } else {
    showToast("Temporizador desactivado");
  }
  updateAudioPill();
  renderAudioSettings();
}

function sleepTick() {
  const s = state.sleep;
  if (s.mode !== "time") return;
  const left = s.endAt - Date.now();
  if (left <= 0) {
    sleepFinish();
    return;
  }
  const fadeMs = SLEEP_FADE_SECONDS * 1000;
  if (left < fadeMs) {
    const x = left / fadeMs;
    setFadeFactor(x * x); // fundido suave durante los últimos segundos
  }
  updateAudioPill();
  renderAudioSettings();
}

function sleepFinish() {
  const wasPlaying = !audioEl.paused;
  clearSleepTimer(false);
  pauseCurrent();
  saveSessionState();
  setTimeout(() => setFadeFactor(1), 500); // volumen listo para la próxima vez que se reproduzca
  showToast(wasPlaying ? "Temporizador: música detenida" : "Temporizador finalizado");
  updateAudioPill();
  renderAudioSettings();
}

// Modo "al terminar la canción": se llama cuando una pista acaba sola.
function sleepStopAtTrackEnd() {
  state.wantPlay = false;
  clearSleepTimer(true);
  audioEl.pause();
  safeCall(() => { audioEl.currentTime = 0; });
  setPlayingState(false);
  updateProgressUI();
  updateMediaSessionPosition();
  saveSessionState();
  showToast("Temporizador: música detenida");
  updateAudioPill();
  renderAudioSettings();
}

/* ---- Interfaz de los ajustes de audio ---- */

function updateAudioPill() {
  safeCall(() => {
    const btn = dom.fullBtnAudio;
    if (!btn) return;
    const s = state.sleep;
    const parts = ["☾ Temporizador"];
    if (s.mode === "time") parts.push(`☾ ${formatCountdown(s.endAt - Date.now())}`);
    else if (s.mode === "track") parts.push("☾ Fin de pista");
    btn.textContent = parts.join(" · ");
    btn.classList.toggle("active", s.mode !== "off");
  });
}

function renderAudioSettings() {
  safeCall(() => {
    const modal = dom.modalAudio;
    if (!modal || modal.classList.contains("hidden")) return;
    const s = state.sleep;

    modal.querySelectorAll("#audio-rate-chips [data-rate]").forEach((b) => {
      b.classList.toggle("active", Math.abs(Number(b.dataset.rate) - state.playbackRate) < 0.001);
    });

    modal.querySelectorAll("#audio-sleep-chips [data-sleep]").forEach((b) => {
      const v = b.dataset.sleep;
      const active =
        (v === "off" && s.mode === "off") ||
        (v === "track" && s.mode === "track") ||
        (s.mode === "time" && Number(v) === s.minutes);
      b.classList.toggle("active", active);
    });

    modal.querySelectorAll("#audio-boost-chips [data-boost]").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.boost) === state.boostDb);
    });

    const status = document.getElementById("audio-sleep-status");
    if (status) {
      if (s.mode === "time") status.textContent = `Se detendrá en ${formatCountdown(s.endAt - Date.now())}`;
      else if (s.mode === "track") status.textContent = "Se detendrá al terminar la canción actual";
      else status.textContent = "Desactivado";
    }
  });
}

function openAudioSettings() {
  safeCall(() => {
    if (!dom.modalAudio) return;
    dom.modalAudio.classList.remove("hidden");
    renderAudioSettings();
  });
}

function closeAudioSettings() {
  safeCall(() => {
    if (dom.modalAudio) dom.modalAudio.classList.add("hidden");
  });
}

/* ===================== Gestos (deslizar para saltar, arrastrar el reproductor) ===================== */

let gestureClickGuardUntil = 0;

// Detecta arrastres con el dedo o el ratón. Decide el eje al moverse ~8 px y avisa con onStart/onMove/onEnd.
function attachGesture(el, handlers) {
  if (!el) return;
  let tracking = false;
  let dragging = false;
  let axis = "";
  let pid = null;
  let sx = 0;
  let sy = 0;
  let lastX = 0;
  let lastY = 0;
  let lastT = 0;
  let vx = 0;
  let vy = 0;

  el.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (handlers.ignore && e.target && e.target.closest && e.target.closest(handlers.ignore)) return;
    tracking = true;
    dragging = false;
    axis = "";
    pid = e.pointerId;
    sx = lastX = e.clientX;
    sy = lastY = e.clientY;
    lastT = performance.now();
    vx = 0;
    vy = 0;
  });

  el.addEventListener("pointermove", (e) => {
    if (!tracking || e.pointerId !== pid) return;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    if (!axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      const ax = Math.abs(dx) > Math.abs(dy) * 1.15 ? "x" : "y";
      const allowed = handlers.axes ? handlers.axes(ax, dx, dy) : true;
      if (!allowed) {
        tracking = false;
        return;
      }
      axis = ax;
      dragging = true;
      try { el.setPointerCapture(pid); } catch (_) {}
      if (handlers.onStart) handlers.onStart(axis, dx, dy);
    }
    const now = performance.now();
    const dt = now - lastT;
    if (dt > 0) {
      vx = ((e.clientX - lastX) / dt) * 0.8 + vx * 0.2;
      vy = ((e.clientY - lastY) / dt) * 0.8 + vy * 0.2;
    }
    lastX = e.clientX;
    lastY = e.clientY;
    lastT = now;
    if (handlers.onMove) handlers.onMove(axis, dx, dy);
  });

  function finish(e, cancelled) {
    if (!tracking || e.pointerId !== pid) return;
    const wasDragging = dragging;
    const usedAxis = axis;
    tracking = false;
    dragging = false;
    try { el.releasePointerCapture(pid); } catch (_) {}
    if (!wasDragging) return;
    gestureClickGuardUntil = performance.now() + 350; // el "click" que sigue a un arrastre se ignora
    if (cancelled) {
      if (handlers.onCancel) handlers.onCancel(usedAxis);
    } else if (handlers.onEnd) {
      handlers.onEnd(usedAxis, e.clientX - sx, e.clientY - sy, vx, vy);
    }
  }

  el.addEventListener("pointerup", (e) => finish(e, false));
  el.addEventListener("pointercancel", (e) => finish(e, true));
  el.addEventListener("click", (e) => {
    if (performance.now() < gestureClickGuardUntil) {
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);
}

// Izquierda = siguiente, derecha = anterior. El elemento se desliza, cambia la pista y entra por el otro lado.
function finishSwipeSkip(el, dx, vx) {
  const commit = Math.abs(dx) > 70 || (Math.abs(vx) > 0.6 && Math.abs(dx) > 25);
  if (!commit || state.queue.length === 0) {
    el.style.transition = "transform 200ms cubic-bezier(.2,.8,.2,1), opacity 200ms ease";
    el.style.transform = "";
    el.style.opacity = "";
    return;
  }
  const toNext = dx < 0;
  el.style.transition = "transform 150ms ease, opacity 150ms ease";
  el.style.transform = `translateX(${toNext ? -90 : 90}px)`;
  el.style.opacity = "0";
  setTimeout(() => {
    if (toNext) playNextTrack(false);
    else playPrevTrack(true);
    el.style.transition = "none";
    el.style.transform = `translateX(${toNext ? 60 : -60}px)`;
    void el.offsetWidth;
    el.style.transition = "transform 240ms cubic-bezier(.2,.8,.2,1), opacity 240ms ease";
    el.style.transform = "";
    el.style.opacity = "";
  }, 150);
}

function dragSwipeVisual(el, dx) {
  el.style.transition = "none";
  el.style.transform = `translateX(${dx}px)`;
  el.style.opacity = String(Math.max(0.25, 1 - Math.abs(dx) / 280));
}

// Reproductor completo que sigue al dedo al abrirlo (desde el mini) o cerrarlo (hacia abajo).
function sheetFollow(dyPx) {
  const fp = dom.fullPlayer;
  if (!fp) return;
  fp.style.transition = "none";
  fp.style.transform = `translateY(${Math.max(0, dyPx)}px)`;
}

function sheetSettle(open, afterClosed) {
  const fp = dom.fullPlayer;
  if (!fp) return;
  fp.style.transition = "transform 260ms cubic-bezier(.2,.8,.2,1)";
  fp.style.transform = open ? "translateY(0)" : "translateY(100%)";
  setTimeout(() => {
    fp.style.transition = "";
    fp.style.transform = "";
    if (!open && afterClosed) afterClosed();
  }, 270);
}

function setupMiniPlayerGestures() {
  const mini = dom.miniPlayer;
  if (!mini) return;
  const row = mini.querySelector(".mini-track-trigger");
  let sheetReady = false;

  attachGesture(mini, {
    ignore: ".mini-player-controls",
    axes: (ax, dx, dy) => (ax === "x" ? state.queue.length > 0 : dy < 0 && Boolean(getCurrentTrack())),
    onStart(axis) {
      if (axis !== "y") return;
      renderPlayerChrome();
      renderQueueList();
      updateProgressUI();
      sheetFollow(window.innerHeight);
      dom.fullPlayer.classList.remove("hidden");
      sheetReady = true;
    },
    onMove(axis, dx, dy) {
      if (axis === "x" && row) dragSwipeVisual(row, dx);
      else if (axis === "y" && sheetReady) sheetFollow(window.innerHeight + dy);
    },
    onEnd(axis, dx, dy, vx, vy) {
      if (axis === "x" && row) {
        finishSwipeSkip(row, dx, vx);
      } else if (axis === "y" && sheetReady) {
        sheetReady = false;
        const open = -dy > 90 || vy < -0.5;
        sheetSettle(open, () => dom.fullPlayer.classList.add("hidden"));
      }
    },
    onCancel(axis) {
      if (axis === "x" && row) {
        finishSwipeSkip(row, 0, 0);
      } else if (axis === "y" && sheetReady) {
        sheetReady = false;
        sheetSettle(false, () => dom.fullPlayer.classList.add("hidden"));
      }
    }
  });
}

function setupFullPlayerGestures() {
  const fp = dom.fullPlayer;
  if (!fp) return;
  const closeDrag = {
    ignore: "button",
    axes: (ax, dx, dy) => ax === "y" && dy > 0,
    onMove: (axis, dx, dy) => sheetFollow(dy),
    onEnd: (axis, dx, dy, vx, vy) => {
      sheetSettle(!(dy > 110 || vy > 0.6), closeFullPlayer);
    },
    onCancel: () => sheetSettle(true)
  };
  attachGesture(fp.querySelector(".full-grabber"), closeDrag);
  attachGesture(fp.querySelector(".full-top-bar"), closeDrag);

  // Sobre la carátula: deslizar a los lados salta de canción; hacia abajo minimiza.
  const artWrap = fp.querySelector(".full-artwork-wrap");
  const cover = artWrap ? artWrap.querySelector(".full-cover") : null;
  attachGesture(artWrap, {
    axes: (ax, dx, dy) => (ax === "x" ? state.queue.length > 0 : dy > 0),
    onMove(axis, dx, dy) {
      if (axis === "x" && cover) dragSwipeVisual(cover, dx);
      else if (axis === "y") sheetFollow(dy);
    },
    onEnd(axis, dx, dy, vx, vy) {
      if (axis === "x" && cover) finishSwipeSkip(cover, dx, vx);
      else if (axis === "y") sheetSettle(!(dy > 110 || vy > 0.6), closeFullPlayer);
    },
    onCancel(axis) {
      if (axis === "x" && cover) finishSwipeSkip(cover, 0, 0);
      else if (axis === "y") sheetSettle(true);
    }
  });
}

function bindAdvancedAudioUI() {
  safeCall(() => {
    bindById("full-btn-audio", "click", () => openAudioSettings());
    bindById("btn-close-audio-modal", "click", () => closeAudioSettings());

    const rateBox = document.getElementById("audio-rate-chips");
    if (rateBox) {
      rateBox.addEventListener("click", (e) => {
        const b = e.target.closest ? e.target.closest("[data-rate]") : null;
        if (b) setPlaybackRate(Number(b.dataset.rate));
      });
    }

    const sleepBox = document.getElementById("audio-sleep-chips");
    if (sleepBox) {
      sleepBox.addEventListener("click", (e) => {
        const b = e.target.closest ? e.target.closest("[data-sleep]") : null;
        if (b) setSleepTimer(b.dataset.sleep);
      });
    }

    const boostBox = document.getElementById("audio-boost-chips");
    if (boostBox) {
      boostBox.addEventListener("click", (e) => {
        const b = e.target.closest ? e.target.closest("[data-boost]") : null;
        if (b) setBoost(Number(b.dataset.boost));
      });
    }

    // Cualquier toque reanuda el contexto de audio si el navegador lo había suspendido.
    document.addEventListener("pointerup", () => resumeAudioFx(), { passive: true });

    setupMiniPlayerGestures();
    setupFullPlayerGestures();
    updateAudioPill();
  });
}

/* ---- Wake Lock (mantener la pantalla encendida mientras suena música) ---- */
async function requestWakeLock() {
  if (!state.keepAwake || !state.isPlaying || document.hidden) return;
  if (!("wakeLock" in navigator) || state.wakeLock || state.wakeLockPending) return;
  state.wakeLockPending = true;
  try {
    const sentinel = await navigator.wakeLock.request("screen");
    if (!state.isPlaying || !state.keepAwake) {
      sentinel.release().catch(() => {});
    } else {
      state.wakeLock = sentinel;
      sentinel.addEventListener("release", () => {
        if (state.wakeLock === sentinel) state.wakeLock = null;
      });
    }
  } catch (_) {
    // Batería baja, ahorro de energía o permiso denegado: se ignora.
  } finally {
    state.wakeLockPending = false;
  }
}

function releaseWakeLock() {
  const sentinel = state.wakeLock;
  state.wakeLock = null;
  if (sentinel) sentinel.release().catch(() => {});
}

function toggleKeepAwake() {
  state.keepAwake = !state.keepAwake;
  saveJson(STORAGE_KEYS.KEEP_AWAKE, state.keepAwake);
  if (state.keepAwake) requestWakeLock();
  else releaseWakeLock();
  updateAwakeButton();
  showToast(state.keepAwake ? "La pantalla seguirá encendida al reproducir" : "La pantalla se apagará sola");
}

function updateAwakeButton() {
  safeCall(() => {
    const btn = dom.fullBtnAwake;
    if (!btn) return;
    if (!("wakeLock" in navigator)) {
      btn.classList.add("hidden");
      return;
    }
    btn.classList.toggle("active", state.keepAwake);
    btn.textContent = state.keepAwake ? "☀ Pantalla encendida" : "☀ Pantalla normal";
  });
}

/* ---- Errores de reproducción ---- */
function handleActiveAudioError() {
  const err = audioEl.error;
  const code = err ? err.code : 0;
  if (code === 1) return; // MEDIA_ERR_ABORTED: lo provocamos nosotros al cambiar de pista
  maybeCheckCorsFailure();

  setPlayingState(false);
  const cur = getCurrentTrack();
  if (!cur) return;
  const pos = Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0;

  // Un solo reintento si se cortó la red a mitad de canción.
  if (navigator.onLine && state.retriedTrackId !== cur.id && (code === 2 || pos > 1)) {
    state.retriedTrackId = cur.id;
    showToast("Reintentando…");
    loadTrackAtIndex(state.currentIndex, true, pos, { isRetry: true, noSwap: true });
    return;
  }

  state.consecutiveErrors += 1;
  if (state.consecutiveErrors > MAX_CONSECUTIVE_ERRORS) {
    state.consecutiveErrors = 0;
    showToast("Fallaron varias pistas seguidas · Revisa tu conexión");
    return;
  }

  const nextIdx = findNextPlayableIndex(true);
  if (nextIdx !== -1 && nextIdx !== state.currentIndex) {
    showToast(`No se pudo reproducir "${cur.titulo}" · Saltando a la siguiente`);
    loadTrackAtIndex(nextIdx, true, 0);
  } else if (!navigator.onLine || state.offlineMode) {
    showToast("Sin conexión o pista no disponible offline");
  } else {
    showToast(`Error al reproducir "${cur.titulo}"`);
  }
}

// Un fallo al precargar NO debe tocar la canción que está sonando.
function handleStandbyAudioError(el) {
  const src = String(el.getAttribute("src") || "");
  if (!src || src.startsWith("data:")) return;
  state.preloadFailedId = state.preloadedTrackId;
  state.preloadedTrackId = "";
  el.removeAttribute("src");
  el.load();
}

/* ---- Carga y cambio de pista ---- */
// Streaming directo: las pistas NO descargadas se piden con ?dm_stream=1 y el service worker las deja
// pasar sin intervenir (en segundo plano el SW se duerme/despierta y cortaba el audio en trocitos).
// Las descargadas usan la URL original para que el SW las sirva desde IndexedDB.
function playbackSrc(track) {
  const url = track.urlAudio;
  if (!/^https?:\/\//i.test(url)) return url;
  if (state.cachedTrackIds.has(track.id)) return url;
  return url + (url.includes("?") ? "&" : "?") + "dm_stream=1";
}

// Pistas descargadas: se reproducen desde un Blob local (blob: URL) SIN pasar por el service worker.
// El Blob se lee de IndexedDB como referencia (no se carga entero en RAM); no hay red ni SW dormido.
let currentBlobUrl = "";
const nextLocal = { trackId: "", url: "" };
async function getLocalAudioUrl(track) {
  try {
    const rec = await audioDbTx("readonly", (st) => st.get(track.urlAudio));
    if (!rec || !rec.blob || !rec.blob.size) return "";
    let blob = rec.blob;
    if (!/^audio\//i.test(blob.type || "")) {
      const t = rec.type && /^audio\//i.test(rec.type) ? rec.type : "audio/mpeg";
      blob = blob.slice(0, blob.size, t);
    }
    return URL.createObjectURL(blob);
  } catch (_) {
    return "";
  }
}
function swapBlobUrl(next) {
  const old = currentBlobUrl;
  currentBlobUrl = next || "";
  if (old && old !== currentBlobUrl) setTimeout(() => { try { URL.revokeObjectURL(old); } catch (_) {} }, 3000);
}

async function loadTrackAtIndex(index, autoPlay = true, resumeSeconds = 0, options = {}) {
  if (index < 0 || index >= state.queue.length) return;
  const trackId = state.queue[index];
  const track = getTrackById(trackId);
  if (!track) return;

  if (!isTrackPlayable(track)) {
    const nextPlayableIdx = state.queue.findIndex((qid, qIdx) => {
      if (qIdx <= index) return false;
      const candidate = getTrackById(qid);
      return candidate && isTrackPlayable(candidate);
    });
    if (nextPlayableIdx !== -1) {
      loadTrackAtIndex(nextPlayableIdx, autoPlay, 0);
      return;
    }
    showToast("Pista no disponible en Modo Offline");
    return;
  }

  // Un token por carga: si el usuario salta varias veces seguidas, solo gana la última.
  const token = ++state.loadToken;

  // Si la pista ya está precargada en el segundo <audio>, se intercambian los dos elementos.
  const canSwap =
    !options.noSwap &&
    autoPlay &&
    !(resumeSeconds > 0) &&
    state.preloadedTrackId === track.id &&
    Boolean(standbyEl.getAttribute("src"));

  // Sin esperas asíncronas si la pista ya está registrada como descargada: en segundo plano
  // cualquier demora antes de play() puede hacer que Android corte la sesión multimedia.
  if (state.offlineMode && !canSwap && !state.cachedTrackIds.has(track.id)) {
    let available = false;
    try {
      available = await hasStoredAudio(track.urlAudio);
    } catch (_) {}
    if (token !== state.loadToken) return;
    if (!available) {
      showToast("Esta pista no está guardada sin conexión");
      return;
    }
  }
  if (autoPlay) { state.wantPlay = true; watchdogFails = 0; }

  // Sin esperas: solo se usa la URL local si ya se preparó mientras sonaba la pista anterior.
  let localUrl = "";
  if (!canSwap && nextLocal.trackId === track.id && nextLocal.url) {
    localUrl = nextLocal.url;
    nextLocal.trackId = "";
    nextLocal.url = "";
  }

  state.switching = true;
  try {
    state.currentIndex = index;
    state.preloadChecked = false;
    state.preloadFailedId = "";
    if (!options.isRetry) state.retriedTrackId = "";
    recordRecentTrack(track.id);

    let retiring = null;
    if (canSwap) {
      retiring = audioEl;
      audioEl = standbyEl;
      standbyEl = retiring;
      state.preloadedTrackId = "";
      state.loadedTrackId = track.id;
      safeCall(() => { audioEl.currentTime = 0; });
    } else {
      // Sin pause(): cambiar el src ya detiene la pista anterior y así Android no cierra la sesión.
      audioEl.src = localUrl || playbackSrc(track);
      swapBlobUrl(localUrl);
      state.loadedTrackId = track.id;
      audioEl.load();

      if (resumeSeconds > 0) {
        const el = audioEl;
        el.addEventListener("loadedmetadata", function onMetaOnce() {
          el.removeEventListener("loadedmetadata", onMetaOnce);
          if (Number.isFinite(el.duration) && resumeSeconds < el.duration) {
            el.currentTime = resumeSeconds;
          }
        });
      }
    }

    // Se arranca el audio lo antes posible; la interfaz se actualiza mientras tanto.
    let playPromise = null;
    if (autoPlay) {
      try {
        playPromise = audioEl.play();
      } catch (err) {
        playPromise = Promise.reject(err);
      }
    }

    if (retiring) {
      safeCall(() => {
        retiring.pause();
        retiring.removeAttribute("src");
        retiring.load();
      });
    }

    applyAmbientColorFromCover(resolveTrackCoverUrl(track));
    renderPlayerChrome();
    renderQueueList();
    renderTrackListsHighlight();
    updateMediaSessionMetadata(track);

    // Precarga solo la portada de la siguiente pista
    const nextTrackForCover = getTrackById(state.queue[index + 1]);
    const nextCoverUrl = nextTrackForCover ? resolveTrackCoverUrl(nextTrackForCover) : "";
    if (nextCoverUrl) {
      const pre = new Image();
      pre.referrerPolicy = "no-referrer";
      pre.src = nextCoverUrl;
    }

    if (playPromise) {
      try {
        await playPromise;
        if (token === state.loadToken) setPlayingState(true);
      } catch (err) {
        if (token !== state.loadToken) return;
        const name = err && err.name;
        if (name === "NotAllowedError") {
          if (retiring) {
            // El navegador no dejó arrancar el elemento intercambiado: se carga de forma normal.
            return await loadTrackAtIndex(index, autoPlay, resumeSeconds, { ...options, noSwap: true });
          }
          setPlayingState(false);
          showToast("Toca ▶ para reanudar la reproducción");
        } else if (name === "AbortError") {
          syncPlayingStateFromAudio();
        } else {
          // Fallo de la fuente: el evento "error" del <audio> decide si reintenta o salta.
          setPlayingState(false);
        }
      }
    } else {
      setPlayingState(false);
    }

    updateMediaSessionPlaybackState();
    saveSessionState();

    if (retiring) {
      setTimeout(() => {
        if (token === state.loadToken) ensurePreload();
      }, 800);
    }
  } finally {
    if (token === state.loadToken) state.switching = false;
  }
}

async function togglePlayPause() {
  state.hasUserInteractedWithPlayback = true;
  unlockAudioElements();
  const current = getCurrentTrack();
  if (!current) {
    if (state.catalog.length > 0) {
      startPlayback(state.catalog.map((t) => t.id), 0, "Catálogo Principal", true);
    }
    return;
  }

  if (audioEl.paused) {
    state.wantPlay = true;
    watchdogFails = 0;
    const needsReload = state.loadedTrackId !== current.id || !audioEl.getAttribute("src") || Boolean(audioEl.error);
    if (needsReload) {
      const resumeAt = audioEl.error && Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0;
      await loadTrackAtIndex(state.currentIndex, true, resumeAt);
      return;
    }
    try {
      await audioEl.play();
      setPlayingState(true);
    } catch (err) {
      if (err && err.name === "NotAllowedError") {
        showToast("Toca de nuevo para iniciar reproducción");
      }
      syncPlayingStateFromAudio();
    }
  } else {
    state.wantPlay = false;
    audioEl.pause();
    setPlayingState(false);
  }
  saveSessionState();
}

// Para los botones del sistema (pantalla de bloqueo, auriculares): nunca "alternan", siempre hacen lo pedido.
function playCurrent() {
  if (audioEl.paused) return togglePlayPause();
}

function pauseCurrent() {
  state.wantPlay = false;
  if (!audioEl.paused) {
    audioEl.pause();
    setPlayingState(false);
  }
}

function restartCurrentTrack() {
  safeCall(() => { audioEl.currentTime = 0; });
  const p = audioEl.play();
  if (p && typeof p.catch === "function") p.catch(() => {});
}

function stopAtEndOfQueue() {
  state.wantPlay = false;
  audioEl.pause();
  safeCall(() => { audioEl.currentTime = 0; });
  setPlayingState(false);
  updateProgressUI();
  updateMediaSessionPosition();
  showToast("Fin de la cola");
}

function playNextTrack(fromEnded = false) {
  if (state.queue.length === 0) return;

  // Temporizador "al terminar la canción".
  if (fromEnded && state.sleep.mode === "track") {
    sleepStopAtTrackEnd();
    return;
  }

  if (fromEnded && state.repeatMode === "one") {
    restartCurrentTrack();
    return;
  }

  const nextIdx = findNextPlayableIndex();
  if (nextIdx !== -1) {
    if (nextIdx === state.currentIndex) {
      // Cola de una sola pista con "repetir cola"
      restartCurrentTrack();
    } else {
      loadTrackAtIndex(nextIdx, true, 0);
    }
    return;
  }

  // No hay siguiente y la repetición está apagada.
  if (fromEnded) {
    stopAtEndOfQueue();
    return;
  }

  // Botón "siguiente" estando en la última pista: vuelve a la primera reproducible.
  let firstIdx = -1;
  for (let i = 0; i < state.queue.length; i++) {
    const tr = getTrackById(state.queue[i]);
    if (tr && isTrackPlayable(tr)) {
      firstIdx = i;
      break;
    }
  }
  if (firstIdx === -1) return;
  if (firstIdx === state.currentIndex) restartCurrentTrack();
  else loadTrackAtIndex(firstIdx, true, 0);
}

function playPrevTrack(force = false) {
  if (state.queue.length === 0) return;
  if (!force && audioEl.currentTime > 3) {
    audioEl.currentTime = 0;
    updateMediaSessionPosition();
    return;
  }
  let prevIdx = state.currentIndex - 1;
  if (prevIdx < 0) {
    prevIdx = state.queue.length - 1;
  }
  loadTrackAtIndex(prevIdx, true, 0);
}

function toggleShuffleMode() {
  state.shuffle = !state.shuffle;
  const current = getCurrentTrack();
  if (state.shuffle && state.originalQueue.length > 0) {
    const activeId = current ? current.id : null;
    state.queue = buildShuffledQueue(state.originalQueue, activeId);
    state.currentIndex = 0;
    showToast("Aleatorio activado");
  } else if (state.originalQueue.length > 0) {
    state.queue = [...state.originalQueue];
    state.currentIndex = current ? Math.max(0, state.queue.indexOf(current.id)) : 0;
    showToast("Aleatorio desactivado");
  }
  renderPlayerChrome();
  renderQueueList();
  saveSessionState();
  ensurePreload();
}

function cycleRepeatMode() {
  const order = ["off", "all", "one"];
  const idx = order.indexOf(state.repeatMode);
  state.repeatMode = order[(idx + 1) % order.length];
  const msgs = {
    off: "Repetir desactivado",
    all: "Repetir cola",
    one: "Repetir una canción"
  };
  showToast(msgs[state.repeatMode]);
  renderPlayerChrome();
  saveSessionState();
  ensurePreload();
}

function playNextInQueue(trackId) {
  const id = normalizeId(trackId);
  const track = getTrackById(id);
  if (!track || !isTrackPlayable(track)) {
    showToast("Pista no disponible");
    return;
  }
  if (state.queue.length === 0) {
    startPlayback([id], 0, "Cola", true);
    return;
  }
  const existingIdx = state.queue.indexOf(id);
  if (existingIdx !== -1) {
    state.queue.splice(existingIdx, 1);
    if (existingIdx < state.currentIndex) {
      state.currentIndex -= 1;
    }
  }
  const insertAt = Math.min(state.queue.length, state.currentIndex + 1);
  state.queue.splice(insertAt, 0, id);
  renderQueueList();
  ensurePreload();
  showToast("Se reproducirá a continuación");
}

function removeQueueItemAt(index) {
  if (index < 0 || index >= state.queue.length) return;
  if (index === state.currentIndex) {
    showToast("Es la pista activa");
    return;
  }
  state.queue.splice(index, 1);
  if (index < state.currentIndex) {
    state.currentIndex -= 1;
  }
  renderQueueList();
  saveSessionState();
  ensurePreload();
}

function clearUpcomingQueue() {
  if (state.currentIndex < 0) return;
  state.queue = state.queue.slice(0, state.currentIndex + 1);
  renderQueueList();
  saveSessionState();
  ensurePreload();
  showToast("Cola siguiente limpiada");
}

function detectImageMimeType(url) {
  const clean = String(url || "").split("?")[0].toLowerCase();
  if (clean.endsWith(".png")) return "image/png";
  if (clean.endsWith(".webp")) return "image/webp";
  if (clean.endsWith(".gif")) return "image/gif";
  if (clean.endsWith(".avif")) return "image/avif";
  return "image/jpeg";
}

function updateMediaSessionMetadata(track) {
  if (!("mediaSession" in navigator) || !track) return;
  const coverUrl = resolveTrackCoverUrl(track);
  const artwork = [];
  if (coverUrl) {
    const mime = detectImageMimeType(coverUrl);
    artwork.push({ src: coverUrl, sizes: "512x512", type: mime });
    artwork.push({ src: coverUrl, sizes: "192x192", type: mime });
  } else {
    artwork.push({ src: "./icon-512.png", sizes: "512x512", type: "image/png" });
    artwork.push({ src: "./icon-192.png", sizes: "192x192", type: "image/png" });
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
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.playbackState = state.isPlaying ? "playing" : "paused";
  } catch (_) {}
}

function updateMediaSessionPosition() {
  if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") return;
  const dur = audioEl.duration;
  if (!Number.isFinite(dur) || dur <= 0) return;
  try {
    navigator.mediaSession.setPositionState({
      duration: dur,
      playbackRate: audioEl.playbackRate || 1,
      position: Math.min(dur, Math.max(0, audioEl.currentTime || 0))
    });
  } catch (_) {}
}

function registerMediaSessionHandlers() {
  if (!("mediaSession" in navigator)) return;
  const handlers = {
    play: () => playCurrent(),
    pause: () => pauseCurrent(),
    stop: () => pauseCurrent(),
    previoustrack: () => playPrevTrack(),
    nexttrack: () => playNextTrack(false),
    seekto: (details) => {
      if (details && typeof details.seekTime === "number" && Number.isFinite(audioEl.duration)) {
        audioEl.currentTime = Math.max(0, Math.min(audioEl.duration, details.seekTime));
        updateProgressUI();
        updateMediaSessionPosition();
      }
    }
  };
  for (const [action, fn] of Object.entries(handlers)) {
    try {
      navigator.mediaSession.setActionHandler(action, fn);
    } catch (_) {}
  }
}

function saveSessionState() {
  const current = getCurrentTrack();
  saveJson(STORAGE_KEYS.SESSION, {
    queue: state.queue,
    originalQueue: state.originalQueue,
    currentIndex: state.currentIndex,
    currentTrackId: current ? current.id : "",
    contextLabel: state.contextLabel,
    shuffle: state.shuffle,
    repeatMode: state.repeatMode,
    position: Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0
  });
}

function restoreSessionState() {
  if (state.hasUserInteractedWithPlayback && state.queue.length > 0) {
    renderPlayerChrome();
    renderQueueList();
    return;
  }

  const saved = loadJson(STORAGE_KEYS.SESSION, null);
  if (!saved || typeof saved !== "object") return;

  state.shuffle = Boolean(saved.shuffle);
  state.repeatMode = ["off", "all", "one"].includes(saved.repeatMode) ? saved.repeatMode : "off";
  state.contextLabel = saved.contextLabel || "Catálogo Principal";

  const validQueue = (Array.isArray(saved.queue) ? saved.queue : [])
    .map(normalizeId)
    .filter((id) => Boolean(getTrackById(id)));

  if (validQueue.length > 0) {
    state.queue = validQueue;
    state.originalQueue = (Array.isArray(saved.originalQueue) && saved.originalQueue.length > 0)
      ? saved.originalQueue.map(normalizeId).filter((id) => Boolean(getTrackById(id)))
      : [...validQueue];

    let idx = Number.isInteger(saved.currentIndex) ? saved.currentIndex : 0;
    if (saved.currentTrackId) {
      const foundIdx = state.queue.indexOf(normalizeId(saved.currentTrackId));
      if (foundIdx !== -1) idx = foundIdx;
    }
    state.currentIndex = Math.max(0, Math.min(idx, state.queue.length - 1));
    const track = getTrackById(state.queue[state.currentIndex]);
    if (track) {
      if (state.loadedTrackId !== track.id || !audioEl.getAttribute("src")) {
        audioEl.src = playbackSrc(track);
        state.loadedTrackId = track.id;
      }
      if (typeof saved.position === "number" && saved.position > 0) {
        audioEl.addEventListener("loadedmetadata", function oncePos() {
          audioEl.removeEventListener("loadedmetadata", oncePos);
          if (Number.isFinite(audioEl.duration) && saved.position < audioEl.duration) {
            audioEl.currentTime = saved.position;
            updateProgressUI();
          }
        });
      }
      applyAmbientColorFromCover(resolveTrackCoverUrl(track));
      renderPlayerChrome();
      renderQueueList();
      updateMediaSessionMetadata(track);
    }
  }
}

function openEditTrackModal(trackId) {
  const track = getTrackById(trackId);
  if (!track || !dom.modalEditTrack) return;
  if (dom.editTrackId) dom.editTrackId.value = track.id;
  if (dom.editTrackTitle) dom.editTrackTitle.value = track.titulo;
  if (dom.editTrackArtist) dom.editTrackArtist.value = track.artista;
  if (dom.editTrackAlbum) dom.editTrackAlbum.value = track.album;
  if (dom.editTrackCover) dom.editTrackCover.value = track.urlPortada || "";
  dom.modalEditTrack.classList.remove("hidden");
}

function saveEditedTrack(e) {
  if (e && e.preventDefault) e.preventDefault();
  const id = normalizeId(dom.editTrackId ? dom.editTrackId.value : "");
  if (!id) return;
  const titulo = (dom.editTrackTitle ? dom.editTrackTitle.value : "").trim() || "Sin título";
  const artista = (dom.editTrackArtist ? dom.editTrackArtist.value : "").trim() || "Artista desconocido";
  const album = (dom.editTrackAlbum ? dom.editTrackAlbum.value : "").trim() || "Álbum";
  const urlPortada = normalizeUrl(dom.editTrackCover ? dom.editTrackCover.value : "");

  state.edits[id] = { titulo, artista, album, urlPortada };
  state.portadasMap[id] = urlPortada;
  saveJson(STORAGE_KEYS.EDITS, state.edits);
  saveJson(STORAGE_KEYS.PORTADAS_MAP, state.portadasMap);

  rebuildEffectiveCatalog();
  if (dom.modalEditTrack) dom.modalEditTrack.classList.add("hidden");
  showToast("Cambios guardados");
  renderAllViews();
  renderPlayerChrome();
  renderQueueList();
  const curAfterEdit = getCurrentTrack();
  if (curAfterEdit) {
    applyAmbientColorFromCover(resolveTrackCoverUrl(curAfterEdit));
    updateMediaSessionMetadata(curAfterEdit);
  }
}

function revertTrackEdit() {
  const id = normalizeId(dom.editTrackId ? dom.editTrackId.value : "");
  if (!id) return;
  delete state.edits[id];
  delete state.portadasMap[id];
  saveJson(STORAGE_KEYS.EDITS, state.edits);
  saveJson(STORAGE_KEYS.PORTADAS_MAP, state.portadasMap);
  rebuildEffectiveCatalog();
  if (dom.modalEditTrack) dom.modalEditTrack.classList.add("hidden");
  showToast("Revertido al catálogo original");
  renderAllViews();
  renderPlayerChrome();
}

function handleAddTrackSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  const titulo = (dom.addTrackTitle ? dom.addTrackTitle.value : "").trim();
  const artista = (dom.addTrackArtist ? dom.addTrackArtist.value : "").trim() || "Artista desconocido";
  const album = (dom.addTrackAlbum ? dom.addTrackAlbum.value : "").trim() || "Álbum";
  const rawAudio = (dom.addTrackAudio ? dom.addTrackAudio.value : "").trim();
  const rawCover = (dom.addTrackCover ? dom.addTrackCover.value : "").trim();

  if (!titulo || !rawAudio) {
    showToast("Completa título y URL o archivo de audio");
    return;
  }

  const urlAudio = normalizeUrl(rawAudio);
  const urlPortada = normalizeUrl(rawCover);
  const generatedId = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  state.removedTrackIds = state.removedTrackIds.filter((rid) => rid !== generatedId);

  const newTrack = { id: generatedId, titulo, artista, album, urlAudio, urlPortada };

  state.addedTracks.push(newTrack);
  if (urlPortada) {
    state.portadasMap[generatedId] = urlPortada;
    saveJson(STORAGE_KEYS.PORTADAS_MAP, state.portadasMap);
  }

  saveJson(STORAGE_KEYS.ADDED_TRACKS, state.addedTracks);
  saveJson(STORAGE_KEYS.REMOVED_IDS, state.removedTrackIds);

  rebuildEffectiveCatalog();
  if (dom.formAddTrack) dom.formAddTrack.reset();
  showToast("Canción agregada al catálogo");
  renderAllViews();
}

function removeTrackFromCatalog(trackId, markForR2Delete = false) {
  const id = normalizeId(trackId);
  const track = getTrackById(id) || state.baseCatalog.find((t) => normalizeId(t.id) === id);
  if (!id) return;

  if (!state.removedTrackIds.includes(id)) {
    state.removedTrackIds.push(id);
    saveJson(STORAGE_KEYS.REMOVED_IDS, state.removedTrackIds);
  }

  state.addedTracks = state.addedTracks.filter((t) => normalizeId(t.id) !== id);
  saveJson(STORAGE_KEYS.ADDED_TRACKS, state.addedTracks);

  if (markForR2Delete && track) {
    const key = extractR2Key(track.urlAudio);
    const exists = state.r2PendingDelete.some((item) => normalizeId(item.id) === id || (key && item.key === key));
    if (!exists) {
      state.r2PendingDelete.push({
        id,
        key,
        urlAudio: track.urlAudio,
        titulo: track.titulo,
        artista: track.artista,
        markedAt: new Date().toISOString()
      });
      saveJson(STORAGE_KEYS.R2_PENDING, state.r2PendingDelete);
    }
  }

  rebuildEffectiveCatalog();
  closeAllModals();
  showToast(markForR2Delete ? "Quitada y marcada para borrar en R2" : "Canción quitada del catálogo");
  renderAllViews();
}

function restoreRemovedTrack(trackId) {
  const id = normalizeId(trackId);
  state.removedTrackIds = state.removedTrackIds.filter((rid) => rid !== id);
  saveJson(STORAGE_KEYS.REMOVED_IDS, state.removedTrackIds);
  rebuildEffectiveCatalog();
  showToast("Canción restaurada al catálogo");
  renderAllViews();
}

function clearR2PendingList() {
  state.r2PendingDelete = [];
  saveJson(STORAGE_KEYS.R2_PENDING, []);
  showToast("Pendientes de borrado R2 limpiados");
  renderManageTab();
  updateChangesBadges();
}

function mergeExternalCatalogJson(rawArray) {
  if (!Array.isArray(rawArray)) {
    showToast("El archivo JSON debe contener un arreglo de canciones");
    return;
  }

  const removedSet = new Set(state.removedTrackIds.map(normalizeId));
  const existingIds = new Set(state.catalog.map((t) => t.id));
  const existingAudioUrls = new Set(state.catalog.map((t) => t.urlAudio.toLowerCase()));

  let addedCount = 0;
  for (const item of rawArray) {
    const clean = sanitizeRawTrack(item);
    if (!clean) continue;
    if (removedSet.has(clean.id)) continue;
    if (existingIds.has(clean.id) || existingAudioUrls.has(clean.urlAudio.toLowerCase())) continue;

    state.addedTracks.push(clean);
    existingIds.add(clean.id);
    existingAudioUrls.add(clean.urlAudio.toLowerCase());
    if (clean.urlPortada && !state.portadasMap[clean.id]) {
      state.portadasMap[clean.id] = clean.urlPortada;
    }
    addedCount++;
  }

  saveJson(STORAGE_KEYS.ADDED_TRACKS, state.addedTracks);
  saveJson(STORAGE_KEYS.PORTADAS_MAP, state.portadasMap);
  rebuildEffectiveCatalog();
  showToast(`Fusionadas ${addedCount} canciones nuevas`);
  renderAllViews();
}

function downloadJsonFile(filename, dataObj) {
  const jsonText = JSON.stringify(dataObj, null, 2);
  const blob = new Blob([jsonText], { type: "application/json;charset=utf-8" });

  let triggered = safeCall(() => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    a.style.position = "fixed";
    a.style.left = "-9999px";
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
      safeCall(() => document.body.removeChild(a));
      safeCall(() => URL.revokeObjectURL(url));
    }, 15000);
    return true;
  }, false);

  if (!triggered && navigator.canShare && navigator.share) {
    safeCall(async () => {
      const file = new File([blob], filename, { type: "application/json" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        triggered = true;
      }
    });
  }

  if (!triggered) {
    safeCall(() => {
      const dataUri = "data:application/json;charset=utf-8," + encodeURIComponent(jsonText);
      const fallbackLink = document.createElement("a");
      fallbackLink.href = dataUri;
      fallbackLink.download = filename;
      fallbackLink.style.display = "none";
      document.body.appendChild(fallbackLink);
      fallbackLink.click();
      setTimeout(() => safeCall(() => document.body.removeChild(fallbackLink)), 5000);
    });
  }
}

function exportCancionesJson() {
  rebuildEffectiveCatalog();
  const exported = (state.catalog || []).map((track) => ({
    ...track,
    id: normalizeId(track.id),
    titulo: String(track.titulo || "").trim(),
    artista: String(track.artista || "").trim(),
    album: String(track.album || "").trim(),
    urlAudio: normalizeUrl(track.urlAudio),
    urlPortada: resolveTrackCoverUrl(track)
  }));
  downloadJsonFile("canciones.json", exported);
  showToast(`Exportado canciones.json (${exported.length} pistas)`);
}

function exportPortadasJson() {
  rebuildEffectiveCatalog();
  const map = {};
  for (const track of (state.catalog || [])) {
    const cover = resolveTrackCoverUrl(track);
    if (cover) {
      map[normalizeId(track.id)] = cover;
    }
  }
  for (const [id, url] of Object.entries(state.portadasMap || {})) {
    const normId = normalizeId(id);
    if (!normId || (state.removedTrackIds || []).includes(normId)) continue;
    const normUrl = normalizeUrl(url);
    if (normUrl && !map[normId]) {
      map[normId] = normUrl;
    }
  }
  downloadJsonFile("portadas.json", map);
  showToast(`Exportado portadas.json (${Object.keys(map).length} portadas)`);
}

function exportListasJson(filenameArg) {
  const filename = typeof filenameArg === "string" && filenameArg ? filenameArg : "listas.json";
  const activeProfile = getActiveProfile();
  const bucket = getActiveBucket();

  const playlists = (bucket.playlists || []).map((pl) => ({
    id: pl.id,
    name: pl.name,
    trackIds: (pl.trackIds || []).map(normalizeId).filter(Boolean)
  }));

  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    profileId: activeProfile.id,
    profileName: activeProfile.name,
    likes: (bucket.likes || []).map(normalizeId).filter(Boolean),
    playlists
  };

  downloadJsonFile(filename, payload);
  showToast(`Exportado ${filename} (${playlists.length} ${playlists.length === 1 ? "lista" : "listas"})`);
  return playlists.length;
}

function importListasJson(data) {
  if (!data || typeof data !== "object") {
    showToast("Archivo listas.json inválido");
    return;
  }
  const bucket = getActiveBucket();

  if (Array.isArray(data.likes)) {
    const mergedLikes = new Set([...bucket.likes, ...data.likes.map(normalizeId).filter(Boolean)]);
    bucket.likes = Array.from(mergedLikes);
  }

  const incomingPlaylists = Array.isArray(data) ? data : data.playlists;
  if (Array.isArray(incomingPlaylists)) {
    for (const rawPl of incomingPlaylists) {
      if (!rawPl || typeof rawPl !== "object") continue;
      const name = String(rawPl.name || rawPl.nombre || "Playlist importada").trim();
      const ids = Array.isArray(rawPl.trackIds) ? rawPl.trackIds.map(normalizeId).filter(Boolean) : [];
      const existing = bucket.playlists.find((p) => p.id === rawPl.id || p.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        existing.trackIds = Array.from(new Set([...existing.trackIds, ...ids]));
      } else {
        bucket.playlists.push({
          id: rawPl.id || `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          trackIds: ids
        });
      }
    }
  }

  persistProfileData();
  renderSidebarPlaylists();
  renderAllViews();
  showToast("Listas importadas correctamente");
}

function exportBorrarR2Json() {
  const items = (state.r2PendingDelete || []).map((item) => ({
    id: normalizeId(item.id),
    key: extractR2Key(item.key || item.urlAudio),
    urlAudio: normalizeUrl(item.urlAudio || item.key),
    titulo: item.titulo || ""
  }));
  const payload = {
    bucket: "pub-af01a7fd574a4839ac70326651491603",
    generatedAt: new Date().toISOString(),
    items
  };
  downloadJsonFile("borrar_r2.json", payload);
  showToast(`Descargando borrar_r2.json (${payload.items.length})`);
}

function exportFullBackupJson() {
  const backup = {
    version: 2,
    exportedAt: new Date().toISOString(),
    profiles: state.profiles,
    activeProfileId: state.activeProfileId,
    profileData: state.profileData,
    edits: state.edits,
    addedTracks: state.addedTracks,
    removedTrackIds: state.removedTrackIds,
    r2PendingDelete: state.r2PendingDelete,
    portadasMap: state.portadasMap,
    offlineMode: state.offlineMode,
    baseCatalog: state.baseCatalog
  };
  downloadJsonFile("dainer-music-respaldo.json", backup);
  showToast("Descargando respaldo completo");
}

function importFullBackupJson(data) {
  if (!data || typeof data !== "object") {
    showToast("Archivo de respaldo inválido");
    return;
  }
  if (Array.isArray(data.profiles) && data.profiles.length > 0) {
    state.profiles = data.profiles;
    saveJson(STORAGE_KEYS.PROFILES, state.profiles);
  }
  if (data.activeProfileId) {
    state.activeProfileId = data.activeProfileId;
    saveJson(STORAGE_KEYS.ACTIVE_PROFILE, state.activeProfileId);
  }
  if (data.profileData && typeof data.profileData === "object") {
    state.profileData = data.profileData;
    persistProfileData();
  }
  if (data.edits && typeof data.edits === "object") {
    state.edits = data.edits;
    saveJson(STORAGE_KEYS.EDITS, state.edits);
  }
  if (Array.isArray(data.addedTracks)) {
    state.addedTracks = data.addedTracks;
    saveJson(STORAGE_KEYS.ADDED_TRACKS, state.addedTracks);
  }
  if (Array.isArray(data.removedTrackIds)) {
    state.removedTrackIds = data.removedTrackIds.map(normalizeId);
    saveJson(STORAGE_KEYS.REMOVED_IDS, state.removedTrackIds);
  }
  if (Array.isArray(data.r2PendingDelete)) {
    state.r2PendingDelete = data.r2PendingDelete;
    saveJson(STORAGE_KEYS.R2_PENDING, state.r2PendingDelete);
  }
  if (Array.isArray(data.baseCatalog) && data.baseCatalog.length > 0 && state.baseCatalog.length === 0) {
    state.baseCatalog = data.baseCatalog.map(sanitizeRawTrack).filter(Boolean);
    saveJson(STORAGE_KEYS.BASE_CATALOG_SNAPSHOT, state.baseCatalog);
  }
  if (typeof data.offlineMode === "boolean") {
    setOfflineMode(data.offlineMode);
  }
  if (data.portadasMap && typeof data.portadasMap === "object") {
    applyPortadasSource(data.portadasMap, true);
  }

  ensureProfilesInitialized();
  rebuildEffectiveCatalog();
  renderProfileChrome();
  renderAllViews();
  showToast("Respaldo restaurado correctamente");
}

function createPlaylist(name) {
  const clean = String(name || "").trim();
  if (!clean) return null;
  const bucket = getActiveBucket();
  const pl = {
    id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: clean,
    trackIds: []
  };
  bucket.playlists.unshift(pl);
  persistProfileData();
  renderSidebarPlaylists();
  if (state.activeView === "library") renderLibraryView();
  showToast(`Playlist "${clean}" creada`);
  return pl;
}

function deletePlaylist(playlistId) {
  const bucket = getActiveBucket();
  bucket.playlists = bucket.playlists.filter((p) => p.id !== playlistId);
  if (state.selectedPlaylistId === playlistId) {
    state.selectedPlaylistId = null;
  }
  persistProfileData();
  renderSidebarPlaylists();
  renderLibraryView();
  showToast("Playlist eliminada");
}

function addTrackToPlaylist(playlistId, trackId) {
  const id = normalizeId(trackId);
  if (!id) return;
  const bucket = getActiveBucket();
  const pl = bucket.playlists.find((p) => p.id === playlistId);
  if (!pl) return;
  if (!pl.trackIds.includes(id)) {
    pl.trackIds.push(id);
    persistProfileData();
    showToast(`Añadida a "${pl.name}"`);
  } else {
    showToast(`Ya está en "${pl.name}"`);
  }
  renderSidebarPlaylists();
  if (state.activeView === "library") renderLibraryView();
}

function removeTrackFromPlaylist(playlistId, trackId) {
  const id = normalizeId(trackId);
  const bucket = getActiveBucket();
  const pl = bucket.playlists.find((p) => p.id === playlistId);
  if (!pl) return;
  pl.trackIds = pl.trackIds.filter((tid) => tid !== id);
  persistProfileData();
  renderLibraryView();
  showToast("Quitada de la playlist");
}

function pickBestGroupCover(tracks) {
  for (const tr of tracks) {
    const c = resolveTrackCoverUrl(tr);
    if (c) return c;
  }
  return "";
}

function groupByArtist() {
  const map = new Map();
  for (const tr of state.catalog) {
    const key = tr.artista || "Artista desconocido";
    if (!map.has(key)) {
      map.set(key, { name: key, tracks: [], cover: "" });
    }
    const entry = map.get(key);
    entry.tracks.push(tr);
  }
  const result = Array.from(map.values());
  for (const entry of result) {
    entry.cover = pickBestGroupCover(entry.tracks);
  }
  return result;
}

function groupByAlbum() {
  const map = new Map();
  for (const tr of state.catalog) {
    const albumName = tr.album || "Álbum";
    const key = `${albumName}__${tr.artista || ""}`;
    if (!map.has(key)) {
      map.set(key, { title: albumName, artist: tr.artista || "", tracks: [], cover: "" });
    }
    const entry = map.get(key);
    entry.tracks.push(tr);
  }
  const result = Array.from(map.values());
  for (const entry of result) {
    entry.cover = pickBestGroupCover(entry.tracks);
  }
  return result;
}

function openGroupModal(kind, title, subtitle, tracks) {
  if (!dom.modalGroupDetail) return;
  if (dom.groupDetailEyebrow) dom.groupDetailEyebrow.textContent = kind === "artist" ? "ARTISTA" : "ÁLBUM";
  if (dom.groupDetailTitle) dom.groupDetailTitle.textContent = title;
  if (dom.groupDetailMeta) dom.groupDetailMeta.textContent = `${subtitle} · ${tracks.length} canciones`;
  if (dom.groupDetailTrackList) {
    dom.groupDetailTrackList.innerHTML = "";
    const ids = tracks.map((t) => t.id);
    tracks.forEach((track, idx) => {
      dom.groupDetailTrackList.appendChild(
        createTrackRowElement(track, () => startPlayback(ids, idx, title, true))
      );
    });

    const playAllBtn = document.getElementById("btn-play-group-all");
    if (playAllBtn) {
      playAllBtn.onclick = () => {
        closeAllModals();
        startPlayback(ids, 0, title, true);
      };
    }
    const shuffleAllBtn = document.getElementById("btn-shuffle-group-all");
    if (shuffleAllBtn) {
      shuffleAllBtn.onclick = () => {
        closeAllModals();
        const shuffled = buildShuffledQueue(ids);
        startPlayback(shuffled, 0, title, true);
      };
    }
  }

  dom.modalGroupDetail.classList.remove("hidden");
}

function createTrackRowElement(track, onPlayClick, options = {}) {
  const row = document.createElement("div");
  row.className = "track-row";
  row.dataset.trackId = track.id;

  const current = getCurrentTrack();
  if (current && current.id === track.id) {
    row.classList.add("is-playing");
  }

  const playable = isTrackPlayable(track);
  if (!playable) {
    row.classList.add("is-offline-locked");
  }

  const check = document.createElement("span");
  check.className = "row-check";
  check.textContent = "✓";
  row.appendChild(check);
  if (state.selectedIds.has(track.id)) row.classList.add("is-selected");

  const main = document.createElement("div");
  main.className = "track-row-main";
  attachLongPressSelect(main, track.id);
  main.onclick = () => {
    if (selectSuppressClickUntil > Date.now()) return;
    if (state.selectMode) {
      toggleSelectTrack(track.id);
      return;
    }
    if (!playable) {
      showToast("No disponible sin conexión");
      return;
    }
    onPlayClick(track);
  };

  main.appendChild(createCoverElement(track, "row-cover"));

  const info = document.createElement("div");
  info.className = "track-row-info";

  const titleEl = document.createElement("div");
  titleEl.className = "track-row-title";
  titleEl.textContent = track.titulo;

  const subEl = document.createElement("div");
  subEl.className = "track-row-sub";
  subEl.innerHTML = buildTrackSubHtml(track);

  info.appendChild(titleEl);
  info.appendChild(subEl);
  main.appendChild(info);

  const actions = document.createElement("div");
  actions.className = "track-row-actions";

  const likeBtn = document.createElement("button");
  likeBtn.type = "button";
  likeBtn.className = `icon-btn ${isLiked(track.id) ? "liked" : ""}`;
  likeBtn.setAttribute("aria-label", "Me gusta");
  likeBtn.textContent = isLiked(track.id) ? "♥" : "♡";
  likeBtn.onclick = (ev) => {
    ev.stopPropagation();
    toggleLike(track.id);
    likeBtn.textContent = isLiked(track.id) ? "♥" : "♡";
    likeBtn.classList.toggle("liked", isLiked(track.id));
  };
  actions.appendChild(likeBtn);

  if (options.playlistId) {
    const removePlBtn = document.createElement("button");
    removePlBtn.type = "button";
    removePlBtn.className = "icon-btn";
    removePlBtn.title = "Quitar de la playlist";
    removePlBtn.textContent = "−";
    removePlBtn.onclick = (ev) => {
      ev.stopPropagation();
      removeTrackFromPlaylist(options.playlistId, track.id);
    };
    actions.appendChild(removePlBtn);
  }

  const moreBtn = document.createElement("button");
  moreBtn.type = "button";
  moreBtn.className = "icon-btn";
  moreBtn.setAttribute("aria-label", "Más opciones");
  moreBtn.textContent = "•••";
  moreBtn.onclick = (ev) => {
    ev.stopPropagation();
    openTrackActionModal(track.id);
  };
  actions.appendChild(moreBtn);

  row.appendChild(main);
  row.appendChild(actions);
  return row;
}

function createMediaCard({ title, subtitle, coverUrl, isArtist = false, onClick }) {
  const card = document.createElement("div");
  card.className = `media-card ${isArtist ? "artist-card" : ""}`.trim();
  card.onclick = onClick;

  const coverWrap = document.createElement("div");
  coverWrap.className = "media-card-cover-wrap";
  coverWrap.appendChild(
    createCoverElement(
      { titulo: title, urlPortada: coverUrl },
      ""
    )
  );

  const titleEl = document.createElement("div");
  titleEl.className = "media-card-title";
  titleEl.textContent = title;

  const subEl = document.createElement("div");
  subEl.className = "media-card-sub";
  subEl.textContent = subtitle;

  card.appendChild(coverWrap);
  card.appendChild(titleEl);
  card.appendChild(subEl);
  return card;
}

function renderProfileChrome() {
  safeCall(() => {
    const profile = getActiveProfile();
    const initial = getInitials(profile.name).slice(0, 1);
    if (dom.mobileProfileAvatar) dom.mobileProfileAvatar.textContent = initial;
    if (dom.mobileProfileName) dom.mobileProfileName.textContent = profile.name;
    if (dom.sidebarProfileAvatar) dom.sidebarProfileAvatar.textContent = initial;
    if (dom.sidebarProfileName) dom.sidebarProfileName.textContent = profile.name;
    if (dom.libraryProfileSubtitle) dom.libraryProfileSubtitle.textContent = `Espacio de ${profile.name}`;
    renderSidebarPlaylists();
  });
}

function renderSidebarPlaylists() {
  safeCall(() => {
    if (!dom.sidebarPlaylistList) return;
    const bucket = getActiveBucket();
    dom.sidebarPlaylistList.innerHTML = "";
    for (const pl of bucket.playlists) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sidebar-pl-item";
      btn.textContent = `${pl.name} (${pl.trackIds.length})`;
      btn.onclick = () => {
        state.selectedPlaylistId = pl.id;
        state.activeLibraryTab = "playlists";
        switchView("library");
      };
      dom.sidebarPlaylistList.appendChild(btn);
    }
  });
}

function updateChangesBadges() {
  safeCall(() => {
    const editedCount = Object.keys(state.edits || {}).length;
    const addedCount = (state.addedTracks || []).length;
    const removedCount = (state.removedTrackIds || []).length;
    const r2Count = (state.r2PendingDelete || []).length;
    const totalChanges = editedCount + addedCount + removedCount + r2Count;

    const text = totalChanges > 0 ? `${totalChanges} cambios` : "";
    if (dom.mobileChangesBadge) {
      dom.mobileChangesBadge.textContent = text;
      dom.mobileChangesBadge.classList.toggle("hidden", totalChanges === 0);
    }
    if (dom.desktopChangesBadge) {
      dom.desktopChangesBadge.textContent = text;
      dom.desktopChangesBadge.classList.toggle("hidden", totalChanges === 0);
    }
  });
}

function renderHomeView() {
  safeCall(() => {
    const profile = getActiveProfile();
    const bucket = getActiveBucket();
    const hour = new Date().getHours();
    const greet = hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
    if (dom.homeGreeting) dom.homeGreeting.textContent = `${greet}, ${profile.name}`;
    if (dom.homeSubtitle) dom.homeSubtitle.textContent = `${state.catalog.length} pistas en catálogo · ${state.cachedTrackIds.size} descargadas`;

    const recentTracks = bucket.recentIds.map(getTrackById).filter(Boolean);
    if (dom.recentStrip) {
      dom.recentStrip.innerHTML = "";
      if (recentTracks.length === 0) {
        dom.recentStrip.innerHTML = '<div class="section-meta">Aún no hay reproducciones recientes en este perfil.</div>';
      } else {
        recentTracks.forEach((tr) => {
          dom.recentStrip.appendChild(
            createMediaCard({
              title: tr.titulo,
              subtitle: tr.artista,
              coverUrl: resolveTrackCoverUrl(tr),
              onClick: () => startPlayback(recentTracks.map((x) => x.id), recentTracks.indexOf(tr), "Recientes", true)
            })
          );
        });
      }
    }
    if (dom.recentCountLabel) dom.recentCountLabel.textContent = `${recentTracks.length}`;

    const artists = groupByArtist();
    if (dom.artistsStrip) {
      dom.artistsStrip.innerHTML = "";
      artists.forEach((art) => {
        dom.artistsStrip.appendChild(
          createMediaCard({
            title: art.name,
            subtitle: `${art.tracks.length} ${art.tracks.length === 1 ? "canción" : "canciones"}`,
            coverUrl: art.cover,
            isArtist: true,
            onClick: () => openGroupModal("artist", art.name, "Artista", art.tracks)
          })
        );
      });
    }
    if (dom.artistsCountLabel) dom.artistsCountLabel.textContent = `${artists.length}`;

    const albums = groupByAlbum();
    if (dom.albumsStrip) {
      dom.albumsStrip.innerHTML = "";
      albums.forEach((alb) => {
        dom.albumsStrip.appendChild(
          createMediaCard({
            title: alb.title,
            subtitle: alb.artist || `${alb.tracks.length} pistas`,
            coverUrl: alb.cover,
            onClick: () => openGroupModal("album", alb.title, alb.artist || "Álbum", alb.tracks)
          })
        );
      });
    }
    if (dom.albumsCountLabel) dom.albumsCountLabel.textContent = `${albums.length}`;

    if (dom.homeTrackList) {
      dom.homeTrackList.innerHTML = "";
      const allIds = state.catalog.map((t) => t.id);
      state.catalog.forEach((tr, idx) => {
        dom.homeTrackList.appendChild(
          createTrackRowElement(tr, () => startPlayback(allIds, idx, "Todas las pistas", true))
        );
      });
    }
  });
}

function renderSearchView() {
  safeCall(() => {
    const q = String(state.searchQuery || "").trim().toLowerCase();
    if (dom.btnClearSearch) dom.btnClearSearch.classList.toggle("hidden", q.length === 0);

    if (!q) {
      if (dom.searchPromptState) dom.searchPromptState.classList.remove("hidden");
      if (dom.searchArtistsGroup) dom.searchArtistsGroup.classList.add("hidden");
      if (dom.searchAlbumsGroup) dom.searchAlbumsGroup.classList.add("hidden");
      if (dom.searchTracksGroup) dom.searchTracksGroup.classList.add("hidden");
      return;
    }

    if (dom.searchPromptState) dom.searchPromptState.classList.add("hidden");

    const matchedTracks = state.catalog.filter((tr) => {
      const t = tr.titulo.toLowerCase();
      const ar = tr.artista.toLowerCase();
      const al = tr.album.toLowerCase();
      if (state.searchFilter === "title") return t.includes(q);
      if (state.searchFilter === "artist") return ar.includes(q);
      if (state.searchFilter === "album") return al.includes(q);
      return t.includes(q) || ar.includes(q) || al.includes(q);
    });

    const matchedArtists = groupByArtist().filter((a) => a.name.toLowerCase().includes(q));
    const matchedAlbums = groupByAlbum().filter(
      (a) => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)
    );

    if (dom.searchArtistsGroup) {
      dom.searchArtistsGroup.classList.toggle("hidden", matchedArtists.length === 0 || state.searchFilter === "title");
    }
    if (dom.searchArtistsStrip) {
      dom.searchArtistsStrip.innerHTML = "";
      matchedArtists.forEach((art) => {
        dom.searchArtistsStrip.appendChild(
          createMediaCard({
            title: art.name,
            subtitle: `${art.tracks.length} canciones`,
            coverUrl: art.cover,
            isArtist: true,
            onClick: () => openGroupModal("artist", art.name, "Artista", art.tracks)
          })
        );
      });
    }

    if (dom.searchAlbumsGroup) {
      dom.searchAlbumsGroup.classList.toggle("hidden", matchedAlbums.length === 0 || state.searchFilter === "title");
    }
    if (dom.searchAlbumsStrip) {
      dom.searchAlbumsStrip.innerHTML = "";
      matchedAlbums.forEach((alb) => {
        dom.searchAlbumsStrip.appendChild(
          createMediaCard({
            title: alb.title,
            subtitle: alb.artist,
            coverUrl: alb.cover,
            onClick: () => openGroupModal("album", alb.title, alb.artist, alb.tracks)
          })
        );
      });
    }

    if (dom.searchTracksGroup) dom.searchTracksGroup.classList.remove("hidden");
    if (dom.searchTracksCount) dom.searchTracksCount.textContent = `${matchedTracks.length}`;
    if (dom.searchTrackList) {
      dom.searchTrackList.innerHTML = "";
      const matchedIds = matchedTracks.map((t) => t.id);
      matchedTracks.forEach((tr, idx) => {
        dom.searchTrackList.appendChild(
          createTrackRowElement(tr, () => startPlayback(matchedIds, idx, `Búsqueda: ${state.searchQuery}`, true))
        );
      });
    }
  });
}

function renderLibraryView() {
  safeCall(() => {
    const tabs = document.querySelectorAll(".lib-tab");
    tabs.forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.libtab === state.activeLibraryTab);
    });

    const pPlaylists = document.getElementById("lib-panel-playlists");
    const pLikes = document.getElementById("lib-panel-likes");
    const pOffline = document.getElementById("lib-panel-offline");
    const pManage = document.getElementById("lib-panel-manage");

    if (pPlaylists) pPlaylists.classList.toggle("active", state.activeLibraryTab === "playlists");
    if (pLikes) pLikes.classList.toggle("active", state.activeLibraryTab === "likes");
    if (pOffline) pOffline.classList.toggle("active", state.activeLibraryTab === "offline");
    if (pManage) pManage.classList.toggle("active", state.activeLibraryTab === "manage");

    if (pPlaylists) pPlaylists.classList.toggle("hidden", state.activeLibraryTab !== "playlists");
    if (pLikes) pLikes.classList.toggle("hidden", state.activeLibraryTab !== "likes");
    if (pOffline) pOffline.classList.toggle("hidden", state.activeLibraryTab !== "offline");
    if (pManage) pManage.classList.toggle("hidden", state.activeLibraryTab !== "manage");

    const bucket = getActiveBucket();

    const activePlaylist = bucket.playlists.find((p) => p.id === state.selectedPlaylistId) || null;
    if (activePlaylist) {
      if (dom.libraryPlaylistsGrid) dom.libraryPlaylistsGrid.classList.add("hidden");
      if (dom.playlistDetailView) dom.playlistDetailView.classList.remove("hidden");
      if (dom.playlistDetailTitle) dom.playlistDetailTitle.textContent = activePlaylist.name;
      const plTracks = activePlaylist.trackIds.map(getTrackById).filter(Boolean);
      if (dom.playlistDetailMeta) dom.playlistDetailMeta.textContent = `${plTracks.length} canciones`;
      if (dom.playlistDetailTracks) {
        dom.playlistDetailTracks.innerHTML = "";
        plTracks.forEach((tr, idx) => {
          dom.playlistDetailTracks.appendChild(
            createTrackRowElement(
              tr,
              () => startPlayback(plTracks.map((x) => x.id), idx, activePlaylist.name, true),
              { playlistId: activePlaylist.id }
            )
          );
        });
      }
      const playPlBtn = document.getElementById("btn-play-playlist");
      if (playPlBtn) {
        playPlBtn.onclick = () =>
          startPlayback(plTracks.map((x) => x.id), 0, activePlaylist.name, true);
      }
      const dlPlBtn = document.getElementById("btn-download-playlist");
      if (dlPlBtn) {
        const missing = plTracks.filter((t) => !state.cachedTrackIds.has(t.id)).length;
        const allSaved = plTracks.length > 0 && missing === 0;
        dlPlBtn.textContent = allSaved
          ? "✓ Playlist descargada"
          : (missing === plTracks.length ? "⬇ Descargar playlist" : `⬇ Descargar faltantes (${missing})`);
        dlPlBtn.disabled = plTracks.length === 0 || allSaved;
        dlPlBtn.onclick = () => startBatchDownload(plTracks.map((x) => x.id), activePlaylist.name);
      }
      const delPlBtn = document.getElementById("btn-delete-playlist");
      if (delPlBtn) {
        delPlBtn.onclick = () => deletePlaylist(activePlaylist.id);
      }
    } else {
      if (dom.libraryPlaylistsGrid) {
        dom.libraryPlaylistsGrid.classList.remove("hidden");
        dom.libraryPlaylistsGrid.innerHTML = "";
        if (bucket.playlists.length === 0) {
          dom.libraryPlaylistsGrid.innerHTML = '<div class="empty-state"><div class="empty-state-title">Sin playlists aún</div><div class="empty-state-desc">Crea una playlist para organizar tus pistas favoritas.</div></div>';
        } else {
          bucket.playlists.forEach((pl) => {
            const card = document.createElement("div");
            card.className = "playlist-card";
            card.innerHTML = `<div class="playlist-card-name">${escapeHtml(pl.name)}</div><div class="playlist-card-meta">${pl.trackIds.length} pistas</div>`;
            card.onclick = () => {
              state.selectedPlaylistId = pl.id;
              renderLibraryView();
            };
            dom.libraryPlaylistsGrid.appendChild(card);
          });
        }
      }
      if (dom.playlistDetailView) dom.playlistDetailView.classList.add("hidden");
    }

    const likedTracks = bucket.likes.map(getTrackById).filter(Boolean);
    if (dom.likesCountMeta) dom.likesCountMeta.textContent = `${likedTracks.length} ${likedTracks.length === 1 ? "canción" : "canciones"}`;
    if (dom.likesTrackList) {
      dom.likesTrackList.innerHTML = "";
      likedTracks.forEach((tr, idx) => {
        dom.likesTrackList.appendChild(
          createTrackRowElement(tr, () => startPlayback(likedTracks.map((x) => x.id), idx, "Me gusta", true))
        );
      });
    }
    const playLikesBtn = document.getElementById("btn-play-likes");
    if (playLikesBtn) {
      playLikesBtn.onclick = () =>
        startPlayback(likedTracks.map((x) => x.id), 0, "Me gusta", true);
    }

    const dlLikesBtn = document.getElementById("btn-download-likes");
    if (dlLikesBtn) {
      const missingLikes = likedTracks.filter((t) => !state.cachedTrackIds.has(t.id)).length;
      const allLikesSaved = likedTracks.length > 0 && missingLikes === 0;
      dlLikesBtn.textContent = allLikesSaved
        ? "✓ Favoritas descargadas"
        : (missingLikes === likedTracks.length ? "⬇ Descargar favoritas" : `⬇ Descargar faltantes (${missingLikes})`);
      dlLikesBtn.disabled = likedTracks.length === 0 || allLikesSaved;
      dlLikesBtn.onclick = () => startBatchDownload(likedTracks.map((x) => x.id), "Me gusta");
    }

    const offlineTracks = state.catalog.filter((t) => state.cachedTrackIds.has(t.id));
    if (dom.offlineCountMeta) dom.offlineCountMeta.textContent = `${offlineTracks.length} canciones en caché`;
    if (dom.offlineTrackList) {
      dom.offlineTrackList.innerHTML = "";
      offlineTracks.forEach((tr, idx) => {
        dom.offlineTrackList.appendChild(
          createTrackRowElement(tr, () => startPlayback(offlineTracks.map((x) => x.id), idx, "Descargadas", true))
        );
      });
    }
    const playOfflineBtn = document.getElementById("btn-play-offline");
    if (playOfflineBtn) {
      playOfflineBtn.onclick = () =>
        startPlayback(offlineTracks.map((x) => x.id), 0, "Descargadas", true);
    }

    renderStorageUI();
    renderManageTab();
  });
}

function renderManageTab() {
  safeCall(() => {
    const editedCount = Object.keys(state.edits || {}).length;
    const addedCount = (state.addedTracks || []).length;
    const removedCount = (state.removedTrackIds || []).length;
    const r2Count = (state.r2PendingDelete || []).length;

    if (dom.manageChangesSummary) {
      dom.manageChangesSummary.textContent =
        `${editedCount} editadas · ${addedCount} agregadas · ${removedCount} quitadas · ${r2Count} pendientes en R2`;
    }

    if (dom.manageBadgesRow) {
      dom.manageBadgesRow.innerHTML = `
        <span class="changes-badge">Editadas: ${editedCount}</span>
        <span class="changes-badge">Agregadas: ${addedCount}</span>
        <span class="changes-badge">Quitadas: ${removedCount}</span>
        <span class="changes-badge">Borrar R2: ${r2Count}</span>
      `;
    }

    if (dom.r2PendingCountLabel) dom.r2PendingCountLabel.textContent = `${r2Count} objetos marcados`;
    if (dom.r2PendingList) {
      dom.r2PendingList.innerHTML = "";
      if (r2Count === 0) {
        dom.r2PendingList.innerHTML = '<div class="section-meta">No hay objetos pendientes de borrar en R2.</div>';
      } else {
        state.r2PendingDelete.forEach((item) => {
          const row = document.createElement("div");
          row.className = "pending-item-row";
          row.innerHTML = `
            <div class="pending-item-main">
              <div class="pending-item-title">${escapeHtml(item.titulo || item.key)}</div>
              <div class="pending-item-sub">key: ${escapeHtml(item.key)}</div>
            </div>
          `;
          dom.r2PendingList.appendChild(row);
        });
      }
    }

    if (dom.removedTracksCountLabel) dom.removedTracksCountLabel.textContent = `${removedCount} canciones quitadas`;
    if (dom.removedTracksList) {
      dom.removedTracksList.innerHTML = "";
      if (removedCount === 0) {
        dom.removedTracksList.innerHTML = '<div class="section-meta">Ninguna canción quitada del catálogo.</div>';
      } else {
        state.removedTrackIds.forEach((rid) => {
          const orig = state.baseCatalog.find((t) => normalizeId(t.id) === rid);
          const row = document.createElement("div");
          row.className = "pending-item-row";
          const main = document.createElement("div");
          main.className = "pending-item-main";
          main.innerHTML = `
            <div class="pending-item-title">${escapeHtml(orig ? orig.titulo : rid)}</div>
            <div class="pending-item-sub">${escapeHtml(orig ? orig.artista : "ID quitado")}</div>
          `;
          const restoreBtn = document.createElement("button");
          restoreBtn.type = "button";
          restoreBtn.className = "btn-link-sm";
          restoreBtn.textContent = "Restaurar";
          restoreBtn.onclick = () => restoreRemovedTrack(rid);
          row.appendChild(main);
          row.appendChild(restoreBtn);
          dom.removedTracksList.appendChild(row);
        });
      }
    }
  });
}

function renderAllViews() {
  updateChangesBadges();
  renderHomeView();
  renderSearchView();
  renderLibraryView();
}

function renderTrackListsHighlight() {
  safeCall(() => {
    const current = getCurrentTrack();
    const activeId = current ? current.id : "";
    document.querySelectorAll(".track-row").forEach((row) => {
      row.classList.toggle("is-playing", row.dataset.trackId === activeId);
    });
  });
}

function updateLikeButtonsUI() {
  safeCall(() => {
    const current = getCurrentTrack();
    const liked = current ? isLiked(current.id) : false;

    if (dom.miniBtnLike) {
      dom.miniBtnLike.textContent = liked ? "♥" : "♡";
      dom.miniBtnLike.classList.toggle("liked", liked);
    }
    if (dom.fullBtnLike) {
      dom.fullBtnLike.textContent = liked ? "♥" : "♡";
      dom.fullBtnLike.classList.toggle("liked", liked);
    }
  });
}

function renderPlayerChrome() {
  safeCall(() => {
    const current = getCurrentTrack();
    if (!current) {
      if (dom.miniPlayer) dom.miniPlayer.classList.add("hidden");
      return;
    }

    if (dom.miniPlayer) dom.miniPlayer.classList.remove("hidden");
    if (dom.miniTitle) dom.miniTitle.textContent = current.titulo;
    if (dom.miniArtist) dom.miniArtist.textContent = current.artista;

    const playGlyph = state.isPlaying ? "❚❚" : "▶";
    if (dom.miniBtnPlay) dom.miniBtnPlay.textContent = playGlyph;
    if (dom.fullBtnPlay) dom.fullBtnPlay.textContent = playGlyph;

    document.querySelectorAll('[data-cover-role="mini"], [data-cover-role="full"]').forEach((slot) => {
      syncCoverFrame(slot, current);
    });

    if (dom.fullContextLabel) dom.fullContextLabel.textContent = state.contextLabel;
    if (dom.fullTitle) dom.fullTitle.textContent = current.titulo;
    if (dom.fullArtist) dom.fullArtist.textContent = current.artista;
    if (dom.fullAlbum) dom.fullAlbum.textContent = current.album;

    if (dom.fullBtnShuffle) dom.fullBtnShuffle.classList.toggle("active", state.shuffle);
    if (dom.fullBtnRepeat) {
      dom.fullBtnRepeat.classList.toggle("active", state.repeatMode !== "off");
      dom.fullBtnRepeat.textContent = state.repeatMode === "one" ? "↺1" : "↻";
    }

    const isSaved = state.cachedTrackIds.has(current.id);
    if (dom.fullBtnDownload) {
      dom.fullBtnDownload.textContent = isSaved ? "✓ Guardada offline" : "⬇ Guardar offline";
      dom.fullBtnDownload.classList.toggle("active", isSaved);
    }

    updateLikeButtonsUI();
    updateAwakeButton();
    updateAudioPill();
  });
}

function updateFullPlayerUI() {
  renderPlayerChrome();
  renderQueueList();
  updateProgressUI();
}

function renderQueueList() {
  safeCall(() => {
    if (!dom.fullQueueList) return;
    if (dom.queueCountLabel) {
      dom.queueCountLabel.textContent = `${state.queue.length} ${state.queue.length === 1 ? "pista" : "pistas"}`;
    }
    dom.fullQueueList.innerHTML = "";

    state.queue.forEach((trackId, idx) => {
      const tr = getTrackById(trackId);
      if (!tr) return;

      const item = document.createElement("div");
      item.className = `queue-item-row ${idx === state.currentIndex ? "current" : ""}`.trim();

      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "queue-item-play";
      playBtn.innerHTML = `
        <div class="queue-item-title">${escapeHtml(tr.titulo)}</div>
        <div class="queue-item-artist">${escapeHtml(tr.artista)}</div>
      `;
      playBtn.onclick = () => loadTrackAtIndex(idx, true, 0);

      item.appendChild(playBtn);

      if (idx !== state.currentIndex) {
        const remBtn = document.createElement("button");
        remBtn.type = "button";
        remBtn.className = "icon-btn";
        remBtn.title = "Quitar de la cola";
        remBtn.textContent = "✕";
        remBtn.onclick = (ev) => {
          ev.stopPropagation();
          removeQueueItemAt(idx);
        };
        item.appendChild(remBtn);
      }

      dom.fullQueueList.appendChild(item);
    });
  });
}

function updateProgressUI() {
  safeCall(() => {
    const cur = audioEl.currentTime || 0;
    const dur = audioEl.duration;
    const pct = Number.isFinite(dur) && dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;

    if (dom.miniProgressFill) {
      dom.miniProgressFill.style.width = `${pct}%`;
    }
    if (!state.isSeeking) {
      if (dom.fullProgressFill) dom.fullProgressFill.style.width = `${pct}%`;
      if (dom.fullProgressThumb) dom.fullProgressThumb.style.left = `${pct}%`;
    }
    if (dom.fullCurrentTime) dom.fullCurrentTime.textContent = formatTime(cur);
    if (dom.fullDurationTime) dom.fullDurationTime.textContent = formatTime(dur);
    if (dom.fullProgressTrack) {
      dom.fullProgressTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
    }
  });
}

function setupScrubberInteractions() {
  safeCall(() => {
    if (!dom.fullProgressTrack) return;

    function calcRatioFromClientX(clientX) {
      const rect = dom.fullProgressTrack.getBoundingClientRect();
      if (!rect.width) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    }

    function applyVisualScrub(ratio) {
      const pct = ratio * 100;
      if (dom.fullProgressFill) dom.fullProgressFill.style.width = `${pct}%`;
      if (dom.fullProgressThumb) dom.fullProgressThumb.style.left = `${pct}%`;
      if (Number.isFinite(audioEl.duration) && audioEl.duration > 0 && dom.fullCurrentTime) {
        dom.fullCurrentTime.textContent = formatTime(ratio * audioEl.duration);
      }
    }

    function commitSeek(ratio) {
      if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
        audioEl.currentTime = ratio * audioEl.duration;
        updateProgressUI();
        updateMediaSessionPosition();
      }
    }

    dom.fullProgressTrack.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try {
        dom.fullProgressTrack.setPointerCapture(e.pointerId);
      } catch (_) {}
      state.isSeeking = true;
      const ratio = calcRatioFromClientX(e.clientX);
      applyVisualScrub(ratio);
    });

    dom.fullProgressTrack.addEventListener("pointermove", (e) => {
      if (!state.isSeeking) return;
      const ratio = calcRatioFromClientX(e.clientX);
      applyVisualScrub(ratio);
    });

    function finishPointerSeek(e) {
      if (!state.isSeeking) return;
      const ratio = calcRatioFromClientX(e.clientX);
      state.isSeeking = false;
      commitSeek(ratio);
    }

    dom.fullProgressTrack.addEventListener("pointerup", finishPointerSeek);
    dom.fullProgressTrack.addEventListener("pointercancel", finishPointerSeek);
  });
}

function switchView(viewName) {
  safeCall(() => {
    const validView = ["home", "search", "library"].includes(viewName) ? viewName : "home";
    state.activeView = validView;

    if (dom.viewHome) dom.viewHome.classList.toggle("active", validView === "home");
    if (dom.viewSearch) dom.viewSearch.classList.toggle("active", validView === "search");
    if (dom.viewLibrary) dom.viewLibrary.classList.toggle("active", validView === "library");

    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === validView);
    });
    document.querySelectorAll(".mobile-nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === validView);
    });

    const titles = { home: "Inicio", search: "Buscar", library: "Tu biblioteca" };
    if (dom.mobileHeaderTitle) dom.mobileHeaderTitle.textContent = titles[validView] || "Dainer Music";

    if (validView === "home") renderHomeView();
    if (validView === "search") renderSearchView();
    if (validView === "library") renderLibraryView();

    if (dom.mainContent) dom.mainContent.scrollTop = 0;
  });
}

function openFullPlayer() {
  safeCall(() => {
    const current = getCurrentTrack();
    if (!current && state.catalog.length > 0) {
      startPlayback(state.catalog.map((t) => t.id), 0, "Catálogo Principal", true);
    }
    renderPlayerChrome();
    renderQueueList();
    updateProgressUI();
    if (dom.fullPlayer) dom.fullPlayer.classList.remove("hidden");
  });
}

function closeFullPlayer() {
  safeCall(() => {
    if (dom.fullPlayer) dom.fullPlayer.classList.add("hidden");
  });
}

function openTrackActionModal(trackId) {
  safeCall(() => {
    const track = getTrackById(trackId);
    if (!track || !dom.modalTrackActions) return;
    state.actionTargetTrackId = track.id;
    if (dom.actionSheetTitle) dom.actionSheetTitle.textContent = track.titulo;
    if (dom.actionSheetSubtitle) dom.actionSheetSubtitle.textContent = `${track.artista} · ${track.album}`;
    dom.modalTrackActions.classList.remove("hidden");
  });
}

function openPlaylistPickerModal(trackIdOrIds) {
  safeCall(() => {
    const ids = (Array.isArray(trackIdOrIds) ? trackIdOrIds : [trackIdOrIds]).map(normalizeId).filter(Boolean);
    if (ids.length === 0 || !dom.modalPlaylistPicker) return;
    const id = ids[0];
    state.pickerTargetTrackId = id;
    state.pickerTargetTrackIds = ids;
    const bucket = getActiveBucket();
    if (dom.pickerPlaylistList) {
      dom.pickerPlaylistList.innerHTML = "";
      if (bucket.playlists.length === 0) {
        dom.pickerPlaylistList.innerHTML = '<div class="section-meta">No tienes playlists todavía. Crea una abajo.</div>';
      } else {
        bucket.playlists.forEach((pl) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "action-row-btn";
          btn.textContent = `${pl.name} (${pl.trackIds.length})`;
          btn.onclick = () => {
            if (ids.length > 1) addTracksToPlaylist(pl.id, ids);
            else addTrackToPlaylist(pl.id, id);
            dom.modalPlaylistPicker.classList.add("hidden");
            if (state.selectMode) setSelectMode(false);
          };
          dom.pickerPlaylistList.appendChild(btn);
        });
      }
    }
    dom.modalPlaylistPicker.classList.remove("hidden");
  });
}

function renderProfilesModal() {
  safeCall(() => {
    if (!dom.profilesList) return;
    dom.profilesList.innerHTML = "";
    state.profiles.forEach((prof) => {
      const card = document.createElement("div");
      card.className = `profile-row-card ${prof.id === state.activeProfileId ? "active" : ""}`.trim();

      const left = document.createElement("div");
      left.style.flex = "1";
      left.style.cursor = "pointer";
      left.innerHTML = `<strong>${escapeHtml(prof.name)}</strong>${prof.id === state.activeProfileId ? ' <span class="section-meta">(Activo)</span>' : ""}`;
      left.onclick = () => {
        switchProfile(prof.id);
        if (dom.modalProfiles) dom.modalProfiles.classList.add("hidden");
      };

      const right = document.createElement("div");
      right.className = "detail-actions";

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "btn-ghost-sm";
      renameBtn.textContent = "Renombrar";
      renameBtn.onclick = (ev) => {
        ev.stopPropagation();
        const nextName = prompt("Nuevo nombre para el perfil:", prof.name);
        if (nextName && nextName.trim()) {
          renameProfile(prof.id, nextName.trim());
        }
      };

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-ghost-sm btn-danger-subtle";
      delBtn.textContent = "Eliminar";
      delBtn.onclick = (ev) => {
        ev.stopPropagation();
        deleteProfile(prof.id);
      };

      right.appendChild(renameBtn);
      right.appendChild(delBtn);
      card.appendChild(left);
      card.appendChild(right);
      dom.profilesList.appendChild(card);
    });
  });
}

function closeAllModals() {
  safeCall(() => {
    if (dom.modalGroupDetail) dom.modalGroupDetail.classList.add("hidden");
    if (dom.modalEditTrack) dom.modalEditTrack.classList.add("hidden");
    if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
    if (dom.modalPlaylistPicker) dom.modalPlaylistPicker.classList.add("hidden");
    if (dom.modalProfiles) dom.modalProfiles.classList.add("hidden");
    if (dom.modalAudio) dom.modalAudio.classList.add("hidden");
  });
}

/* ===================== Vigilante: la música no debe pararse sola ===================== */
// state.wantPlay es "el usuario quiere que suene". Solo se apaga cuando el usuario pausa (botón,
// pantalla de bloqueo, auriculares), el temporizador termina o se acaba la cola.
// Si el audio se detiene por cualquier otra causa, se reanuda solo.
function scheduleAutoResume() {
  if (!state.wantPlay) return;
  const now = Date.now();
  state.lastResumeTries = state.lastResumeTries.filter((t) => now - t < 20000);
  if (state.lastResumeTries.length >= 3) return; // evita pelear con una llamada u otra app
  state.lastResumeTries.push(now);
  setTimeout(() => {
    if (!state.wantPlay || state.switching || !audioEl.paused || !audioEl.getAttribute("src")) return;
    resumeAudioFx();
    const p = audioEl.play();
    if (p && typeof p.then === "function") {
      p.then(() => setPlayingState(true), () => {});
    }
  }, 500);
}

let lastWatchdogFix = 0;
let watchdogFails = 0;
function watchdogTick() {
  if (!state.wantPlay || state.switching || state.queue.length === 0 || state.currentIndex < 0) return;
  if (!audioEl.paused && !audioEl.ended) {
    lastWatchdogFix = 0;
    watchdogFails = 0;
    return;
  }
  // Si play() es rechazado varias veces seguidas (llamada, otra app con el audio), se deja de insistir
  // hasta que el usuario vuelva a la app o pulse play.
  if (watchdogFails >= 6) return;
  const now = Date.now();
  if (now - lastWatchdogFix < 3000) return;
  lastWatchdogFix = now;

  const dur = audioEl.duration;
  const nearEnd = Number.isFinite(dur) && dur > 0 && dur - audioEl.currentTime < 1.5;
  if (audioEl.ended || nearEnd) {
    // Se perdió el evento "ended": se pasa a la siguiente canción.
    playNextTrack(true);
    return;
  }
  if (!audioEl.getAttribute("src") || audioEl.error) {
    const pos = audioEl.error && Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0;
    loadTrackAtIndex(state.currentIndex, true, pos, { isRetry: true, noSwap: true });
    return;
  }
  resumeAudioFx();
  const p = audioEl.play();
  if (p && typeof p.then === "function") {
    p.then(() => { watchdogFails = 0; setPlayingState(true); }, () => { watchdogFails += 1; });
  }
}

// Los dos <audio> comparten los mismos oyentes; cada oyente solo actúa si su elemento es el que suena ahora.
function bindAudioElement(el) {
  const isActive = () => el === audioEl;

  el.addEventListener("timeupdate", () => {
    if (!isActive()) return;
    if (state.sleep.mode === "time") sleepTick();
    updateProgressUI();
    updateMediaSessionPosition();
    if (!state.preloadChecked && el.currentTime > 5) {
      state.preloadChecked = true;
      ensurePreload();
    }
  });

  el.addEventListener("loadedmetadata", () => {
    if (el.crossOrigin) audioFx.corsOk = true; // el archivo cargó bien con CORS
    if (!isActive()) return;
    updateProgressUI();
    updateMediaSessionPosition();
  });

  el.addEventListener("canplaythrough", () => {
    if (!isActive() || state.preloadChecked) return;
    state.preloadChecked = true;
    ensurePreload();
  });

  // La interfaz sigue SIEMPRE al <audio> real: llamadas, auriculares, otra app, etc.
  el.addEventListener("play", () => {
    if (!isActive()) return;
    setPlayingState(true);
  });

  el.addEventListener("playing", () => {
    if (!isActive()) return;
    state.consecutiveErrors = 0;
    setPlayingState(true);
  });

  el.addEventListener("pause", () => {
    // Al terminar la pista el navegador también emite "pause"; "ended" se encarga de ese caso.
    if (!isActive() || el.ended || state.switching) return;
    setPlayingState(false);
    scheduleAutoResume();
  });

  el.addEventListener("ended", () => {
    if (!isActive()) return;
    playNextTrack(true);
  });

  el.addEventListener("waiting", () => {
    if (!isActive() || state.offlineMode || state.switching) return;
    if (el.currentTime > 0) showToast("Cargando señal de audio...");
  });

  el.addEventListener("stalled", () => {
    if (!isActive() || state.offlineMode || state.switching) return;
    if (el.currentTime > 0) showToast("Microcorte de red, reintentando...");
  });

  el.addEventListener("ratechange", () => {
    if (isActive()) updateMediaSessionPosition();
  });

  el.addEventListener("error", () => {
    if (isActive()) handleActiveAudioError();
    else handleStandbyAudioError(el);
  });
}

function bindAudioEvents() {
  safeCall(() => {
    bindAudioElement(audioEl);
    bindAudioElement(standbyEl);
    setInterval(watchdogTick, 2000);

    window.addEventListener("online", () => {
      showToast("Conexión restablecida");
      ensurePreload();
    });

    window.addEventListener("offline", () => {
      showToast("Sin conexión · Modo local disponible");
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        watchdogFails = 0;
        lastWatchdogFix = 0;
        setTimeout(() => { try { watchdogTick(); } catch (_) {} }, 300);
        syncPlayingStateFromAudio();
        updateProgressUI();
        updateMediaSessionPlaybackState();
        updateMediaSessionPosition();
        renderPlayerChrome();
        requestWakeLock();
        resumeAudioFx();
      } else {
        saveSessionState();
      }
    });

    window.addEventListener("beforeunload", () => {
      saveSessionState();
    });

    document.addEventListener("pointerdown", unlockAudioElements, { once: true, passive: true });
  });
}

function bindById(id, eventName, handler) {
  safeCall(() => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener(eventName, (ev) => {
        safeCall(() => handler(ev, el));
      });
    }
  });
}

function bindUIEvents() {
  safeCall(() => {
    document.addEventListener("click", (e) => {
      safeCall(() => {
        const target = e.target;
        if (!target || typeof target.closest !== "function") return;

        const backdrop = target.classList && target.classList.contains("modal-backdrop") ? target : null;
        if (backdrop) {
          backdrop.classList.add("hidden");
          return;
        }

        const navBtn = target.closest(".nav-btn, .mobile-nav-btn");
        if (navBtn && navBtn.dataset.view) {
          switchView(navBtn.dataset.view);
          return;
        }

        const filterPill = target.closest(".filter-pill");
        if (filterPill && filterPill.dataset.filter) {
          document.querySelectorAll(".filter-pill").forEach((p) => p.classList.remove("active"));
          filterPill.classList.add("active");
          state.searchFilter = filterPill.dataset.filter;
          renderSearchView();
          return;
        }

        const libTab = target.closest(".lib-tab");
        if (libTab && libTab.dataset.libtab) {
          state.activeLibraryTab = libTab.dataset.libtab;
          state.selectedPlaylistId = null;
          renderLibraryView();
          return;
        }
      });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeAllModals();
        if (dom.fullPlayer && !dom.fullPlayer.classList.contains("hidden")) {
          closeFullPlayer();
        }
      }
    });

    if (dom.searchInput) {
      dom.searchInput.addEventListener("input", (e) => {
        safeCall(() => {
          state.searchQuery = e.target.value;
          renderSearchView();
        });
      });
    }

    bindById("btn-clear-search", "click", () => {
      state.searchQuery = "";
      if (dom.searchInput) dom.searchInput.value = "";
      renderSearchView();
    });

    bindById("btn-back-to-playlists", "click", () => {
      state.selectedPlaylistId = null;
      renderLibraryView();
    });

    const openNewPlaylistPrompt = () => {
      const name = prompt("Nombre de la nueva playlist:");
      if (name && name.trim()) {
        createPlaylist(name.trim());
      }
    };
    bindById("btn-create-playlist-lib", "click", openNewPlaylistPrompt);
    bindById("btn-new-playlist-sidebar", "click", openNewPlaylistPrompt);

    bindById("btn-play-all-home", "click", () =>
      startPlayback(state.catalog.map((t) => t.id), 0, "Todas las pistas", true)
    );
    bindById("btn-shuffle-all-home", "click", () => {
      const sh = buildShuffledQueue(state.catalog.map((t) => t.id));
      startPlayback(sh, 0, "Aleatorio", true);
    });

    const goManageTab = () => {
      state.activeLibraryTab = "manage";
      state.selectedPlaylistId = null;
      switchView("library");
    };
    bindById("btn-open-catalog-mobile", "click", goManageTab);
    bindById("btn-open-catalog-desktop", "click", goManageTab);
    bindById("btn-open-catalog-lib", "click", goManageTab);

    ["btn-download-all-sidebar", "btn-download-all-home", "btn-download-all-lib", "btn-download-all-offline"].forEach((id) => {
      bindById(id, "click", () => downloadAllTracks());
    });

    ["btn-clear-cache-sidebar", "btn-clear-cache-lib", "btn-clear-cache-panel"].forEach((id) => {
      bindById(id, "click", () => clearAudioCache());
    });

    if (dom.toggleOfflineSidebar) {
      dom.toggleOfflineSidebar.addEventListener("change", (e) => setOfflineMode(e.target.checked));
    }
    if (dom.toggleOfflineMobile) {
      dom.toggleOfflineMobile.addEventListener("change", (e) => setOfflineMode(e.target.checked));
    }

    bindById("mini-player-expand-btn", "click", openFullPlayer);
    bindById("full-btn-minimize", "click", closeFullPlayer);
    bindById("mini-btn-play", "click", () => togglePlayPause());
    bindById("full-btn-play", "click", () => togglePlayPause());
    bindById("mini-btn-next", "click", () => playNextTrack(false));
    bindById("full-btn-next", "click", () => playNextTrack(false));
    bindById("full-btn-prev", "click", () => playPrevTrack());
    bindById("full-btn-shuffle", "click", () => toggleShuffleMode());
    bindById("full-btn-repeat", "click", () => cycleRepeatMode());

    bindById("mini-btn-like", "click", () => {
      const cur = getCurrentTrack();
      if (cur) toggleLike(cur.id);
    });
    bindById("full-btn-like", "click", () => {
      const cur = getCurrentTrack();
      if (cur) toggleLike(cur.id);
    });

    bindById("full-btn-download", "click", () => {
      const cur = getCurrentTrack();
      if (cur) toggleTrackDownload(cur.id);
    });
    bindById("full-btn-playlist", "click", () => {
      const cur = getCurrentTrack();
      if (cur) openPlaylistPickerModal(cur.id);
    });
    bindById("full-btn-edit", "click", () => {
      const cur = getCurrentTrack();
      if (cur) openEditTrackModal(cur.id);
    });
    bindById("full-btn-options", "click", () => {
      const cur = getCurrentTrack();
      if (cur) openTrackActionModal(cur.id);
    });
    bindById("btn-clear-queue-upcoming", "click", () => clearUpcomingQueue());
    bindById("full-btn-awake", "click", toggleKeepAwake);

    bindById("btn-close-group-modal", "click", () => {
      if (dom.modalGroupDetail) dom.modalGroupDetail.classList.add("hidden");
    });
    bindById("btn-close-edit-modal", "click", () => {
      if (dom.modalEditTrack) dom.modalEditTrack.classList.add("hidden");
    });
    bindById("btn-close-action-modal", "click", () => {
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
    });
    bindById("btn-close-picker-modal", "click", () => {
      if (dom.modalPlaylistPicker) dom.modalPlaylistPicker.classList.add("hidden");
    });
    bindById("btn-close-profiles-modal", "click", () => {
      if (dom.modalProfiles) dom.modalProfiles.classList.add("hidden");
    });

    if (dom.formEditTrack) {
      dom.formEditTrack.addEventListener("submit", saveEditedTrack);
    }
    bindById("btn-revert-track-meta", "click", revertTrackEdit);

    bindById("action-btn-play-next", "click", () => {
      if (state.actionTargetTrackId) playNextInQueue(state.actionTargetTrackId);
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
    });
    bindById("action-btn-like", "click", () => {
      if (state.actionTargetTrackId) toggleLike(state.actionTargetTrackId);
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
    });
    bindById("action-btn-playlist", "click", () => {
      const id = state.actionTargetTrackId;
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
      if (id) openPlaylistPickerModal(id);
    });
    bindById("action-btn-edit", "click", () => {
      const id = state.actionTargetTrackId;
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
      if (id) openEditTrackModal(id);
    });
    bindById("action-btn-download", "click", () => {
      const id = state.actionTargetTrackId;
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
      if (id) toggleTrackDownload(id);
    });
    bindById("action-btn-remove-catalog", "click", () => {
      if (state.actionTargetTrackId) {
        removeTrackFromCatalog(state.actionTargetTrackId, false);
      }
    });
    bindById("action-btn-remove-and-r2", "click", () => {
      if (state.actionTargetTrackId) {
        removeTrackFromCatalog(state.actionTargetTrackId, true);
      }
    });

    if (dom.formQuickPlaylist) {
      dom.formQuickPlaylist.addEventListener("submit", (e) => {
        e.preventDefault();
        const name = (dom.quickPlaylistName ? dom.quickPlaylistName.value : "").trim();
        const targetIds = state.pickerTargetTrackIds.length ? state.pickerTargetTrackIds : [state.pickerTargetTrackId].filter(Boolean);
        if (!name || targetIds.length === 0) return;
        const created = createPlaylist(name);
        if (created) {
          if (targetIds.length > 1) addTracksToPlaylist(created.id, targetIds);
          else addTrackToPlaylist(created.id, targetIds[0]);
        }
        if (state.selectMode) setSelectMode(false);
        if (dom.quickPlaylistName) dom.quickPlaylistName.value = "";
        if (dom.modalPlaylistPicker) dom.modalPlaylistPicker.classList.add("hidden");
      });
    }

    const openProfiles = () => {
      renderProfilesModal();
      if (dom.modalProfiles) dom.modalProfiles.classList.remove("hidden");
    };
    bindById("btn-open-profiles-mobile", "click", openProfiles);
    bindById("btn-open-profiles-sidebar", "click", openProfiles);

    if (dom.formCreateProfile) {
      dom.formCreateProfile.addEventListener("submit", (e) => {
        e.preventDefault();
        createProfile(dom.newProfileName ? dom.newProfileName.value : "");
        if (dom.newProfileName) dom.newProfileName.value = "";
      });
    }

    if (dom.formAddTrack) {
      dom.formAddTrack.addEventListener("submit", handleAddTrackSubmit);
    }

    bindById("btn-export-canciones", "click", exportCancionesJson);
    bindById("btn-export-portadas", "click", exportPortadasJson);
    bindById("btn-export-listas", "click", () => exportListasJson());
    bindById("btn-export-borrar-r2", "click", exportBorrarR2Json);
    bindById("btn-export-full-backup", "click", exportFullBackupJson);
    bindById("btn-clear-r2-pending", "click", clearR2PendingList);

    bindById("btn-reload-remote-catalog", "click", async () => {
      showToast("Actualizando catálogo...");
      await loadCatalogAndCovers(true);
      await refreshCachedTrackIds();
      renderAllViews();
      renderPlayerChrome();
      showToast("Catálogo actualizado");
    });

    bindById("input-merge-canciones", "change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        mergeExternalCatalogJson(parsed);
      } catch (_) {
        showToast("Error al leer JSON de canciones");
      }
      e.target.value = "";
    });

    bindById("input-import-portadas", "change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        applyPortadasSource(parsed);
        rebuildEffectiveCatalog();
        renderAllViews();
        renderPlayerChrome();
        showToast("portadas.json aplicado");
      } catch (_) {
        showToast("Error al leer portadas.json");
      }
      e.target.value = "";
    });

    bindById("input-import-listas", "change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        importListasJson(parsed);
      } catch (_) {
        showToast("Error al leer listas.json");
      }
      e.target.value = "";
    });

    bindById("input-import-backup", "change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        importFullBackupJson(parsed);
      } catch (_) {
        showToast("Error al restaurar respaldo");
      }
      e.target.value = "";
    });
  });
}

function registerServiceWorker() {
  safeCall(() => {
    if ("serviceWorker" in navigator) {
      const doRegister = () => {
        navigator.serviceWorker.register("./sw.js", { scope: "./" })
          .then((reg) => {
            reg.addEventListener("updatefound", () => {
              const installing = reg.installing;
              if (!installing) return;
              installing.addEventListener("statechange", () => {
                if (installing.state === "installed" && navigator.serviceWorker.controller) {
                  showToast("Nueva versión lista · Recarga para actualizar");
                }
              });
            });
          })
          .catch(() => {});
      };
      // Si la página ya terminó de cargar, el evento "load" ya pasó y nunca volvería a dispararse.
      if (document.readyState === "complete") {
        doRegister();
      } else {
        window.addEventListener("load", doRegister, { once: true });
      }
    }
  });
}

// Pide al navegador que NO borre los datos de la app (canciones descargadas y archivos offline)
// cuando el teléfono necesite espacio.
function requestPersistentStorage() {
  safeCall(() => {
    if (navigator.storage && navigator.storage.persist && navigator.storage.persisted) {
      navigator.storage.persisted()
        .then((already) => (already ? true : navigator.storage.persist()))
        .catch(() => {});
    }
  });
}

async function initApp() {
  applyAudioPrefsToElements();
  registerServiceWorker();
  requestPersistentStorage();
  buildDownloadCards();

  safeCall(() => {
    ensureProfilesInitialized();

    state.edits = loadJson(STORAGE_KEYS.EDITS, {});
    state.addedTracks = loadJson(STORAGE_KEYS.ADDED_TRACKS, []);
    state.removedTrackIds = (loadJson(STORAGE_KEYS.REMOVED_IDS, []) || []).map(normalizeId);
    state.r2PendingDelete = loadJson(STORAGE_KEYS.R2_PENDING, []);
    state.portadasMap = loadJson(STORAGE_KEYS.PORTADAS_MAP, {});
    state.offlineMode = Boolean(loadJson(STORAGE_KEYS.OFFLINE_MODE, false));
    state.keepAwake = Boolean(loadJson(STORAGE_KEYS.KEEP_AWAKE, true));

    if (dom.toggleOfflineSidebar) dom.toggleOfflineSidebar.checked = state.offlineMode;
    if (dom.toggleOfflineMobile) dom.toggleOfflineMobile.checked = state.offlineMode;
    const modeLabel = state.offlineMode ? "Activo · Solo pistas locales" : "Desactivado · Streaming + local";
    if (dom.offlineStatusText) dom.offlineStatusText.textContent = modeLabel;
    if (dom.offlineStatusMobile) dom.offlineStatusMobile.textContent = modeLabel;
  });

  bindUIEvents();
  bindAdvancedAudioUI();
  setupScrubberInteractions();
  bindAudioEvents();
  registerMediaSessionHandlers();
  updateAwakeButton();

  safeCall(() => {
    rebuildEffectiveCatalog();
    renderProfileChrome();
    renderAllViews();
    restoreSessionState();
  });

  try {
    await loadCatalogAndCovers(false);
    await refreshCachedTrackIds();
    // Descargas hechas con la versión anterior (Cache API) -> nuevo almacén. En segundo plano.
    migrateLegacyAudioCache();
  } catch (_) {}

  safeCall(() => {
    renderProfileChrome();
    renderAllViews();
    if (!state.hasUserInteractedWithPlayback) {
      restoreSessionState();
    } else {
      renderPlayerChrome();
      renderQueueList();
    }
  });
}

/* ===================== Selección múltiple de canciones ===================== */
let selectSuppressClickUntil = 0;

function syncSelectionUI() {
  safeCall(() => {
    document.body.classList.toggle("select-mode", state.selectMode);
    document.querySelectorAll(".track-row").forEach((row) => {
      row.classList.toggle("is-selected", state.selectMode && state.selectedIds.has(row.dataset.trackId));
    });
    const bar = document.getElementById("select-bar");
    if (bar) bar.classList.toggle("hidden", !state.selectMode);
    const n = state.selectedIds.size;
    const countEl = document.getElementById("select-count");
    if (countEl) countEl.textContent = n === 1 ? "1 seleccionada" : `${n} seleccionadas`;
    ["select-btn-like", "select-btn-playlist"].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.disabled = n === 0;
    });
    updateScrollRail();
  });
}

function setSelectMode(on) {
  state.selectMode = Boolean(on);
  if (!state.selectMode) state.selectedIds.clear();
  syncSelectionUI();
}

function toggleSelectTrack(trackId) {
  const id = normalizeId(trackId);
  if (!id) return;
  if (state.selectedIds.has(id)) state.selectedIds.delete(id);
  else state.selectedIds.add(id);
  syncSelectionUI();
}

function attachLongPressSelect(el, trackId) {
  let timer = 0;
  let sx = 0;
  let sy = 0;
  let longFired = false;
  const cancel = () => { if (timer) { clearTimeout(timer); timer = 0; } };
  el.addEventListener("pointerdown", (e) => {
    if (state.selectMode) return;
    sx = e.clientX;
    sy = e.clientY;
    cancel();
    timer = setTimeout(() => {
      timer = 0;
      longFired = true;
      selectSuppressClickUntil = Date.now() + 5000; // se ajusta al soltar el dedo
      setSelectMode(true);
      toggleSelectTrack(trackId);
      safeCall(() => navigator.vibrate && navigator.vibrate(18));
    }, 480);
  });
  el.addEventListener("pointermove", (e) => {
    if (timer && (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10)) cancel();
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach((ev) =>
    el.addEventListener(ev, () => {
      cancel();
      if (longFired) {
        longFired = false;
        selectSuppressClickUntil = Date.now() + 250; // solo ignora el "click" que genera soltar el dedo
      }
    })
  );
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}

function visibleTrackRowIds() {
  const modal = document.getElementById("modal-group-detail");
  const scope = modal && !modal.classList.contains("hidden") ? modal : document;
  const ids = [];
  scope.querySelectorAll(".track-row").forEach((row) => {
    if (row.offsetParent !== null && row.dataset.trackId) ids.push(row.dataset.trackId);
  });
  return ids;
}

function addTracksToPlaylist(playlistId, trackIds) {
  const bucket = getActiveBucket();
  const pl = bucket.playlists.find((p) => p.id === playlistId);
  if (!pl) return;
  let added = 0;
  trackIds.map(normalizeId).filter(Boolean).forEach((id) => {
    if (!pl.trackIds.includes(id)) {
      pl.trackIds.push(id);
      added += 1;
    }
  });
  persistProfileData();
  const dup = trackIds.length - added;
  showToast(
    added === 0
      ? `Ya estaban en "${pl.name}"`
      : `Añadidas ${added} a "${pl.name}"${dup > 0 ? ` (${dup} ya estaban)` : ""}`
  );
  renderSidebarPlaylists();
  if (state.activeView === "library") renderLibraryView();
}

function bulkLikeSelected() {
  const ids = Array.from(state.selectedIds);
  if (ids.length === 0) return;
  const bucket = getActiveBucket();
  let added = 0;
  ids.forEach((id) => {
    if (!bucket.likes.includes(id)) {
      bucket.likes.unshift(id);
      added += 1;
    }
  });
  persistProfileData();
  updateLikeButtonsUI();
  showToast(added > 0 ? `Añadidas ${added} a Me gusta` : "Ya estaban en Me gusta");
  setSelectMode(false);
  if (state.activeView === "library") renderLibraryView();
}

function initMultiSelect() {
  document.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-select-toggle]") : null;
    if (!t) return;
    setSelectMode(!state.selectMode);
  });
  bindById("select-btn-cancel", "click", () => setSelectMode(false));
  bindById("select-btn-all", "click", () => {
    const ids = visibleTrackRowIds();
    const allSelected = ids.length > 0 && ids.every((id) => state.selectedIds.has(id));
    if (allSelected) ids.forEach((id) => state.selectedIds.delete(id));
    else ids.forEach((id) => state.selectedIds.add(id));
    syncSelectionUI();
  });
  bindById("select-btn-like", "click", bulkLikeSelected);
  bindById("select-btn-playlist", "click", () => {
    if (state.selectedIds.size === 0) return;
    openPlaylistPickerModal(Array.from(state.selectedIds));
  });
  syncSelectionUI();
}

/* ===================== Respaldo rápido de playlists ===================== */
const LAST_PL_BACKUP_KEY = "dm-last-playlist-backup";

function readLastBackupMs() {
  try { return Number(localStorage.getItem(LAST_PL_BACKUP_KEY)) || 0; } catch (_) { return 0; }
}

function refreshBackupStatus() {
  safeCall(() => {
    const el = document.getElementById("playlist-backup-status");
    if (!el) return;
    const last = readLastBackupMs();
    if (!last) { el.textContent = "Sin respaldo todavía"; return; }
    const days = Math.floor((Date.now() - last) / 86400000);
    el.textContent = days <= 0 ? "Último respaldo: hoy" : `Último respaldo: hace ${days} ${days === 1 ? "día" : "días"}`;
  });
}

function backupPlaylistsNow() {
  const stamp = new Date().toISOString().slice(0, 10);
  exportListasJson(`playlists-respaldo-${stamp}.json`);
  try { localStorage.setItem(LAST_PL_BACKUP_KEY, String(Date.now())); } catch (_) {}
  refreshBackupStatus();
}

function initPlaylistBackup() {
  bindById("btn-backup-playlists", "click", backupPlaylistsNow);
  bindById("input-restore-playlists-quick", "change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      importListasJson(JSON.parse(await file.text()));
    } catch (_) {
      showToast("No se pudo leer el archivo de respaldo");
    }
    e.target.value = "";
  });
  refreshBackupStatus();
  // Recordatorio suave (una vez por sesión) si hay playlists y pasaron 14 días sin respaldar.
  try {
    if (!readLastBackupMs()) localStorage.setItem(LAST_PL_BACKUP_KEY, String(Date.now()));
  } catch (_) {}
  setTimeout(() => {
    safeCall(() => {
      const hasLists = (getActiveBucket().playlists || []).length > 0;
      const days = (Date.now() - readLastBackupMs()) / 86400000;
      if (hasLists && days >= 14) {
        showToast(`Hace ${Math.floor(days)} días que no respaldas tus playlists · Biblioteca → Playlists`);
      }
    });
  }, 7000);
}

/* ===================== Barra de desplazamiento vertical (dentro de la app) ===================== */
let updateScrollRail = () => {};

function initScrollRail() {
  const sc = document.getElementById("main-content");
  const rail = document.getElementById("scroll-rail");
  const thumb = document.getElementById("scroll-rail-thumb");
  if (!sc || !rail || !thumb) return;

  let hideTimer = 0;
  let dragging = false;
  let raf = 0;
  let travel = 1;
  let maxScroll = 1;
  let startY = 0;
  let startScroll = 0;

  const geometry = () => {
    const r = sc.getBoundingClientRect();
    let top = r.top + 8;
    let bottom = Math.min(window.innerHeight, r.bottom);
    const mini = document.getElementById("mini-player");
    if (mini && !mini.classList.contains("hidden")) bottom = Math.min(bottom, mini.getBoundingClientRect().top);
    const nav = document.getElementById("mobile-bottom-nav");
    if (nav && getComputedStyle(nav).display !== "none") bottom = Math.min(bottom, nav.getBoundingClientRect().top);
    bottom -= 8;
    return { top, height: Math.max(0, bottom - top) };
  };

  const render = () => {
    raf = 0;
    maxScroll = sc.scrollHeight - sc.clientHeight;
    const g = geometry();
    if (maxScroll < 160 || g.height < 90) {
      rail.classList.add("hidden");
      return;
    }
    rail.classList.remove("hidden");
    rail.style.top = `${g.top}px`;
    rail.style.height = `${g.height}px`;
    const thumbH = Math.max(46, Math.min(g.height, (g.height * sc.clientHeight) / sc.scrollHeight));
    travel = Math.max(1, g.height - thumbH);
    thumb.style.height = `${thumbH}px`;
    const ratio = Math.min(1, Math.max(0, sc.scrollTop / maxScroll));
    thumb.style.transform = `translateY(${(travel * ratio).toFixed(1)}px)`;
  };

  updateScrollRail = () => { if (!raf) raf = requestAnimationFrame(render); };

  const flash = () => {
    rail.classList.add("active");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (!dragging) rail.classList.remove("active"); }, 1500);
  };

  sc.addEventListener("scroll", () => { updateScrollRail(); flash(); }, { passive: true });
  window.addEventListener("resize", updateScrollRail);
  window.addEventListener("orientationchange", updateScrollRail);

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(updateScrollRail);
    ro.observe(sc);
    document.querySelectorAll(".app-view").forEach((v) => ro.observe(v));
    const mini = document.getElementById("mini-player");
    if (mini) ro.observe(mini);
  }
  if (typeof MutationObserver === "function") {
    const mo = new MutationObserver(updateScrollRail);
    mo.observe(sc, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    const mini = document.getElementById("mini-player");
    if (mini) mo.observe(mini, { attributes: true, attributeFilter: ["class"] });
  }

  thumb.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    render();
    dragging = true;
    startY = e.clientY;
    startScroll = sc.scrollTop;
    rail.classList.add("dragging", "active");
    try { thumb.setPointerCapture(e.pointerId); } catch (_) {}
    safeCall(() => navigator.vibrate && navigator.vibrate(8));
  });
  thumb.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    e.preventDefault();
    const dy = e.clientY - startY;
    sc.scrollTop = startScroll + (dy / travel) * maxScroll;
  });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    rail.classList.remove("dragging");
    try { thumb.releasePointerCapture(e.pointerId); } catch (_) {}
    flash();
  };
  thumb.addEventListener("pointerup", endDrag);
  thumb.addEventListener("pointercancel", endDrag);

  updateScrollRail();
}

safeCall(() => {
  initMultiSelect();
  initPlaylistBackup();
  initScrollRail();
});

initApp();

/* ===================== App Android (Capacitor): seguir sonando con la pantalla bloqueada ===================== */
// Solo actúa dentro de la app empaquetada. En el navegador / PWA no hace nada.
// Requiere el plugin @anuradev/capacitor-background-mode (servicio en primer plano de Android).
// DIAGNÓSTICO: los avisos "BG:" se muestran como mensajes en pantalla; se quitan cuando todo funcione.
(function setupNativeBackground() {
  const say = (msg) => { try { showToast("BG: " + msg); } catch (_) {} };
  try {
    const cap = window.Capacitor;
    if (!cap) { return; }
    const isNative = typeof cap.isNativePlatform === "function" ? cap.isNativePlatform() : false;
    if (!isNative) { return; }

    const headers = Array.isArray(cap.PluginHeaders) ? cap.PluginHeaders : [];
    const names = headers.map((h) => h && h.name).filter(Boolean);
    const header = headers.find((h) => h && /background/i.test(h.name || ""));
    const plugins = cap.Plugins || {};
    const name = header ? header.name : Object.keys(plugins).find((k) => /background/i.test(k));
    const bm = name ? plugins[name] : null;
    if (!bm) {
      setTimeout(() => say("plugin NO encontrado. Plugins: " + (names.join(", ") || "ninguno")), 2500);
      return;
    }

    let started = false;

    // CLAVE: el plugin documenta que disableWebViewOptimizations() debe llamarse CADA VEZ que la app pasa a
    // segundo plano (evento "activate" del plugin). Si solo se llama una vez al dar play (con la app visible),
    // Android pausa el WebView poco después de bloquear/minimizar: el audio actual termina, el JS ya no corre,
    // nunca se carga la siguiente canción y la notificación desaparece.
    let keepAliveTimer = 0;
    const keepAlive = () => {
      if (!started) return;
      try {
        if (typeof bm.disableWebViewOptimizations === "function") {
          const r = bm.disableWebViewOptimizations();
          if (r && typeof r.catch === "function") r.catch(() => {});
        }
      } catch (_) {}
    };
    const startKeepAliveLoop = () => {
      if (keepAliveTimer) return;
      keepAlive();
      keepAliveTimer = setInterval(() => {
        keepAlive();
        // Aprovecha para que el vigilante revise la reproducción aunque la pantalla esté apagada.
        try { watchdogTick(); } catch (_) {}
      }, 10000);
    };
    const stopKeepAliveLoop = () => {
      if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = 0; }
    };
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) startKeepAliveLoop();
      else stopKeepAliveLoop();
    });
    // Eventos propios del plugin (los nombres varían según la versión; los que no existan se ignoran).
    ["appInBackground", "activate", "background"].forEach((ev) => {
      try {
        if (typeof bm.addListener === "function") {
          const h = bm.addListener(ev, () => { startKeepAliveLoop(); });
          if (h && typeof h.catch === "function") h.catch(() => {});
        }
      } catch (_) {}
    });
    ["appInForeground", "deactivate", "foreground"].forEach((ev) => {
      try {
        if (typeof bm.addListener === "function") {
          const h = bm.addListener(ev, () => { stopKeepAliveLoop(); });
          if (h && typeof h.catch === "function") h.catch(() => {});
        }
      } catch (_) {}
    });

    const start = async () => {
      if (started) return;
      started = true;
      try {
        if (typeof bm.requestNotificationsPermission === "function") {
          const r = await bm.requestNotificationsPermission();
          say("permiso notif: " + JSON.stringify(r));
        }
      } catch (e) { say("err permiso: " + (e && e.message ? e.message : e)); }
      try {
        if (typeof bm.requestForegroundPermission === "function") await bm.requestForegroundPermission();
      } catch (e) { say("err fg: " + (e && e.message ? e.message : e)); }
      try {
        if (typeof bm.disableWebViewOptimizations === "function") await bm.disableWebViewOptimizations();
      } catch (e) { say("err webview: " + (e && e.message ? e.message : e)); }
      try {
        await bm.enable();
        say("modo segundo plano ACTIVADO (" + name + ")");
      } catch (e) { started = false; say("err enable: " + (e && e.message ? e.message : e)); }
      // Si ya estaba oculta la app cuando terminó de activarse, arranca el mantenimiento.
      if (document.hidden) startKeepAliveLoop();
      // Una sola vez: pide a Android que no restrinja la batería de la app (sin esto el sistema la duerme).
      try {
        let asked = false;
        try { asked = localStorage.getItem("dm-batt-asked") === "1"; } catch (_) {}
        if (!asked) {
          const fn = ["disableBatteryOptimizations", "requestDisableBatteryOptimizations", "requestIgnoreBatteryOptimizations"]
            .find((n) => typeof bm[n] === "function");
          if (fn) {
            try { localStorage.setItem("dm-batt-asked", "1"); } catch (_) {}
            await bm[fn]();
          }
        }
      } catch (_) {}
    };

    // Se inicia al darle play (con la app visible, como exige Android).
    // BUG corregido: los <audio> se crean con new Audio() y no están en el documento, así que sus eventos
    // "play" NUNCA llegaban a document y el servicio en primer plano podía no arrancar jamás.
    // Ahora se engancha directo a los dos <audio>, al primer toque y a setPlayingState(true).
    window.__dmStartBackground = start;
    try { audioEl.addEventListener("play", start, { once: true }); } catch (_) {}
    try { standbyEl.addEventListener("play", start, { once: true }); } catch (_) {}
    document.addEventListener("pointerdown", start, { capture: true, once: true, passive: true });
    document.addEventListener("play", start, true);
  } catch (e) {
    say("error: " + (e && e.message ? e.message : e));
  }
})();
