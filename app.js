(() => {
  "use strict";

  const R2_BASE_URL = "https://pub-af01a7fd574a4839ac70326651491603.r2.dev";
  const AUDIO_CACHE_NAME = "r2-sound-audio-v1";
  const COVER_CACHE_NAME = "r2-sound-covers-v1";

  const STORAGE_KEYS = {
    BASE_CATALOG: "r2sound_base_catalog_v1",
    EDITS: "r2sound_edits_v1",
    ADDED_TRACKS: "r2sound_added_tracks_v1",
    REMOVED_IDS: "r2sound_removed_ids_v1",
    PROFILES: "r2sound_profiles_v1",
    ACTIVE_PROFILE_ID: "r2sound_active_profile_id_v1",
    PROFILE_DATA: "r2sound_profile_data_v1",
    OFFLINE_MODE: "r2sound_offline_mode_v1",
    PIN_HASH: "r2sound_pin_hash_v1",
    PIN_UNLOCKED_SESSION: "r2sound_pin_unlocked_v1"
  };

  // =========================================================================
  // 1. ESTADO CENTRALIZADO Y REFERENCIAS DOM
  // =========================================================================
  const state = {
    rawCatalog: [],
    edits: {}, // id -> { titulo, artista, album, urlPortada }
    addedTracks: [],
    removedIds: [],
    profiles: [],
    activeProfileId: null,
    profileData: {}, // profileId -> { favorites: [], playlists: [{ id, name, trackIds: [] }], recent: [], lastTrackId, lastPosition }
    offlineMode: false,
    cachedAudioUrls: new Set(),
    cachedCoverUrls: new Set(),
    activeView: "home",
    libraryTab: "playlists",
    searchQuery: "",
    queue: [],
    queueIndex: -1,
    shuffle: false,
    shuffleBag: [],
    repeatMode: "off", // "off" | "all" | "one"
    isPlaying: false,
    isSeeking: false,
    recoveringStream: false,
    pinHash: null,
    pinUnlocked: false
  };

  const dom = {};

  function cacheDom() {
    const ids = [
      "ambientBackdrop", "navHomeDesktop", "navSearchDesktop", "navLibraryDesktop",
      "navHomeMobile", "navSearchMobile", "navLibraryMobile",
      "openProfileModalBtn", "openProfileModalMobileBtn",
      "activeProfileAvatar", "activeProfileName", "activeProfileStats",
      "activeProfileAvatarMobile", "activeProfileNameMobile",
      "offlineModeToggle", "offlineModeHint", "offlineQuickBtn", "offlineQuickState",
      "downloadAllBtn", "homeDownloadAllBtn", "clearCacheBtn", "cacheProgressText",
      "addSongBtn", "homeAddSongBtn", "mergeJsonBtn", "mergeJsonInput",
      "exportJsonBtn", "exportJsonMobileBtn", "pinSettingsBtn",
      "pendingChangesBadge", "pendingChangesBadgeMobile",
      "networkBanner", "networkStatusLabel", "greetingEyebrow",
      "recentTracksList", "recentCountLabel", "allTracksList", "catalogCountLabel",
      "searchInput", "clearSearchBtn", "searchSectionTitle", "searchResultCount", "searchResultsList",
      "createPlaylistBtn", "libraryContent",
      "miniPlayer", "expandPlayerBtn", "miniCoverWrap", "miniTitle", "miniArtist",
      "miniPrevBtn", "miniPlayPauseBtn", "miniNextBtn", "miniProgressFill",
      "fullPlayer", "fullPlayerBackdrop", "collapsePlayerBtn", "fullAlbumLabel",
      "fullTrackActionsBtn", "fullCoverBox", "fullTitle", "fullArtist", "fullPlaybackHint",
      "fullFavBtn", "fullAddPlaylistBtn", "fullDownloadBtn",
      "seekSlider", "currentTimeLabel", "durationTimeLabel",
      "shuffleBtn", "fullPrevBtn", "fullPlayPauseBtn", "fullNextBtn", "repeatBtn",
      "queueCountLabel", "queueList",
      "trackActionSheet", "actionSheetTitle", "actionSheetSubtitle", "trackActionButtons",
      "appModal", "appModalTitle", "appModalBody",
      "toastContainer", "audioEngine"
    ];
    ids.forEach((id) => {
      dom[id] = document.getElementById(id);
    });
  }

  // =========================================================================
  // 2. UTILIDADES, NORMALIZACIÓN Y PERSISTENCIA
  // =========================================================================
  function showToast(message, type = "info") {
    if (!dom.toastContainer) return;
    const el = document.createElement("div");
    el.className = `toast ${type === "error" ? "error" : ""}`;
    el.textContent = message;
    dom.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function normalizeAudioUrl(rawUrl) {
    const val = String(rawUrl || "").trim();
    if (!val) return "";
    if (/^https?:\/\//i.test(val)) return val;
    const cleanPath = val.replace(/^\/+/, "");
    return `${R2_BASE_URL}/${encodeURI(cleanPath).replace(/%25/g, "%")}`;
  }

  function normalizeCoverUrl(rawUrl) {
    const val = String(rawUrl || "").trim();
    if (!val) return "";
    if (/^https?:\/\//i.test(val)) return val;
    if (val.startsWith("data:") || val.startsWith("blob:")) return val;
    const cleanPath = val.replace(/^\/+/, "");
    return `${R2_BASE_URL}/${encodeURI(cleanPath).replace(/%25/g, "%")}`;
  }

  function getInitials(text) {
    const words = String(text || "♪").trim().split(/\s+/).filter(Boolean);
    if (!words.length) return "♪";
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&")
      .replace(/</g, "<")
      .replace(/>/g, ">")
      .replace(/"/g, """)
      .replace(/'/g, "'");
  }

  function readStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      console.warn("Error guardando en localStorage:", err);
    }
  }

  async function hashPin(pin) {
    const enc = new TextEncoder().encode(`r2sound-salt:${pin}`);
    const buf = await crypto.subtle.digest("SHA-256", enc);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  function makeTrackId(item, fallbackIdx = 0) {
    if (item && item.id !== undefined && item.id !== null && String(item.id).trim() !== "") {
      return String(item.id).trim();
    }
    const base = normalizeAudioUrl(item?.urlAudio) || `${item?.titulo || "track"}-${fallbackIdx}`;
    let h = 2166136261;
    for (let i = 0; i < base.length; i++) {
      h ^= base.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `trk_${(h >>> 0).toString(16)}`;
  }

  function sanitizeRawTrack(item, idx = 0) {
    const clean = { ...(item || {}) };
    clean.id = makeTrackId(clean, idx);
    clean.titulo = String(clean.titulo || clean.title || "Sin título").trim() || "Sin título";
    clean.artista = String(clean.artista || clean.artist || "Artista desconocido").trim() || "Artista desconocido";
    clean.album = String(clean.album || clean.albumName || "Álbum general").trim() || "Álbum general";
    clean.urlAudio = normalizeAudioUrl(clean.urlAudio || clean.url || "");
    clean.urlPortada = normalizeCoverUrl(clean.urlPortada || clean.cover || "");
    return clean;
  }

  // =========================================================================
  // 3. PERFILES DE USUARIO Y ESPACIOS INDEPENDIENTES
  // =========================================================================
  function ensureDefaultProfile() {
    if (!Array.isArray(state.profiles) || state.profiles.length === 0) {
      const defId = "perfil_principal";
      state.profiles = [{ id: defId, name: "Perfil Principal" }];
      state.activeProfileId = defId;
    }
    if (!state.profiles.some((p) => p.id === state.activeProfileId)) {
      state.activeProfileId = state.profiles[0].id;
    }
    state.profiles.forEach((p) => {
      if (!state.profileData[p.id]) {
        state.profileData[p.id] = {
          favorites: [],
          playlists: [{ id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: "Favoritos del carro", trackIds: [] }],
          recent: [],
          lastTrackId: null,
          lastPosition: 0
        };
      }
    });
    persistProfiles();
  }

  function persistProfiles() {
    writeStorage(STORAGE_KEYS.PROFILES, state.profiles);
    writeStorage(STORAGE_KEYS.ACTIVE_PROFILE_ID, state.activeProfileId);
    writeStorage(STORAGE_KEYS.PROFILE_DATA, state.profileData);
  }

  function getActiveProfile() {
    return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
  }

  function getActiveProfileSpace() {
    const prof = getActiveProfile();
    if (!state.profileData[prof.id]) {
      state.profileData[prof.id] = { favorites: [], playlists: [], recent: [], lastTrackId: null, lastPosition: 0 };
    }
    return state.profileData[prof.id];
  }

  function createProfile(name) {
    const trimmed = String(name || "").trim();
    if (!trimmed) return;
    const id = `prof_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    state.profiles.push({ id, name: trimmed });
    state.profileData[id] = { favorites: [], playlists: [], recent: [], lastTrackId: null, lastPosition: 0 };
    state.activeProfileId = id;
    persistProfiles();
    renderAll();
    showToast(`Perfil "${trimmed}" activado`);
  }

  function renameProfile(id, newName) {
    const trimmed = String(newName || "").trim();
    if (!trimmed) return;
    const prof = state.profiles.find((p) => p.id === id);
    if (!prof) return;
    prof.name = trimmed;
    persistProfiles();
    renderAll();
    showToast("Nombre de perfil actualizado");
  }

  function deleteProfile(id) {
    state.profiles = state.profiles.filter((p) => p.id !== id);
    delete state.profileData[id];
    if (state.profiles.length === 0) {
      const fallbackId = "perfil_principal";
      state.profiles = [{ id: fallbackId, name: "Perfil Principal" }];
      state.profileData[fallbackId] = { favorites: [], playlists: [], recent: [], lastTrackId: null, lastPosition: 0 };
      state.activeProfileId = fallbackId;
    } else if (state.activeProfileId === id) {
      state.activeProfileId = state.profiles[0].id;
    }
    persistProfiles();
    renderAll();
    showToast("Perfil eliminado");
  }

  function switchProfile(id) {
    if (!state.profiles.some((p) => p.id === id)) return;
    state.activeProfileId = id;
    persistProfiles();
    renderAll();
    const space = getActiveProfileSpace();
    if (space.lastTrackId) {
      const track = getEffectiveCatalog().find((t) => t.id === space.lastTrackId);
      if (track) {
        loadTrackIntoEngine(track, { autoplay: false, resumePosition: space.lastPosition || 0 });
      }
    }
    showToast(`Cambiaste a ${getActiveProfile().name}`);
  }

  // =========================================================================
  // 4. CATÁLOGO EFECTIVO, EDICIONES, FUSIÓN Y EXPORTACIÓN JSON
  // =========================================================================
  function getEffectiveCatalog() {
    const removedSet = new Set(state.removedIds);
    const mergedMap = new Map();

    state.rawCatalog.forEach((raw) => {
      const base = sanitizeRawTrack(raw);
      if (removedSet.has(base.id) || removedSet.has(base.urlAudio)) return;
      const edit = state.edits[base.id];
      mergedMap.set(base.id, {
        ...base,
        ...(edit
          ? {
              titulo: edit.titulo || base.titulo,
              artista: edit.artista || base.artista,
              album: edit.album || base.album,
              urlPortada: edit.urlPortada !== undefined ? normalizeCoverUrl(edit.urlPortada) : base.urlPortada
            }
          : {})
      });
    });

    state.addedTracks.forEach((rawAdd) => {
      const added = sanitizeRawTrack(rawAdd);
      if (removedSet.has(added.id) || removedSet.has(added.urlAudio)) return;
      const existingByUrl = Array.from(mergedMap.values()).find((t) => t.urlAudio && t.urlAudio === added.urlAudio);
      if (existingByUrl) return;
      const edit = state.edits[added.id];
      mergedMap.set(added.id, {
        ...added,
        ...(edit
          ? {
              titulo: edit.titulo || added.titulo,
              artista: edit.artista || added.artista,
              album: edit.album || added.album,
              urlPortada: edit.urlPortada !== undefined ? normalizeCoverUrl(edit.urlPortada) : added.urlPortada
            }
          : {})
      });
    });

    return Array.from(mergedMap.values());
  }

  function getPendingChangesCount() {
    const editCount = Object.keys(state.edits).length;
    const addCount = state.addedTracks.length;
    const remCount = state.removedIds.length;
    return editCount + addCount + remCount;
  }

  function saveCatalogState() {
    writeStorage(STORAGE_KEYS.BASE_CATALOG, state.rawCatalog);
    writeStorage(STORAGE_KEYS.EDITS, state.edits);
    writeStorage(STORAGE_KEYS.ADDED_TRACKS, state.addedTracks);
    writeStorage(STORAGE_KEYS.REMOVED_IDS, state.removedIds);
  }

  function saveTrackMetadata(trackId, fields) {
    const current = getEffectiveCatalog().find((t) => t.id === trackId);
    if (!current) return;
    state.edits[trackId] = {
      titulo: String(fields.titulo || current.titulo).trim() || current.titulo,
      artista: String(fields.artista || current.artista).trim() || current.artista,
      album: String(fields.album || current.album).trim() || current.album,
      urlPortada: normalizeCoverUrl(fields.urlPortada ?? current.urlPortada)
    };
    saveCatalogState();
    syncCurrentTrackInPlayers(trackId);
    renderAll();
    showToast("Metadatos guardados");
  }

  function revertTrackMetadata(trackId) {
    if (!state.edits[trackId]) return;
    delete state.edits[trackId];
    saveCatalogState();
    syncCurrentTrackInPlayers(trackId);
    renderAll();
    showToast("Revertido a datos originales");
  }

  function addManualTrack(fields) {
    const urlAudio = normalizeAudioUrl(fields.urlAudio);
    if (!urlAudio) {
      showToast("Indica una URL o nombre de archivo de audio válido", "error");
      return;
    }
    const newTrack = sanitizeRawTrack({
      id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      titulo: fields.titulo,
      artista: fields.artista,
      album: fields.album,
      urlAudio,
      urlPortada: fields.urlPortada
    });
    state.removedIds = state.removedIds.filter((x) => x !== newTrack.id && x !== newTrack.urlAudio);
    state.addedTracks.push(newTrack);
    saveCatalogState();
    renderAll();
    showToast(`Agregada: ${newTrack.titulo}`);
  }

  function hideTrackFromCatalog(track, reason = "quitada") {
    if (!track) return;
    const keys = [track.id, track.urlAudio].filter(Boolean);
    keys.forEach((k) => {
      if (!state.removedIds.includes(k)) state.removedIds.push(k);
    });
    state.addedTracks = state.addedTracks.filter((t) => t.id !== track.id && t.urlAudio !== track.urlAudio);
    delete state.edits[track.id];
    state.queue = state.queue.filter((q) => q.id !== track.id);
    saveCatalogState();
    renderAll();
    showToast(`Canción ${reason} del catálogo`, "info");
  }

  function mergeExternalCatalog(incomingItems) {
    if (!Array.isArray(incomingItems)) {
      showToast("El JSON debe contener un arreglo de canciones", "error");
      return;
    }

    const removedSet = new Set(state.removedIds);
    const existingIds = new Set(getEffectiveCatalog().map((t) => t.id));
    const existingUrls = new Set(getEffectiveCatalog().map((t) => t.urlAudio).filter(Boolean));
    const rawIds = new Set(state.rawCatalog.map((t, i) => makeTrackId(t, i)));
    const rawUrls = new Set(state.rawCatalog.map((t) => normalizeAudioUrl(t.urlAudio)).filter(Boolean));

    let addedCount = 0;
    incomingItems.forEach((raw, idx) => {
      const clean = sanitizeRawTrack(raw, idx);
      if (!clean.urlAudio) return;
      if (removedSet.has(clean.id) || removedSet.has(clean.urlAudio)) return;
      if (existingIds.has(clean.id) || rawIds.has(clean.id)) return;
      if (existingUrls.has(clean.urlAudio) || rawUrls.has(clean.urlAudio)) return;

      existingIds.add(clean.id);
      existingUrls.add(clean.urlAudio);
      state.addedTracks.push(clean);
      addedCount++;
    });

    saveCatalogState();
    renderAll();
    showToast(`Fusión completa: ${addedCount} canciones nuevas añadidas`);
  }

  function buildExportableCatalog() {
    const removedSet = new Set(state.removedIds);
    const combinedRaw = [...state.rawCatalog, ...state.addedTracks];
    const seenIds = new Set();
    const seenUrls = new Set();
    const exported = [];

    combinedRaw.forEach((raw, idx) => {
      const base = sanitizeRawTrack(raw, idx);
      if (removedSet.has(base.id) || removedSet.has(base.urlAudio)) return;
      if (seenIds.has(base.id)) return;
      if (base.urlAudio && seenUrls.has(base.urlAudio)) return;

      seenIds.add(base.id);
      if (base.urlAudio) seenUrls.add(base.urlAudio);

      const edit = state.edits[base.id];
      const itemToExport = { ...base };
      if (edit) {
        itemToExport.titulo = edit.titulo;
        itemToExport.artista = edit.artista;
        itemToExport.album = edit.album;
        itemToExport.urlPortada = edit.urlPortada;
      }
      exported.push(itemToExport);
    });

    return exported;
  }

  function exportCatalogJson() {
    const payload = buildExportableCatalog();
    const jsonText = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonText], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "canciones.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Exportado canciones.json (${payload.length} pistas)`);
  }

  // =========================================================================
  // 5. CACHÉ OFFLINE (CACHE API + SERVICE WORKER)
  // =========================================================================
  async function refreshCachedSets() {
    state.cachedAudioUrls.clear();
    state.cachedCoverUrls.clear();
    if (!("caches" in window)) return;
    try {
      const audioCache = await caches.open(AUDIO_CACHE_NAME);
      const audioReqs = await audioCache.keys();
      audioReqs.forEach((req) => state.cachedAudioUrls.add(req.url));

      const coverCache = await caches.open(COVER_CACHE_NAME);
      const coverReqs = await coverCache.keys();
      coverReqs.forEach((req) => state.cachedCoverUrls.add(req.url));
    } catch {
      // Ignorar si caches no está disponible
    }
    updateCacheStatusLabel();
  }

  function isTrackCached(track) {
    if (!track || !track.urlAudio) return false;
    return state.cachedAudioUrls.has(track.urlAudio);
  }

  async function cacheSingleTrack(track, silent = false) {
    if (!track || !track.urlAudio) return false;
    if (!("caches" in window)) {
      if (!silent) showToast("Cache API no disponible en este navegador", "error");
      return false;
    }
    try {
      const audioCache = await caches.open(AUDIO_CACHE_NAME);
      const existing = await audioCache.match(track.urlAudio);
      if (!existing) {
        const resp = await fetch(track.urlAudio, { mode: "cors" });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        await audioCache.put(track.urlAudio, resp);
      }
      state.cachedAudioUrls.add(track.urlAudio);

      if (track.urlPortada) {
        try {
          const coverCache = await caches.open(COVER_CACHE_NAME);
          const cResp = await fetch(track.urlPortada, { mode: "cors" });
          if (cResp.ok) {
            await coverCache.put(track.urlPortada, cResp);
            state.cachedCoverUrls.add(track.urlPortada);
          }
        } catch {
          // Portada opcional
        }
      }
      updateCacheStatusLabel();
      renderAll();
      if (!silent) showToast(`Guardada offline: ${track.titulo}`);
      return true;
    } catch (err) {
      if (!silent) showToast(`No se pudo descargar "${track.titulo}"`, "error");
      return false;
    }
  }

  async function downloadAllCatalog() {
    const tracks = getEffectiveCatalog().filter((t) => t.urlAudio);
    if (!tracks.length) {
      showToast("No hay pistas para descargar");
      return;
    }
    let done = state.cachedAudioUrls.size;
    const total = tracks.length;
    updateCacheStatusLabel(`Descargadas ${Math.min(done, total)} de ${total}...`);

    for (const track of tracks) {
      if (state.cachedAudioUrls.has(track.urlAudio)) {
        done = Math.max(done, state.cachedAudioUrls.size);
        continue;
      }
      const ok = await cacheSingleTrack(track, true);
      if (ok) done = state.cachedAudioUrls.size;
      updateCacheStatusLabel(`Descargadas ${Math.min(done, total)} de ${total}...`);
      // Ceder un breve turno al hilo principal para mantener fluida la UI
      await new Promise((r) => setTimeout(r, 25));
    }
    updateCacheStatusLabel(`Descargadas ${state.cachedAudioUrls.size} de ${total}`);
    renderAll();
    showToast("Descarga de catálogo completada");
  }

  async function clearAllCaches() {
    if (!("caches" in window)) return;
    try {
      await caches.delete(AUDIO_CACHE_NAME);
      await caches.delete(COVER_CACHE_NAME);
      state.cachedAudioUrls.clear();
      state.cachedCoverUrls.clear();
      updateCacheStatusLabel("Caché vaciada (0 pistas)");
      renderAll();
      showToast("Caché local borrada");
    } catch {
      showToast("Error al borrar caché", "error");
    }
  }

  function updateCacheStatusLabel(customText = null) {
    if (!dom.cacheProgressText) return;
    if (customText) {
      dom.cacheProgressText.textContent = customText;
      return;
    }
    const total = getEffectiveCatalog().length;
    dom.cacheProgressText.textContent = `Offline: ${state.cachedAudioUrls.size} de ${total} pistas`;
  }

  function setOfflineMode(enabled) {
    state.offlineMode = Boolean(enabled);
    writeStorage(STORAGE_KEYS.OFFLINE_MODE, state.offlineMode);
    if (dom.offlineModeToggle) dom.offlineModeToggle.checked = state.offlineMode;
    if (dom.offlineModeHint) {
      dom.offlineModeHint.textContent = state.offlineMode ? "Solo pistas guardadas" : "Streaming activado";
    }
    if (dom.offlineQuickState) {
      dom.offlineQuickState.textContent = state.offlineMode ? "ON" : "OFF";
    }
    updateNetworkBanner();
    renderAll();
    showToast(state.offlineMode ? "Modo Offline activado" : "Modo Offline desactivado");
  }

  // =========================================================================
  // 6. MOTOR DE AUDIO (SINGLETON preload="none") + MEDIA SESSION API
  // =========================================================================
  function getCurrentTrack() {
    if (state.queueIndex < 0 || state.queueIndex >= state.queue.length) return null;
    return state.queue[state.queueIndex] || null;
  }

  function syncCurrentTrackInPlayers(trackId) {
    const updated = getEffectiveCatalog().find((t) => t.id === trackId);
    if (!updated) return;
    state.queue = state.queue.map((t) => (t.id === trackId ? updated : t));
    const current = getCurrentTrack();
    if (current && current.id === trackId) {
      renderPlayerChrome(current);
      updateMediaSessionMetadata(current);
    }
  }

  function playTrackFromList(track, sourceList = null) {
    if (!track) return;
    if (state.offlineMode && !isTrackCached(track)) {
      showToast("Esta canción no está descargada en Modo Offline", "error");
      return;
    }

    const list = Array.isArray(sourceList) && sourceList.length ? sourceList : getEffectiveCatalog();
    const playableList = state.offlineMode ? list.filter((t) => isTrackCached(t)) : list;
    const targetList = playableList.length ? playableList : [track];

    state.queue = [...targetList];
    const foundIdx = state.queue.findIndex((t) => t.id === track.id);
    if (foundIdx === -1) {
      state.queue.unshift(track);
      state.queueIndex = 0;
    } else {
      state.queueIndex = foundIdx;
    }

    if (state.shuffle) {
      rebuildShuffleBag(state.queueIndex);
    }

    loadTrackIntoEngine(getCurrentTrack(), { autoplay: true, resumePosition: 0 });
  }

  function loadTrackIntoEngine(track, { autoplay = true, resumePosition = 0 } = {}) {
    if (!track) return;
    const audio = dom.audioEngine;
    renderPlayerChrome(track);
    renderQueueList();
    updateMediaSessionMetadata(track);

    const space = getActiveProfileSpace();
    space.lastTrackId = track.id;
    space.lastPosition = resumePosition || 0;
    if (autoplay) {
      space.recent = [track.id, ...space.recent.filter((id) => id !== track.id)].slice(0, 25);
    }
    persistProfiles();

    if (!track.urlAudio) {
      if (dom.fullPlaybackHint) dom.fullPlaybackHint.textContent = "Sin URL de audio configurada";
      return;
    }

    if (audio.src !== track.urlAudio) {
      audio.preload = "none";
      audio.src = track.urlAudio;
      audio.load();
    }

    if (resumePosition > 0) {
      const onMeta = () => {
        if (Number.isFinite(audio.duration) && resumePosition < audio.duration - 1) {
          audio.currentTime = resumePosition;
        }
        audio.removeEventListener("loadedmetadata", onMeta);
      };
      audio.addEventListener("loadedmetadata", onMeta);
    }

    if (autoplay) {
      audio.play().catch((err) => {
        console.warn("Reproducción bloqueada o interrumpida:", err);
        state.isPlaying = false;
        updatePlayButtonsUI();
      });
    } else {
      state.isPlaying = false;
      updatePlayButtonsUI();
    }

    renderAll();
  }

  function togglePlayPause() {
    const audio = dom.audioEngine;
    const current = getCurrentTrack();
    if (!current) {
      const first = getEffectiveCatalog()[0];
      if (first) playTrackFromList(first);
      return;
    }

    if (state.offlineMode && !isTrackCached(current)) {
      showToast("Pista no disponible offline", "error");
      return;
    }

    if (!audio.src || audio.src !== current.urlAudio) {
      loadTrackIntoEngine(current, { autoplay: true, resumePosition: audio.currentTime || 0 });
      return;
    }

    if (audio.paused) {
      audio.play().catch(() => showToast("Toca nuevamente para iniciar el audio", "error"));
    } else {
      audio.pause();
    }
  }

  function rebuildShuffleBag(excludeIdx = -1) {
    state.shuffleBag = state.queue
      .map((_, idx) => idx)
      .filter((idx) => idx !== excludeIdx);
    for (let i = state.shuffleBag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [state.shuffleBag[i], state.shuffleBag[j]] = [state.shuffleBag[j], state.shuffleBag[i]];
    }
  }

  function playNextTrack(fromEnded = false) {
    if (!state.queue.length) return;

    if (fromEnded && state.repeatMode === "one") {
      dom.audioEngine.currentTime = 0;
      dom.audioEngine.play().catch(() => {});
      return;
    }

    if (state.shuffle) {
      if (!state.shuffleBag.length) {
        if (!fromEnded || state.repeatMode === "all") {
          rebuildShuffleBag(state.queueIndex);
        } else {
          state.isPlaying = false;
          updatePlayButtonsUI();
          return;
        }
      }
      const nextIdx = state.shuffleBag.pop();
      if (typeof nextIdx === "number") {
        state.queueIndex = nextIdx;
        loadTrackIntoEngine(getCurrentTrack(), { autoplay: true });
        return;
      }
    }

    const nextIdx = state.queueIndex + 1;
    if (nextIdx < state.queue.length) {
      state.queueIndex = nextIdx;
      loadTrackIntoEngine(getCurrentTrack(), { autoplay: true });
    } else if (state.repeatMode === "all" || !fromEnded) {
      state.queueIndex = 0;
      loadTrackIntoEngine(getCurrentTrack(), { autoplay: true });
    } else {
      state.isPlaying = false;
      updatePlayButtonsUI();
    }
  }

  function playPrevTrack() {
    if (!state.queue.length) return;
    if (dom.audioEngine.currentTime > 3) {
      dom.audioEngine.currentTime = 0;
      updateMediaSessionPosition();
      return;
    }
    const prevIdx = state.queueIndex - 1;
    state.queueIndex = prevIdx >= 0 ? prevIdx : state.queue.length - 1;
    loadTrackIntoEngine(getCurrentTrack(), { autoplay: true });
  }

  function cycleRepeatMode() {
    const order = ["off", "all", "one"];
    const idx = order.indexOf(state.repeatMode);
    state.repeatMode = order[(idx + 1) % order.length];
    updateTransportModesUI();
    const labels = { off: "Repetir desactivado", all: "Repetir cola", one: "Repetir canción" };
    showToast(labels[state.repeatMode]);
  }

  function toggleShuffleMode() {
    state.shuffle = !state.shuffle;
    if (state.shuffle) {
      rebuildShuffleBag(state.queueIndex);
    } else {
      state.shuffleBag = [];
    }
    updateTransportModesUI();
    showToast(state.shuffle ? "Aleatorio activado" : "Aleatorio desactivado");
  }

  function updateTransportModesUI() {
    if (dom.shuffleBtn) {
      dom.shuffleBtn.classList.toggle("active-state", state.shuffle);
    }
    if (dom.repeatBtn) {
      dom.repeatBtn.classList.toggle("active-state", state.repeatMode !== "off");
      dom.repeatBtn.textContent = state.repeatMode === "one" ? "↻1" : "↻";
    }
  }

  function updatePlayButtonsUI() {
    const glyph = state.isPlaying ? "❚❚" : "▶";
    if (dom.miniPlayPauseBtn) dom.miniPlayPauseBtn.textContent = glyph;
    if (dom.fullPlayPauseBtn) dom.fullPlayPauseBtn.textContent = glyph;
    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = state.isPlaying ? "playing" : "paused";
    }
  }

  function updateMediaSessionMetadata(track) {
    if (!("mediaSession" in navigator) || !track) return;
    const artwork = track.urlPortada
      ? [{ src: track.urlPortada, sizes: "512x512", type: "image/jpeg" }]
      : [];
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.titulo,
        artist: track.artista,
        album: track.album,
        artwork
      });
    } catch {
      // Ignorar si MediaMetadata no soporta el formato
    }
  }

  function updateMediaSessionPosition() {
    if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") return;
    const audio = dom.audioEngine;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: audio.duration,
        playbackRate: audio.playbackRate || 1,
        position: Math.min(Math.max(audio.currentTime || 0, 0), audio.duration)
      });
    } catch {
      // Ignorar errores transitorios de estado
    }
  }

  function bindMediaSessionHandlers() {
    if (!("mediaSession" in navigator)) return;
    const handlers = {
      play: () => togglePlayPause(),
      pause: () => togglePlayPause(),
      previoustrack: () => playPrevTrack(),
      nexttrack: () => playNextTrack(false),
      seekto: (details) => {
        if (!details || typeof details.seekTime !== "number") return;
        const audio = dom.audioEngine;
        if (Number.isFinite(audio.duration)) {
          audio.currentTime = Math.min(Math.max(details.seekTime, 0), audio.duration);
          updateMediaSessionPosition();
        }
      }
    };
    Object.entries(handlers).forEach(([action, fn]) => {
      try {
        navigator.mediaSession.setActionHandler(action, fn);
      } catch {
        // Acción no soportada en el dispositivo
      }
    });
  }

  function bindAudioEvents() {
    const audio = dom.audioEngine;

    audio.addEventListener("play", () => {
      state.isPlaying = true;
      state.recoveringStream = false;
      if (dom.fullPlaybackHint) dom.fullPlaybackHint.textContent = "";
      updatePlayButtonsUI();
      renderAll();
    });

    audio.addEventListener("pause", () => {
      state.isPlaying = false;
      updatePlayButtonsUI();
      const space = getActiveProfileSpace();
      space.lastPosition = audio.currentTime || 0;
      persistProfiles();
      renderAll();
    });

    audio.addEventListener("loadedmetadata", () => {
      if (dom.durationTimeLabel) {
        dom.durationTimeLabel.textContent = formatTime(audio.duration);
      }
      if (dom.seekSlider && Number.isFinite(audio.duration)) {
        dom.seekSlider.max = String(audio.duration);
      }
      updateMediaSessionPosition();
    });

    audio.addEventListener("timeupdate", () => {
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
      const pct = (audio.currentTime / audio.duration) * 100;
      if (dom.miniProgressFill) dom.miniProgressFill.style.width = `${Math.min(Math.max(pct, 0), 100)}%`;
      if (!state.isSeeking && dom.seekSlider) {
        dom.seekSlider.value = String(audio.currentTime);
      }
      if (dom.currentTimeLabel) {
        dom.currentTimeLabel.textContent = formatTime(audio.currentTime);
      }
      const space = getActiveProfileSpace();
      space.lastPosition = Math.floor(audio.currentTime);
    });

    audio.addEventListener("waiting", () => {
      if (dom.fullPlaybackHint) dom.fullPlaybackHint.textContent = "Cargando buffer de audio...";
    });

    audio.addEventListener("stalled", () => {
      if (dom.fullPlaybackHint) dom.fullPlaybackHint.textContent = "Red inestable, reintentando streaming...";
      if (!state.recoveringStream && navigator.onLine && !state.offlineMode) {
        state.recoveringStream = true;
        const pos = audio.currentTime || 0;
        const src = audio.src;
        setTimeout(() => {
          if (audio.src === src && audio.readyState < 2) {
            audio.load();
            audio.currentTime = pos;
            audio.play().catch(() => {});
          }
          state.recoveringStream = false;
        }, 1200);
      }
    });

    audio.addEventListener("error", async () => {
      const current = getCurrentTrack();
      state.isPlaying = false;
      updatePlayButtonsUI();

      if (state.offlineMode) {
        if (dom.fullPlaybackHint) dom.fullPlaybackHint.textContent = "No disponible en caché offline";
        showToast("Pista no disponible sin conexión", "error");
        return;
      }

      if (!navigator.onLine) {
        if (dom.fullPlaybackHint) dom.fullPlaybackHint.textContent = "Sin conexión a Internet";
        showToast("Microcorte o sin red al reproducir", "error");
        return;
      }

      // Verificar si es 404 en R2 (sin estar en caché) para ofrecer ocultar del catálogo
      if (current && current.urlAudio && !isTrackCached(current)) {
        try {
          const probe = await fetch(current.urlAudio, { method: "HEAD" });
          if (probe.status === 404) {
            if (dom.fullPlaybackHint) dom.fullPlaybackHint.textContent = "Archivo no encontrado en R2 (404)";
            openConfirmHide404Modal(current);
            return;
          }
        } catch {
          // Si falla el probe por red, no borrar
        }
      }

      if (dom.fullPlaybackHint) dom.fullPlaybackHint.textContent = "Error temporal de streaming";
      showToast("Error al reproducir la pista; verifica la conexión", "error");
    });

    audio.addEventListener("ended", () => {
      playNextTrack(true);
    });

    if (dom.seekSlider) {
      dom.seekSlider.addEventListener("input", () => {
        state.isSeeking = true;
        if (dom.currentTimeLabel) {
          dom.currentTimeLabel.textContent = formatTime(Number(dom.seekSlider.value));
        }
      });
      dom.seekSlider.addEventListener("change", () => {
        const targetTime = Number(dom.seekSlider.value);
        if (Number.isFinite(targetTime)) {
          audio.currentTime = targetTime;
          updateMediaSessionPosition();
        }
        state.isSeeking = false;
      });
    }
  }

  // =========================================================================
  // 7. RENDERIZADO DE UI (SIN DUPLICAR LÓGICA ENTRE MÓVIL Y ESCRITORIO)
  // =========================================================================
  function buildCoverMarkup(track, sizeClass = "cover-sm") {
    const initials = escapeHtml(getInitials(track?.titulo || track?.artista || "♪"));
    const safeUrl = track?.urlPortada ? escapeHtml(track.urlPortada) : "";
    if (!safeUrl) {
      return `<div class="cover-box ${sizeClass}"><div class="cover-fallback">${initials}</div></div>`;
    }
    return `
      <div class="cover-box ${sizeClass}">
        <img
          src="${safeUrl}"
          alt="${escapeHtml(track.titulo || "Portada")}"
          loading="lazy"
          decoding="async"
          onerror="this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.style.display='grid';"
        />
        <div class="cover-fallback" style="display:none;">${initials}</div>
      </div>
    `;
  }

  function renderTrackRow(track, listContext, extraActionHtml = "") {
    const current = getCurrentTrack();
    const isPlayingTrack = current && current.id === track.id && state.isPlaying;
    const isCurrentTrack = current && current.id === track.id;
    const cached = isTrackCached(track);
    const blockedByOffline = state.offlineMode && !cached;
    const space = getActiveProfileSpace();
    const isFav = space.favorites.includes(track.id);

    const row = document.createElement("div");
    row.className = `track-row ${isCurrentTrack ? "playing" : ""} ${blockedByOffline ? "unavailable-offline" : ""}`;

    row.innerHTML = `
      <button type="button" class="track-play-zone" data-play-id="${escapeHtml(track.id)}">
        ${buildCoverMarkup(track, "cover-sm")}
        <div class="track-info">
          <div class="track-title">
            <span>${escapeHtml(track.titulo)}</span>
            ${cached ? `<span class="offline-badge">Offline</span>` : ""}
            ${isPlayingTrack ? `<span class="offline-badge">♪</span>` : ""}
          </div>
          <div class="track-sub">${escapeHtml(track.artista)} · ${escapeHtml(track.album)}</div>
        </div>
      </button>
      <div class="track-actions">
        <button type="button" class="icon-btn ${isFav ? "active-state" : ""}" data-fav-id="${escapeHtml(track.id)}" aria-label="Me gusta">
          ${isFav ? "♥" : "♡"}
        </button>
        ${extraActionHtml}
        <button type="button" class="icon-btn" data-menu-id="${escapeHtml(track.id)}" aria-label="Más opciones">⋮</button>
      </div>
    `;

    row.querySelector("[data-play-id]").addEventListener("click", () => {
      playTrackFromList(track, listContext);
    });

    row.querySelector("[data-fav-id]").addEventListener("click", (ev) => {
      ev.stopPropagation();
      toggleFavorite(track.id);
    });

    row.querySelector("[data-menu-id]").addEventListener("click", (ev) => {
      ev.stopPropagation();
      openTrackActionSheet(track);
    });

    return row;
  }

  function renderPlayerChrome(track) {
    if (!track) return;
    if (dom.miniPlayer) dom.miniPlayer.classList.remove("hidden");
    if (dom.miniTitle) dom.miniTitle.textContent = track.titulo;
    if (dom.miniArtist) dom.miniArtist.textContent = track.artista;
    if (dom.miniCoverWrap) dom.miniCoverWrap.innerHTML = buildCoverMarkup(track, "cover-sm");

    if (dom.fullTitle) dom.fullTitle.textContent = track.titulo;
    if (dom.fullArtist) dom.fullArtist.textContent = track.artista;
    if (dom.fullAlbumLabel) dom.fullAlbumLabel.textContent = track.album;
    if (dom.fullCoverBox) dom.fullCoverBox.innerHTML = buildCoverMarkup(track, "cover-lg");

    if (track.urlPortada) {
      const bg = `radial-gradient(circle at 50% 20%, rgba(147, 197, 253, 0.25), rgba(8, 11, 18, 0.96) 72%)`;
      if (dom.fullPlayerBackdrop) dom.fullPlayerBackdrop.style.background = bg;
    }

    const space = getActiveProfileSpace();
    const isFav = space.favorites.includes(track.id);
    if (dom.fullFavBtn) {
      dom.fullFavBtn.textContent = isFav ? "♥" : "♡";
      dom.fullFavBtn.classList.toggle("active-state", isFav);
    }

    const cached = isTrackCached(track);
    if (dom.fullDownloadBtn) {
      dom.fullDownloadBtn.textContent = cached ? "✓" : "⬇";
      dom.fullDownloadBtn.classList.toggle("active-state", cached);
    }
  }

  function renderQueueList() {
    if (!dom.queueList || !dom.queueCountLabel) return;
    dom.queueCountLabel.textContent = `${state.queue.length} ${state.queue.length === 1 ? "pista" : "pistas"}`;
    dom.queueList.innerHTML = "";

    if (!state.queue.length) {
      dom.queueList.innerHTML = `<li class="muted-count">La cola está vacía.</li>`;
      return;
    }

    state.queue.forEach((track, idx) => {
      const li = document.createElement("li");
      li.className = `queue-item ${idx === state.queueIndex ? "current" : ""}`;
      li.innerHTML = `
        <button type="button" class="queue-play-btn">
          <strong>${escapeHtml(track.titulo)}</strong>
          <small>${escapeHtml(track.artista)}</small>
        </button>
        <button type="button" class="icon-btn" aria-label="Quitar de la cola">✕</button>
      `;
      li.querySelector(".queue-play-btn").addEventListener("click", () => {
        state.queueIndex = idx;
        loadTrackIntoEngine(getCurrentTrack(), { autoplay: true });
      });
      li.querySelector(".icon-btn").addEventListener("click", () => {
        removeTrackFromQueue(idx);
      });
      dom.queueList.appendChild(li);
    });
  }

  function removeTrackFromQueue(idx) {
    if (idx < 0 || idx >= state.queue.length) return;
    const isCurrent = idx === state.queueIndex;
    state.queue.splice(idx, 1);

    if (!state.queue.length) {
      state.queueIndex = -1;
      dom.audioEngine.pause();
      dom.audioEngine.removeAttribute("src");
      if (dom.miniPlayer) dom.miniPlayer.classList.add("hidden");
      renderQueueList();
      return;
    }

    if (idx < state.queueIndex) {
      state.queueIndex--;
    } else if (isCurrent) {
      state.queueIndex = Math.min(idx, state.queue.length - 1);
      loadTrackIntoEngine(getCurrentTrack(), { autoplay: state.isPlaying });
    }
    renderQueueList();
  }

  function renderProfileAndCatalogBadges() {
    const prof = getActiveProfile();
    const space = getActiveProfileSpace();
    const initials = getInitials(prof.name);

    if (dom.activeProfileName) dom.activeProfileName.textContent = prof.name;
    if (dom.activeProfileNameMobile) dom.activeProfileNameMobile.textContent = prof.name;
    if (dom.activeProfileAvatar) dom.activeProfileAvatar.textContent = initials;
    if (dom.activeProfileAvatarMobile) dom.activeProfileAvatarMobile.textContent = initials;
    if (dom.activeProfileStats) {
      dom.activeProfileStats.textContent = `${space.favorites.length} me gusta · ${space.playlists.length} playlists`;
    }
    if (dom.greetingEyebrow) {
      dom.greetingEyebrow.textContent = `Perfil · ${prof.name}`;
    }

    const pending = getPendingChangesCount();
    [dom.pendingChangesBadge, dom.pendingChangesBadgeMobile].forEach((badge) => {
      if (!badge) return;
      if (pending > 0) {
        badge.textContent = `${pending} ${pending === 1 ? "cambio" : "cambios"}`;
        badge.classList.remove("hidden");
      } else {
        badge.classList.add("hidden");
      }
    });
  }

  function renderHomeView() {
    const catalog = getEffectiveCatalog();
    const space = getActiveProfileSpace();
    const byId = new Map(catalog.map((t) => [t.id, t]));

    const recentTracks = space.recent.map((id) => byId.get(id)).filter(Boolean);
    if (dom.recentCountLabel) dom.recentCountLabel.textContent = `${recentTracks.length} pistas`;
    if (dom.recentTracksList) {
      dom.recentTracksList.innerHTML = "";
      if (!recentTracks.length) {
        dom.recentTracksList.innerHTML = `<div class="empty-state">Aún no has reproducido pistas con este perfil.</div>`;
      } else {
        recentTracks.slice(0, 12).forEach((t) => dom.recentTracksList.appendChild(renderTrackRow(t, recentTracks)));
      }
    }

    if (dom.catalogCountLabel) dom.catalogCountLabel.textContent = `${catalog.length} canciones`;
    if (dom.allTracksList) {
      dom.allTracksList.innerHTML = "";
      if (!catalog.length) {
        dom.allTracksList.innerHTML = `<div class="empty-state">No hay canciones en el catálogo. Agrega una o fusiona un JSON.</div>`;
      } else {
        catalog.forEach((t) => dom.allTracksList.appendChild(renderTrackRow(t, catalog)));
      }
    }
  }

  function renderSearchView() {
    const catalog = getEffectiveCatalog();
    const q = state.searchQuery.trim().toLowerCase();
    if (dom.clearSearchBtn) {
      dom.clearSearchBtn.classList.toggle("hidden", !q);
    }

    const filtered = !q
      ? catalog.slice(0, 30)
      : catalog.filter(
          (t) =>
            t.titulo.toLowerCase().includes(q) ||
            t.artista.toLowerCase().includes(q) ||
            t.album.toLowerCase().includes(q)
        );

    if (dom.searchSectionTitle) {
      dom.searchSectionTitle.textContent = q ? `Resultados para "${state.searchQuery.trim()}"` : "Sugerencias del catálogo";
    }
    if (dom.searchResultCount) {
      dom.searchResultCount.textContent = `${filtered.length} ${filtered.length === 1 ? "resultado" : "resultados"}`;
    }
    if (dom.searchResultsList) {
      dom.searchResultsList.innerHTML = "";
      if (!filtered.length) {
        dom.searchResultsList.innerHTML = `<div class="empty-state">No se encontraron canciones con ese criterio.</div>`;
      } else {
        filtered.forEach((t) => dom.searchResultsList.appendChild(renderTrackRow(t, filtered)));
      }
    }
  }

  function renderLibraryView() {
    if (!dom.libraryContent) return;
    const catalog = getEffectiveCatalog();
    const byId = new Map(catalog.map((t) => [t.id, t]));
    const space = getActiveProfileSpace();

    document.querySelectorAll(".chip-tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.libTab === state.libraryTab);
    });

    dom.libraryContent.innerHTML = "";

    if (state.libraryTab === "playlists") {
      if (!space.playlists.length) {
        dom.libraryContent.innerHTML = `<div class="empty-state">Crea tu primera playlist personalizada para este perfil.</div>`;
        return;
      }
      const grid = document.createElement("div");
      grid.className = "cards-grid";
      space.playlists.forEach((pl) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "grid-card";
        card.innerHTML = `
          ${buildCoverMarkup({ titulo: pl.name }, "cover-md")}
          <div>
            <strong>${escapeHtml(pl.name)}</strong><br/>
            <small>${pl.trackIds.length} ${pl.trackIds.length === 1 ? "canción" : "canciones"}</small>
          </div>
        `;
        card.addEventListener("click", () => openPlaylistDetailModal(pl.id));
        grid.appendChild(card);
      });
      dom.libraryContent.appendChild(grid);
      return;
    }

    if (state.libraryTab === "favorites") {
      const favTracks = space.favorites.map((id) => byId.get(id)).filter(Boolean);
      if (!favTracks.length) {
        dom.libraryContent.innerHTML = `<div class="empty-state">Aún no tienes canciones marcadas con "Me gusta".</div>`;
        return;
      }
      const list = document.createElement("div");
      list.className = "track-list";
      favTracks.forEach((t) => list.appendChild(renderTrackRow(t, favTracks)));
      dom.libraryContent.appendChild(list);
      return;
    }

    if (state.libraryTab === "artists") {
      const map = new Map();
      catalog.forEach((t) => {
        const key = t.artista || "Artista desconocido";
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(t);
      });
      const grid = document.createElement("div");
      grid.className = "cards-grid";
      Array.from(map.entries()).forEach(([artist, tracks]) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "grid-card";
        card.innerHTML = `
          ${buildCoverMarkup(tracks[0], "cover-md")}
          <div>
            <strong>${escapeHtml(artist)}</strong><br/>
            <small>${tracks.length} ${tracks.length === 1 ? "pista" : "pistas"}</small>
          </div>
        `;
        card.addEventListener("click", () => openGroupTracksModal(artist, tracks));
        grid.appendChild(card);
      });
      dom.libraryContent.appendChild(grid);
      return;
    }

    if (state.libraryTab === "albums") {
      const map = new Map();
      catalog.forEach((t) => {
        const key = t.album || "Álbum general";
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(t);
      });
      const grid = document.createElement("div");
      grid.className = "cards-grid";
      Array.from(map.entries()).forEach(([album, tracks]) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "grid-card";
        card.innerHTML = `
          ${buildCoverMarkup(tracks[0], "cover-md")}
          <div>
            <strong>${escapeHtml(album)}</strong><br/>
            <small>${escapeHtml(tracks[0].artista)} · ${tracks.length}</small>
          </div>
        `;
        card.addEventListener("click", () => openGroupTracksModal(album, tracks));
        grid.appendChild(card);
      });
      dom.libraryContent.appendChild(grid);
    }
  }

  function renderAll() {
    renderProfileAndCatalogBadges();
    updateCacheStatusLabel();
    renderHomeView();
    renderSearchView();
    renderLibraryView();
    renderQueueList();
    const current = getCurrentTrack();
    if (current) renderPlayerChrome(current);
  }

  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll(".view").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `view-${viewName}`);
    });
    document.querySelectorAll("[data-view]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
  }

  // =========================================================================
  // 8. FAVORITOS, PLAYLISTS Y MODALES (EDICIÓN, PERFILES, PIN, QUITAR)
  // =========================================================================
  function toggleFavorite(trackId) {
    const space = getActiveProfileSpace();
    const idx = space.favorites.indexOf(trackId);
    if (idx >= 0) {
      space.favorites.splice(idx, 1);
      showToast("Quitado de Me gusta");
    } else {
      space.favorites.unshift(trackId);
      showToast("Añadido a Me gusta");
    }
    persistProfiles();
    renderAll();
  }

  function addTrackToPlaylist(playlistId, trackId) {
    const space = getActiveProfileSpace();
    const pl = space.playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    if (!pl.trackIds.includes(trackId)) {
      pl.trackIds.push(trackId);
      persistProfiles();
      renderAll();
      showToast(`Añadida a "${pl.name}"`);
    } else {
      showToast(`Ya está en "${pl.name}"`);
    }
  }

  function removeTrackFromPlaylist(playlistId, trackId) {
    const space = getActiveProfileSpace();
    const pl = space.playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    pl.trackIds = pl.trackIds.filter((id) => id !== trackId);
    persistProfiles();
    renderAll();
    openPlaylistDetailModal(playlistId);
    showToast("Canción quitada de la playlist");
  }

  function openAddToPlaylistModal(track) {
    const space = getActiveProfileSpace();
    let html = `<div class="form-stack">`;
    if (space.playlists.length) {
      space.playlists.forEach((pl) => {
        html += `
          <button type="button" class="sheet-action-btn" data-pl-select="${escapeHtml(pl.id)}">
            <span>${escapeHtml(pl.name)}</span>
            <small>${pl.trackIds.length} pistas</small>
          </button>
        `;
      });
    }
    html += `
      <div class="field-group">
        <label for="newPlInlineName">O crear nueva playlist</label>
        <input type="text" id="newPlInlineName" class="input-control" placeholder="Nombre de la playlist..." />
      </div>
      <div class="form-row-actions">
        <button type="button" class="btn btn-accent btn-sm" id="createAndAddPlBtn">Crear y añadir</button>
      </div>
    </div>`;

    openModal(`Añadir "${track.titulo}" a playlist`, html);

    dom.appModalBody.querySelectorAll("[data-pl-select]").forEach((btn) => {
      btn.addEventListener("click", () => {
        addTrackToPlaylist(btn.dataset.plSelect, track.id);
        closeModal("appModal");
      });
    });

    dom.appModalBody.querySelector("#createAndAddPlBtn").addEventListener("click", () => {
      const name = dom.appModalBody.querySelector("#newPlInlineName").value.trim();
      if (!name) return;
      const newPl = {
        id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        trackIds: [track.id]
      };
      space.playlists.push(newPl);
      persistProfiles();
      renderAll();
      closeModal("appModal");
      showToast(`Creada "${name}" y pista añadida`);
    });
  }

  function openCreatePlaylistModal() {
    openModal(
      "Nueva playlist",
      `
      <div class="form-stack">
        <div class="field-group">
          <label for="plNameInput">Nombre</label>
          <input type="text" id="plNameInput" class="input-control" placeholder="Ej. Carretera / Metal / Gym" />
        </div>
        <div class="form-row-actions">
          <button type="button" class="btn btn-accent" id="saveNewPlBtn">Crear</button>
        </div>
      </div>
      `
    );
    dom.appModalBody.querySelector("#saveNewPlBtn").addEventListener("click", () => {
      const name = dom.appModalBody.querySelector("#plNameInput").value.trim();
      if (!name) return;
      const space = getActiveProfileSpace();
      space.playlists.push({
        id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        trackIds: []
      });
      persistProfiles();
      renderAll();
      closeModal("appModal");
      showToast(`Playlist "${name}" creada`);
    });
  }

  function openPlaylistDetailModal(playlistId) {
    const space = getActiveProfileSpace();
    const pl = space.playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const byId = new Map(getEffectiveCatalog().map((t) => [t.id, t]));
    const tracks = pl.trackIds.map((id) => byId.get(id)).filter(Boolean);

    const wrap = document.createElement("div");
    wrap.className = "form-stack";
    if (!tracks.length) {
      wrap.innerHTML = `<div class="empty-state">Esta playlist está vacía. Usa el menú ⋮ de cualquier canción para añadirla.</div>`;
    } else {
      const list = document.createElement("div");
      list.className = "track-list";
      tracks.forEach((t) => {
        const removeBtn = `<button type="button" class="icon-btn" title="Quitar de la playlist">✕</button>`;
        const row = renderTrackRow(t, tracks, removeBtn);
        row.querySelector(".track-actions .icon-btn[title='Quitar de la playlist']").addEventListener("click", (e) => {
          e.stopPropagation();
          removeTrackFromPlaylist(pl.id, t.id);
        });
        list.appendChild(row);
      });
      wrap.appendChild(list);
    }

    const delRow = document.createElement("div");
    delRow.className = "form-row-actions";
    delRow.innerHTML = `<button type="button" class="btn btn-danger btn-sm" id="deletePlBtn">Eliminar playlist</button>`;
    delRow.querySelector("#deletePlBtn").addEventListener("click", () => {
      space.playlists = space.playlists.filter((p) => p.id !== pl.id);
      persistProfiles();
      renderAll();
      closeModal("appModal");
      showToast("Playlist eliminada");
    });
    wrap.appendChild(delRow);

    openModal(`Playlist: ${pl.name}`, "");
    dom.appModalBody.innerHTML = "";
    dom.appModalBody.appendChild(wrap);
  }

  function openGroupTracksModal(groupTitle, tracks) {
    const wrap = document.createElement("div");
    wrap.className = "track-list";
    tracks.forEach((t) => wrap.appendChild(renderTrackRow(t, tracks)));
    openModal(groupTitle, "");
    dom.appModalBody.innerHTML = "";
    dom.appModalBody.appendChild(wrap);
  }

  function openTrackActionSheet(track) {
    if (!track || !dom.trackActionSheet) return;
    dom.actionSheetTitle.textContent = track.titulo;
    dom.actionSheetSubtitle.textContent = `${track.artista} · ${track.album}`;
    dom.trackActionButtons.innerHTML = "";

    const actions = [
      {
        label: "Editar / Renombrar",
        fn: () => {
          closeModal("trackActionSheet");
          openEditTrackModal(track);
        }
      },
      {
        label: "Añadir a playlist",
        fn: () => {
          closeModal("trackActionSheet");
          openAddToPlaylistModal(track);
        }
      },
      {
        label: isTrackCached(track) ? "Ya guardada offline (descargar de nuevo)" : "Descargar para uso offline",
        fn: () => {
          closeModal("trackActionSheet");
          cacheSingleTrack(track);
        }
      },
      {
        label: "Quitar / ocultar del catálogo",
        danger: true,
        fn: () => {
          closeModal("trackActionSheet");
          openConfirmHideModal(track);
        }
      }
    ];

    actions.forEach((act) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `sheet-action-btn ${act.danger ? "danger" : ""}`;
      btn.innerHTML = `<span>${escapeHtml(act.label)}</span><span>›</span>`;
      btn.addEventListener("click", act.fn);
      dom.trackActionButtons.appendChild(btn);
    });

    dom.trackActionSheet.classList.remove("hidden");
  }

  function openEditTrackModal(track) {
    const hasEdit = Boolean(state.edits[track.id]);
    openModal(
      "Editar / Renombrar canción",
      `
      <div class="form-stack">
        <div class="field-group">
          <label for="editTitleInput">Título</label>
          <input type="text" id="editTitleInput" class="input-control" value="${escapeHtml(track.titulo)}" />
        </div>
        <div class="field-group">
          <label for="editArtistInput">Artista</label>
          <input type="text" id="editArtistInput" class="input-control" value="${escapeHtml(track.artista)}" />
        </div>
        <div class="field-group">
          <label for="editAlbumInput">Álbum</label>
          <input type="text" id="editAlbumInput" class="input-control" value="${escapeHtml(track.album)}" />
        </div>
        <div class="field-group">
          <label for="editCoverInput">URL de portada (opcional)</label>
          <input type="text" id="editCoverInput" class="input-control" value="${escapeHtml(track.urlPortada || "")}" placeholder="https://... o carpeta/portada.jpg" />
        </div>
        <div class="form-row-actions">
          ${hasEdit ? `<button type="button" class="btn btn-ghost btn-sm" id="revertEditBtn">Revertir original</button>` : ""}
          <button type="button" class="btn btn-accent" id="saveEditBtn">Guardar cambios</button>
        </div>
      </div>
      `
    );

    dom.appModalBody.querySelector("#saveEditBtn").addEventListener("click", () => {
      saveTrackMetadata(track.id, {
        titulo: dom.appModalBody.querySelector("#editTitleInput").value,
        artista: dom.appModalBody.querySelector("#editArtistInput").value,
        album: dom.appModalBody.querySelector("#editAlbumInput").value,
        urlPortada: dom.appModalBody.querySelector("#editCoverInput").value
      });
      closeModal("appModal");
    });

    const revertBtn = dom.appModalBody.querySelector("#revertEditBtn");
    if (revertBtn) {
      revertBtn.addEventListener("click", () => {
        revertTrackMetadata(track.id);
        closeModal("appModal");
      });
    }
  }

  function openAddTrackModal() {
    openModal(
      "Agregar canción al catálogo",
      `
      <div class="form-stack">
        <div class="field-group">
          <label for="addAudioInput">URL o nombre de archivo en R2</label>
          <input type="text" id="addAudioInput" class="input-control" placeholder="rock/cancion.mp3 o https://..." />
        </div>
        <div class="field-group">
          <label for="addTitleInput">Título</label>
          <input type="text" id="addTitleInput" class="input-control" placeholder="Título de la pista" />
        </div>
        <div class="field-group">
          <label for="addArtistInput">Artista</label>
          <input type="text" id="addArtistInput" class="input-control" placeholder="Artista" />
        </div>
        <div class="field-group">
          <label for="addAlbumInput">Álbum</label>
          <input type="text" id="addAlbumInput" class="input-control" placeholder="Álbum" />
        </div>
        <div class="field-group">
          <label for="addCoverInput">URL de portada (opcional)</label>
          <input type="text" id="addCoverInput" class="input-control" placeholder="Deja vacío para portada azul pastel" />
        </div>
        <div class="form-row-actions">
          <button type="button" class="btn btn-accent" id="confirmAddTrackBtn">Agregar al catálogo</button>
        </div>
      </div>
      `
    );

    dom.appModalBody.querySelector("#confirmAddTrackBtn").addEventListener("click", () => {
      addManualTrack({
        urlAudio: dom.appModalBody.querySelector("#addAudioInput").value,
        titulo: dom.appModalBody.querySelector("#addTitleInput").value,
        artista: dom.appModalBody.querySelector("#addArtistInput").value,
        album: dom.appModalBody.querySelector("#addAlbumInput").value,
        urlPortada: dom.appModalBody.querySelector("#addCoverInput").value
      });
      closeModal("appModal");
    });
  }

  function openConfirmHideModal(track) {
    openModal(
      "Quitar canción del catálogo",
      `
      <div class="form-stack">
        <p class="sheet-sub">¿Deseas ocultar "<strong>${escapeHtml(track.titulo)}</strong>" de tu catálogo? Esta decisión se guardará localmente y se reflejará al exportar canciones.json.</p>
        <div class="form-row-actions">
          <button type="button" class="btn btn-ghost" data-close-modal="appModal">Cancelar</button>
          <button type="button" class="btn btn-danger" id="confirmHideBtn">Quitar del catálogo</button>
        </div>
      </div>
      `
    );
    dom.appModalBody.querySelector("#confirmHideBtn").addEventListener("click", () => {
      hideTrackFromCatalog(track, "quitada");
      closeModal("appModal");
    });
  }

  function openConfirmHide404Modal(track) {
    openModal(
      "Archivo no encontrado en R2 (404)",
      `
      <div class="form-stack">
        <p class="sheet-sub">No se encontró "<strong>${escapeHtml(track.titulo)}</strong>" en el bucket y no está en caché. ¿Deseas quitarla del catálogo?</p>
        <div class="form-row-actions">
          <button type="button" class="btn btn-ghost" data-close-modal="appModal">Mantener por ahora</button>
          <button type="button" class="btn btn-danger" id="confirm404HideBtn">Quitar del catálogo</button>
        </div>
      </div>
      `
    );
    dom.appModalBody.querySelector("#confirm404HideBtn").addEventListener("click", () => {
      hideTrackFromCatalog(track, "eliminada (404)");
      closeModal("appModal");
    });
  }

  function openProfilesModal() {
    let listHtml = state.profiles
      .map((p) => {
        const isAct = p.id === state.activeProfileId;
        return `
          <div class="sheet-action-btn" style="cursor:default;">
            <div>
              <strong>${escapeHtml(p.name)}</strong>
              ${isAct ? `<span class="offline-badge">Activo</span>` : ""}
            </div>
            <div style="display:flex;gap:6px;">
              ${!isAct ? `<button type="button" class="btn btn-soft btn-sm" data-sw-prof="${escapeHtml(p.id)}">Usar</button>` : ""}
              <button type="button" class="btn btn-ghost btn-sm" data-ren-prof="${escapeHtml(p.id)}">Renombrar</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-prof="${escapeHtml(p.id)}">Eliminar</button>
            </div>
          </div>
        `;
      })
      .join("");

    openModal(
      "Perfiles de usuario",
      `
      <div class="form-stack">
        <div class="sheet-actions">${listHtml}</div>
        <div class="field-group">
          <label for="newProfileNameInput">Crear nuevo perfil</label>
          <input type="text" id="newProfileNameInput" class="input-control" placeholder="Nombre del nuevo perfil..." />
        </div>
        <div class="form-row-actions">
          <button type="button" class="btn btn-accent" id="createProfileConfirmBtn">Crear y cambiar</button>
        </div>
      </div>
      `
    );

    dom.appModalBody.querySelector("#createProfileConfirmBtn").addEventListener("click", () => {
      const name = dom.appModalBody.querySelector("#newProfileNameInput").value.trim();
      if (!name) return;
      createProfile(name);
      openProfilesModal();
    });

    dom.appModalBody.querySelectorAll("[data-sw-prof]").forEach((b) => {
      b.addEventListener("click", () => {
        switchProfile(b.dataset.swProf);
        closeModal("appModal");
      });
    });

    dom.appModalBody.querySelectorAll("[data-ren-prof]").forEach((b) => {
      b.addEventListener("click", () => {
        const id = b.dataset.renProf;
        const prof = state.profiles.find((x) => x.id === id);
        const nextName = prompt("Nuevo nombre de perfil:", prof?.name || "");
        if (nextName && nextName.trim()) {
          renameProfile(id, nextName.trim());
          openProfilesModal();
        }
      });
    });

    dom.appModalBody.querySelectorAll("[data-del-prof]").forEach((b) => {
      b.addEventListener("click", () => {
        deleteProfile(b.dataset.delProf);
        openProfilesModal();
      });
    });
  }

  function openPinModal({ unlockOnly = false } = {}) {
    openModal(
      unlockOnly ? "Desbloquear con PIN" : "PIN opcional de 4 dígitos",
      `
      <div class="form-stack">
        <p class="sheet-sub">Bloqueo ligero en cliente guardado como hash en localStorage (no sustituye autenticación de servidor).</p>
        <div class="field-group">
          <label for="pinDigitsInput">PIN de 4 dígitos</label>
          <input
            type="password"
            id="pinDigitsInput"
            class="input-control"
            inputmode="numeric"
            pattern="[0-9]*"
            maxlength="4"
            placeholder="••••"
            autofocus
          />
        </div>
        <div class="form-row-actions">
          ${
            !unlockOnly && state.pinHash
              ? `<button type="button" class="btn btn-danger btn-sm" id="removePinBtn">Quitar PIN</button>`
              : ""
          }
          <button type="button" class="btn btn-accent" id="submitPinBtn">${unlockOnly ? "Desbloquear" : "Guardar PIN"}</button>
        </div>
      </div>
      `
    );

    const input = dom.appModalBody.querySelector("#pinDigitsInput");
    const submitBtn = dom.appModalBody.querySelector("#submitPinBtn");

    const processPin = async () => {
      const val = (input.value || "").replace(/\D/g, "");
      if (val.length !== 4) {
        showToast("Ingresa exactamente 4 dígitos", "error");
        return;
      }
      const hashed = await hashPin(val);
      if (unlockOnly) {
        if (hashed === state.pinHash) {
          state.pinUnlocked = true;
          sessionStorage.setItem(STORAGE_KEYS.PIN_UNLOCKED_SESSION, "1");
          closeModal("appModal");
          showToast("Sesión desbloqueada");
        } else {
          showToast("PIN incorrecto", "error");
          input.value = "";
        }
      } else {
        state.pinHash = hashed;
        state.pinUnlocked = true;
        writeStorage(STORAGE_KEYS.PIN_HASH, hashed);
        sessionStorage.setItem(STORAGE_KEYS.PIN_UNLOCKED_SESSION, "1");
        closeModal("appModal");
        showToast("PIN de 4 dígitos configurado");
      }
    };

    submitBtn.addEventListener("click", processPin);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        processPin();
      } else if (e.key === "Escape" && !unlockOnly) {
        closeModal("appModal");
      }
    });

    const removeBtn = dom.appModalBody.querySelector("#removePinBtn");
    if (removeBtn) {
      removeBtn.addEventListener("click", () => {
        state.pinHash = null;
        localStorage.removeItem(STORAGE_KEYS.PIN_HASH);
        closeModal("appModal");
        showToast("PIN desactivado");
      });
    }
  }

  function openModal(title, htmlContent) {
    if (!dom.appModal) return;
    dom.appModalTitle.textContent = title;
    if (typeof htmlContent === "string") {
      dom.appModalBody.innerHTML = htmlContent;
    }
    dom.appModal.classList.remove("hidden");
  }

  function closeModal(modalId) {
    const el = document.getElementById(modalId);
    if (el) el.classList.add("hidden");
  }

  // =========================================================================
  // 9. CARGA DE CANCIONES.JSON, RED, SERVICE WORKER Y EVENTOS
  // =========================================================================
  async function loadInitialCatalog() {
    const savedRaw = readStorage(STORAGE_KEYS.BASE_CATALOG, null);
    if (Array.isArray(savedRaw) && savedRaw.length) {
      state.rawCatalog = savedRaw;
    }

    try {
      const resp = await fetch("./canciones.json", { cache: "no-store" });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data)) {
          state.rawCatalog = data;
          writeStorage(STORAGE_KEYS.BASE_CATALOG, state.rawCatalog);
        }
      }
    } catch {
      if (!state.rawCatalog.length) {
        showToast("No se pudo cargar canciones.json; puedes agregar pistas o fusionar un JSON", "error");
      }
    }
  }

  function updateNetworkBanner() {
    if (!dom.networkBanner || !dom.networkStatusLabel) return;
    dom.networkBanner.classList.remove("offline-active", "warn");
    if (state.offlineMode) {
      dom.networkBanner.classList.add("offline-active");
      dom.networkStatusLabel.textContent = "Modo Offline activo";
    } else if (!navigator.onLine) {
      dom.networkBanner.classList.add("warn");
      dom.networkStatusLabel.textContent = "Sin conexión";
    } else {
      dom.networkStatusLabel.textContent = "En línea · Streaming R2";
    }
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("SW no registrado:", err);
    });
  }

  function bindUiEvents() {
    document.querySelectorAll("[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    document.querySelectorAll(".chip-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        state.libraryTab = tab.dataset.libTab;
        renderLibraryView();
      });
    });

    if (dom.searchInput) {
      dom.searchInput.addEventListener("input", (e) => {
        state.searchQuery = e.target.value || "";
        renderSearchView();
      });
    }

    if (dom.clearSearchBtn) {
      dom.clearSearchBtn.addEventListener("click", () => {
        state.searchQuery = "";
        if (dom.searchInput) dom.searchInput.value = "";
        renderSearchView();
      });
    }

    // Perfiles y PIN
    [dom.openProfileModalBtn, dom.openProfileModalMobileBtn].forEach((b) => {
      if (b) b.addEventListener("click", openProfilesModal);
    });
    if (dom.pinSettingsBtn) dom.pinSettingsBtn.addEventListener("click", () => openPinModal({ unlockOnly: false }));

    // Modo Offline y Caché
    if (dom.offlineModeToggle) {
      dom.offlineModeToggle.addEventListener("change", (e) => setOfflineMode(e.target.checked));
    }
    if (dom.offlineQuickBtn) {
      dom.offlineQuickBtn.addEventListener("click", () => setOfflineMode(!state.offlineMode));
    }
    [dom.downloadAllBtn, dom.homeDownloadAllBtn].forEach((b) => {
      if (b) b.addEventListener("click", downloadAllCatalog);
    });
    if (dom.clearCacheBtn) dom.clearCacheBtn.addEventListener("click", clearAllCaches);

    // Catálogo, Fusión y Exportación
    [dom.addSongBtn, dom.homeAddSongBtn].forEach((b) => {
      if (b) b.addEventListener("click", openAddTrackModal);
    });
    if (dom.mergeJsonBtn && dom.mergeJsonInput) {
      dom.mergeJsonBtn.addEventListener("click", () => dom.mergeJsonInput.click());
      dom.mergeJsonInput.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          mergeExternalCatalog(parsed);
        } catch {
          showToast("Archivo JSON inválido", "error");
        }
        e.target.value = "";
      });
    }
    [dom.exportJsonBtn, dom.exportJsonMobileBtn].forEach((b) => {
      if (b) b.addEventListener("click", exportCatalogJson);
    });
    if (dom.createPlaylistBtn) dom.createPlaylistBtn.addEventListener("click", openCreatePlaylistModal);

    // Mini y Full Player
    if (dom.miniPlayPauseBtn) dom.miniPlayPauseBtn.addEventListener("click", togglePlayPause);
    if (dom.miniPrevBtn) dom.miniPrevBtn.addEventListener("click", playPrevTrack);
    if (dom.miniNextBtn) dom.miniNextBtn.addEventListener("click", () => playNextTrack(false));

    if (dom.expandPlayerBtn) {
      dom.expandPlayerBtn.addEventListener("click", () => {
        if (dom.fullPlayer) dom.fullPlayer.classList.remove("hidden");
        renderQueueList();
      });
    }
    if (dom.collapsePlayerBtn) {
      dom.collapsePlayerBtn.addEventListener("click", () => {
        if (dom.fullPlayer) dom.fullPlayer.classList.add("hidden");
      });
    }

    if (dom.fullPlayPauseBtn) dom.fullPlayPauseBtn.addEventListener("click", togglePlayPause);
    if (dom.fullPrevBtn) dom.fullPrevBtn.addEventListener("click", playPrevTrack);
    if (dom.fullNextBtn) dom.fullNextBtn.addEventListener("click", () => playNextTrack(false));
    if (dom.shuffleBtn) dom.shuffleBtn.addEventListener("click", toggleShuffleMode);
    if (dom.repeatBtn) dom.repeatBtn.addEventListener("click", cycleRepeatMode);

    if (dom.fullFavBtn) {
      dom.fullFavBtn.addEventListener("click", () => {
        const cur = getCurrentTrack();
        if (cur) toggleFavorite(cur.id);
      });
    }
    if (dom.fullAddPlaylistBtn) {
      dom.fullAddPlaylistBtn.addEventListener("click", () => {
        const cur = getCurrentTrack();
        if (cur) openAddToPlaylistModal(cur);
      });
    }
    if (dom.fullDownloadBtn) {
      dom.fullDownloadBtn.addEventListener("click", () => {
        const cur = getCurrentTrack();
        if (cur) cacheSingleTrack(cur);
      });
    }
    if (dom.fullTrackActionsBtn) {
      dom.fullTrackActionsBtn.addEventListener("click", () => {
        const cur = getCurrentTrack();
        if (cur) openTrackActionSheet(cur);
      });
    }

    // Cierre de modales
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    [dom.appModal, dom.trackActionSheet].forEach((backdrop) => {
      if (!backdrop) return;
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.classList.add("hidden");
      });
    });

    // Red y visibilidad
    window.addEventListener("online", () => {
      updateNetworkBanner();
      showToast("Conexión restablecida");
    });
    window.addEventListener("offline", () => {
      updateNetworkBanner();
      showToast("Sin conexión a red", "error");
    });
  }

  async function init() {
    cacheDom();

    state.edits = readStorage(STORAGE_KEYS.EDITS, {});
    state.addedTracks = readStorage(STORAGE_KEYS.ADDED_TRACKS, []);
    state.removedIds = readStorage(STORAGE_KEYS.REMOVED_IDS, []);
    state.profiles = readStorage(STORAGE_KEYS.PROFILES, []);
    state.activeProfileId = readStorage(STORAGE_KEYS.ACTIVE_PROFILE_ID, null);
    state.profileData = readStorage(STORAGE_KEYS.PROFILE_DATA, {});
    state.offlineMode = Boolean(readStorage(STORAGE_KEYS.OFFLINE_MODE, false));
    state.pinHash = readStorage(STORAGE_KEYS.PIN_HASH, null);
    state.pinUnlocked = sessionStorage.getItem(STORAGE_KEYS.PIN_UNLOCKED_SESSION) === "1";

    ensureDefaultProfile();
    bindUiEvents();
    bindAudioEvents();
    bindMediaSessionHandlers();
    registerServiceWorker();

    await loadInitialCatalog();
    await refreshCachedSets();
    setOfflineMode(state.offlineMode);
    renderAll();

    const space = getActiveProfileSpace();
    if (space.lastTrackId) {
      const last = getEffectiveCatalog().find((t) => t.id === space.lastTrackId);
      if (last) {
        state.queue = [last];
        state.queueIndex = 0;
        loadTrackIntoEngine(last, { autoplay: false, resumePosition: space.lastPosition || 0 });
      }
    }

    if (state.pinHash && !state.pinUnlocked) {
      openPinModal({ unlockOnly: true });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();