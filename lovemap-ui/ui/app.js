// Minimal JS glue for Tauri WebView (falls back cleanly to localStorage in plain browser preview).
const invoke = window.__TAURI__?.core?.invoke;

const STORAGE_NODES_KEY = 'lovemap_demo_nodes_v1';
const STORAGE_POSTS_KEY = 'lovemap_demo_posts_v1';
const STORAGE_COMMON_WORDS_KEY = 'lovemap_demo_common_words_v1';
const STORAGE_CONNECTORS_KEY = 'lovemap_demo_connectors_v1';
const STORAGE_PLACES_KEY = 'lovemap_places_v1';
const STORAGE_PLACE_PHOTOS_KEY = 'lovemap_place_photos_v1';
const STORAGE_ACTIVITY_EXTRA_CATS_KEY = 'lovemap_activity_extra_cats_v1';
const STORAGE_FOOD_KEY = 'lovemap_food_v1';
const MAX_SUGGESTIONS = 3;

const DEFAULT_DEMO_NODES = [
  {
    id: 'love:kovan',
    title: 'Kovan',
    aliases: ['Kovan MRT'],
    summary: 'First dinner spot',
  },
  {
    id: 'love:touch',
    title: 'TOUCH Marriage Prep',
    aliases: ['TOUCH'],
    summary: 'Marriage preparation course',
  },
  {
    id: 'love:nov2024',
    title: 'Nov 2024',
    aliases: ['November 2024'],
    summary: 'When we first met',
  },
];

// Tabs & Views
const tabButtons = Array.from(document.querySelectorAll('.tab-btn'));
const viewCapture = document.getElementById('view-capture');
const viewLovemap = document.getElementById('view-lovemap');
const lovemapOverviewStatsEl = document.getElementById('lovemap-overview-stats');
const viewProfile = document.getElementById('view-profile');
const viewPlaces = document.getElementById('view-places');
const viewActivities = document.getElementById('view-activities');
const viewRefine = document.getElementById('view-refine');
const activitiesCountBadgeEl = document.getElementById('activities-count-badge');
const addActivityFormEl = document.getElementById('add-activity-form');
const activityTitleInputEl = document.getElementById('activity-title-input');
const activityCategorySelectEl = document.getElementById('activity-category-select');
const activityCatButtons = Array.from(document.querySelectorAll('.activity-cat-pill'));
const promoteAllActivitiesBtnEl = document.getElementById('promote-all-activities-btn');
const activitiesGridListEl = document.getElementById('activities-grid-list');
const profileGridEl = document.getElementById('profile-grid');
const aliasCountBadge = document.getElementById('alias-count-badge');

// Composer elements
const composerCardEl = document.querySelector('.composer');
const composerHomeMarker = document.createComment('composer-home');
if (composerCardEl && composerCardEl.parentNode) {
  composerCardEl.parentNode.insertBefore(composerHomeMarker, composerCardEl);
}
const composerHeadingEl = document.getElementById('composer-heading');
const cancelEditBtnEl = document.getElementById('cancel-edit-btn');
const postTextEl = document.getElementById('post-text');
const postHighlightsEl = document.getElementById('post-highlights');
const linkSearchEl = document.getElementById('link-search');
const suggestionsEl = document.getElementById('suggestions');
const attachedEl = document.getElementById('attached-links');
const learnPromptEl = document.getElementById('learn-alias-prompt');
const composerMapWrapEl = document.getElementById('composer-map-wrap');
const memoryDateEl = document.getElementById('memory-date');
const placeFieldEl = document.getElementById('place-field');
const placeChipsEl = document.getElementById('place-chips');
const memoryPlaceEl = document.getElementById('memory-place');
const placeSuggestionsEl = document.getElementById('place-suggestions');
const composerMapCanvasEl = document.getElementById('composer-map-canvas');
const composerMapSvgEl = document.getElementById('composer-map-svg');
const composerMapNodesEl = document.getElementById('composer-map-nodes');
const composerMapEdgesEl = document.getElementById('composer-map-edges');
const mediaInputEl = document.getElementById('media-input');
const mediaCountEl = document.getElementById('media-count');
const postLinkInputEl = document.getElementById('post-link-input');
const addPostLinkBtnEl = document.getElementById('add-post-link-btn');
const postLinkChipsEl = document.getElementById('post-link-chips');
let selectedPostLinks = []; // [{ url, label }]

const WIKI_PREVIEW_CACHE_KEY = 'lovemap_wiki_preview_cache_v1';
const wikiPreviewCache = (() => {
  try {
    const raw = localStorage.getItem(WIKI_PREVIEW_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
})();
const wikiPreviewInFlight = new Map();

function saveWikiPreviewCache() {
  try {
    localStorage.setItem(WIKI_PREVIEW_CACHE_KEY, JSON.stringify(wikiPreviewCache));
  } catch {}
}

async function fetchWikiPreview(query) {
  const key = String(query || '').trim().toLowerCase();
  if (!key) return null;
  if (Object.prototype.hasOwnProperty.call(wikiPreviewCache, key)) {
    return wikiPreviewCache[key];
  }
  if (wikiPreviewInFlight.has(key)) return wikiPreviewInFlight.get(key);

  const task = (async () => {
    try {
      // 1. Direct summary lookup
      const directUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
        query.trim().replace(/\s+/g, '_')
      )}`;
      let resp = await fetch(directUrl);
      let data = resp.ok ? await resp.json() : null;
      // 2. Fallback to Wikipedia opensearch for best title match
      if (!data || data.type === 'disambiguation' || (!data.thumbnail && !data.extract)) {
        const searchResp = await fetch(
          `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(
            query.trim()
          )}&limit=1&namespace=0&format=json&origin=*`
        );
        if (searchResp.ok) {
          const arr = await searchResp.json();
          const bestTitle = Array.isArray(arr?.[1]) ? arr[1][0] : null;
          if (bestTitle) {
            const sumResp = await fetch(
              `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
                bestTitle.replace(/\s+/g, '_')
              )}`
            );
            if (sumResp.ok) data = await sumResp.json();
          }
        }
      }
      const result =
        data && (data.thumbnail?.source || data.extract)
          ? {
              thumb: data.thumbnail?.source || null,
              extract: data.extract ? String(data.extract).slice(0, 110) : null,
              title: data.title || null,
            }
          : null;
      wikiPreviewCache[key] = result;
      saveWikiPreviewCache();
      return result;
    } catch {
      return null;
    } finally {
      wikiPreviewInFlight.delete(key);
    }
  })();

  wikiPreviewInFlight.set(key, task);
  return task;
}

function enrichCardWithWikiPreview(cardEl, query) {
  if (!cardEl || !query) return;
  fetchWikiPreview(query).then((info) => {
    if (!info || !cardEl.isConnected) return;
    if (info.thumb) {
      const existingIcon = cardEl.querySelector('.post-link-icon-box');
      if (existingIcon) {
        const img = document.createElement('img');
        img.className = 'post-link-thumb';
        img.src = info.thumb;
        img.alt = info.title || query;
        img.loading = 'lazy';
        existingIcon.replaceWith(img);
      }
    }
    if (info.extract) {
      const urlEl = cardEl.querySelector('.post-link-url');
      if (urlEl) {
        urlEl.textContent = info.extract;
        urlEl.style.color = 'var(--muted)';
      }
    }
  });
}

function extractYouTubeId(url) {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtu.be')) return u.pathname.replace(/^\//, '').split('/')[0] || null;
    if (u.hostname.includes('youtube.com')) {
      if (u.searchParams.get('v')) return u.searchParams.get('v');
      const m = u.pathname.match(/\/(?:shorts|embed)\/([^/?]+)/);
      if (m) return m[1];
    }
  } catch {}
  return null;
}

function buildPostLinkPreviewCard(link) {
  const url = String(link?.url || '').trim();
  if (!url) return null;
  const a = document.createElement('a');
  a.className = 'post-link-card';
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';

  const ytId = extractYouTubeId(url);
  let hostname = '';
  try {
    hostname = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    hostname = 'link';
  }

  if (ytId) {
    const img = document.createElement('img');
    img.className = 'post-link-thumb';
    img.src = `https://img.youtube.com/vi/${encodeURIComponent(ytId)}/hqdefault.jpg`;
    img.alt = link.label || 'YouTube video preview';
    img.loading = 'lazy';
    a.appendChild(img);
  } else {
    const iconBox = document.createElement('div');
    iconBox.className = 'post-link-icon-box';
    if (url.includes('docs.google.com/spreadsheets')) {
      iconBox.textContent = '📊';
    } else if (url.includes('docs.google.com/document')) {
      iconBox.textContent = '📄';
    } else if (url.includes('docs.google.com/presentation')) {
      iconBox.textContent = '📽️';
    } else if (url.includes('drive.google.com/drive/folders')) {
      iconBox.textContent = '📁';
    } else if (url.includes('drive.google.com')) {
      iconBox.textContent = '☁️';
    } else if (url.includes('maps.google.') || url.includes('goo.gl/maps')) {
      iconBox.textContent = '📍';
    } else {
      const fav = document.createElement('img');
      fav.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`;
      fav.alt = '';
      fav.loading = 'lazy';
      iconBox.appendChild(fav);
    }
    a.appendChild(iconBox);
  }

  const body = document.createElement('div');
  body.className = 'post-link-body';

  const domainEl = document.createElement('span');
  domainEl.className = 'post-link-domain';
  domainEl.textContent = ytId ? 'YouTube' : hostname;

  const titleEl = document.createElement('span');
  titleEl.className = 'post-link-title';
  titleEl.textContent = link.label || formatWebLinkLabel(link);

  const urlEl = document.createElement('span');
  urlEl.className = 'post-link-url';
  urlEl.textContent = url;

  body.append(domainEl, titleEl, urlEl);
  a.appendChild(body);

  // Enrich non-YouTube/non-Drive/non-Maps links with cached zero-key Wikipedia thumbnail + summary
  if (!ytId && !url.includes('drive.google.com') && !url.includes('docs.google.com') && !url.includes('maps.google.')) {
    let wikiQuery = link.wikiQuery || null;
    if (!wikiQuery && url.includes('wikipedia.org/wiki/')) {
      try {
        wikiQuery = decodeURIComponent(new URL(url).pathname.replace(/^\/wiki\//, '')).replace(/_/g, ' ');
      } catch {}
    }
    if (!wikiQuery && url.includes('google.com/search')) {
      try {
        wikiQuery = new URL(url).searchParams.get('q');
      } catch {}
    }
    if (!wikiQuery && link.label) {
      wikiQuery = link.label;
    }
    if (wikiQuery) {
      enrichCardWithWikiPreview(a, wikiQuery);
    }
  }

  return a;
}

function formatWebLinkLabel(link) {
  if (link.label && link.label.trim()) return link.label.trim();
  const u = String(link.url || '');
  if (u.includes('drive.google.com') || u.includes('docs.google.com')) return 'Google Drive';
  if (u.includes('maps.google.') || u.includes('goo.gl/maps')) return 'Google Maps';
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'YouTube';
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u.slice(0, 28);
  }
}

function renderPostLinkChips() {
  if (!postLinkChipsEl) return;
  postLinkChipsEl.innerHTML = '';
  for (let i = 0; i < selectedPostLinks.length; i += 1) {
    const link = selectedPostLinks[i];
    const chip = document.createElement('span');
    chip.className = 'pill';

    const a = document.createElement('a');
    a.href = link.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.color = '#83a598';
    a.textContent = `🔗 ${formatWebLinkLabel(link)} ↗`;

    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'pill-remove';
    rm.textContent = '×';
    rm.title = `Remove link ${link.url}`;
    rm.addEventListener('click', () => {
      selectedPostLinks.splice(i, 1);
      renderPostLinkChips();
    });

    chip.append(a, rm);
    postLinkChipsEl.appendChild(chip);
  }
}

function addPostLinkFromInput() {
  if (!postLinkInputEl) return;
  const raw = postLinkInputEl.value.trim();
  if (!raw) return;
  const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  if (!selectedPostLinks.some((l) => l.url === url)) {
    selectedPostLinks.push({ url, label: null });
    renderPostLinkChips();
  }
  postLinkInputEl.value = '';
}

if (addPostLinkBtnEl) {
  addPostLinkBtnEl.addEventListener('click', addPostLinkFromInput);
}
if (postLinkInputEl) {
  postLinkInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addPostLinkFromInput();
    }
  });
}
const importZipInputEl = document.getElementById('import-zip-input');
const visibilityEl = document.getElementById('visibility-public');
const visibilityLabelEl = document.getElementById('visibility-label');
const postBtnEl = document.getElementById('post-btn');
const saveAllPermanentBtnEl = document.getElementById('save-all-permanent-btn');
const feedEl = document.getElementById('feed');

// Refine / Glossary elements
const refineFilterEl = document.getElementById('refine-filter');
const glossaryTabButtons = Array.from(document.querySelectorAll('.glossary-tab'));
const glossaryCountNodesEl = document.getElementById('glossary-count-nodes');
const NODE_CATEGORY_PANELS = [
  { key: 'food', label: 'Food', panelEl: document.getElementById('glossary-panel-food'), formEl: document.getElementById('add-food-form'), inputEl: document.getElementById('glossary-food-input'), listEl: document.getElementById('glossary-food-list'), countEl: document.getElementById('glossary-count-food') },
  { key: 'movie', label: 'Movies', panelEl: document.getElementById('glossary-panel-movie'), formEl: document.getElementById('add-movie-form'), inputEl: document.getElementById('glossary-movie-input'), listEl: document.getElementById('glossary-movie-list'), countEl: document.getElementById('glossary-count-movie') },
  { key: 'game', label: 'Games', panelEl: document.getElementById('glossary-panel-game'), formEl: document.getElementById('add-game-form'), inputEl: document.getElementById('glossary-game-input'), listEl: document.getElementById('glossary-game-list'), countEl: document.getElementById('glossary-count-game') },
  { key: 'hobby', label: 'Hobbies', panelEl: document.getElementById('glossary-panel-hobby'), formEl: document.getElementById('add-hobby-form'), inputEl: document.getElementById('glossary-hobby-input'), listEl: document.getElementById('glossary-hobby-list'), countEl: document.getElementById('glossary-count-hobby') },
  { key: 'time', label: 'Time', panelEl: document.getElementById('glossary-panel-time'), formEl: document.getElementById('add-time-form'), inputEl: document.getElementById('glossary-time-input'), listEl: document.getElementById('glossary-time-list'), countEl: document.getElementById('glossary-count-time') },
];
const glossaryCountPlacesEl = document.getElementById('glossary-count-places');
const glossaryCountCommonEl = document.getElementById('glossary-count-common');
const glossaryCountConnectorsEl = document.getElementById('glossary-count-connectors');
const glossaryCountPermanentEl = document.getElementById('glossary-count-permanent');
const nodesSubfiltersEl = document.getElementById('nodes-subfilters');
const glossaryPanelFoodEl = document.getElementById('glossary-panel-food');
const addFoodFormEl = document.getElementById('add-food-form');
const glossaryFoodInputEl = document.getElementById('glossary-food-input');
const glossaryFoodListEl = document.getElementById('glossary-food-list');
const glossaryPanelPlacesEl = document.getElementById('glossary-panel-places');
const addPlaceFormEl = document.getElementById('add-place-form');
const glossaryPlaceInputEl = document.getElementById('glossary-place-input');
const glossaryPlaceCategoryEl = document.getElementById('glossary-place-category');
const placeCatButtons = Array.from(document.querySelectorAll('.place-cat-pill'));
const promoteAllPlacesBtnEl = document.getElementById('promote-all-places-btn');
const glossaryPlacesListEl = document.getElementById('glossary-places-list');
const glossaryPanelCommonEl = document.getElementById('glossary-panel-common');
const glossaryPanelConnectorsEl = document.getElementById('glossary-panel-connectors');
const glossaryPanelModalitiesEl = document.getElementById('glossary-panel-modalities');
const glossaryCountModalitiesEl = document.getElementById('glossary-count-modalities');
const addModalityFormEl = document.getElementById('add-modality-form');
const modalityPhraseInputEl = document.getElementById('modality-phrase-input');
const modalityKindSelectEl = document.getElementById('modality-kind-select');
const customModalitiesListEl = document.getElementById('custom-modalities-list');

const STORAGE_MODALITIES_KEY = 'lovemap_custom_modalities_v1';
const DEFAULT_MODALITIES = [
  { phrase: 'going to', modality: 'want' },
  { phrase: 'would like to', modality: 'want' },
  { phrase: 'want to', modality: 'want' },
  { phrase: 'planning to', modality: 'want' },
  { phrase: "didn't", modality: 'negated' },
  { phrase: 'never', modality: 'negated' },
  { phrase: 'used to', modality: 'past' },
  { phrase: 'maybe', modality: 'maybe' },
  { phrase: 'might', modality: 'maybe' },
];
let customModalitiesCache = (() => {
  try {
    const raw = localStorage.getItem(STORAGE_MODALITIES_KEY);
    return raw ? JSON.parse(raw) : [...DEFAULT_MODALITIES];
  } catch {
    return [...DEFAULT_MODALITIES];
  }
})();

function saveCustomModalities() {
  try {
    localStorage.setItem(STORAGE_MODALITIES_KEY, JSON.stringify(customModalitiesCache));
  } catch {
    // ignore storage errors
  }
}

function getModalityWordSet() {
  const set = new Set();
  for (const m of customModalitiesCache) {
    const phrase = String(m.phrase || '').trim().toLowerCase();
    if (!phrase) continue;
    set.add(phrase);
    for (const word of phrase.split(/[^a-z0-9']+/).filter(Boolean)) {
      set.add(word);
    }
  }
  return set;
}

function renderCustomModalitiesList() {
  if (!customModalitiesListEl) return;
  if (glossaryCountModalitiesEl) {
    glossaryCountModalitiesEl.textContent = String(customModalitiesCache.length);
  }
  const q = refineFilterEl ? refineFilterEl.value.trim() : '';
  const visible = customModalitiesCache.filter(
    (m) => !q || fuzzyMatches(`${m.phrase} ${m.modality}`, q)
  );
  customModalitiesListEl.innerHTML = '';
  if (visible.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'muted';
    empty.textContent = 'No modality phrases match your filter.';
    customModalitiesListEl.appendChild(empty);
    return;
  }
  for (const item of visible) {
    const chip = document.createElement('span');
    chip.className = 'alias-chip';

    const labelBtn = document.createElement('button');
    labelBtn.type = 'button';
    labelBtn.className = 'alias-label-btn';
    labelBtn.textContent = `${item.phrase} (${modalityLabel(item.modality)})`;
    labelBtn.title = 'Click to rename modality phrase';
    labelBtn.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'inline-edit-input';
      input.value = item.phrase;
      const commit = () => {
        const next = input.value.trim().toLowerCase();
        if (next && next !== item.phrase) {
          item.phrase = next;
          saveCustomModalities();
          renderRefineList();
          renderComposerMap();
        }
        renderCustomModalitiesList();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          renderCustomModalitiesList();
        }
      });
      input.addEventListener('blur', commit);
      chip.replaceWith(input);
      input.focus();
      input.select();
    });

    const { privBtn, stdBtn } = createPrivateAndStdButtons({
      category: 'modality',
      title: item.phrase,
      summary: `Modality (${item.modality})`,
      compact: true,
      onChange: () => renderCustomModalitiesList(),
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'alias-remove-btn';
    delBtn.textContent = '×';
    delBtn.title = `Delete "${item.phrase}"`;
    delBtn.addEventListener('click', () => {
      customModalitiesCache = customModalitiesCache.filter(
        (m) => m.phrase.toLowerCase() !== item.phrase.toLowerCase()
      );
      saveCustomModalities();
      renderCustomModalitiesList();
      renderRefineList();
      renderComposerMap();
      showToast(`Removed modality "${item.phrase}"`);
    });

    chip.append(labelBtn, privBtn, stdBtn, delBtn);
    customModalitiesListEl.appendChild(chip);
  }
}
const glossaryPanelPermanentEl = document.getElementById('glossary-panel-permanent');
const refineFilterButtons = Array.from(document.querySelectorAll('.node-filter-pill'));
const filterCountAllEl = document.getElementById('filter-count-all');
const filterCountNoneEl = document.getElementById('filter-count-none');
const filterCountUnusedEl = document.getElementById('filter-count-unused');
const refineStatsEl = document.getElementById('refine-stats');
const refineNodeListEl = document.getElementById('refine-node-list');
const addCommonWordFormEl = document.getElementById('add-common-word-form');
const commonWordInputEl = document.getElementById('common-word-input');
const commonWordsListEl = document.getElementById('common-words-list');
const addConnectorFormEl = document.getElementById('add-connector-form');
const connectorPhraseInputEl = document.getElementById('connector-phrase-input');
const connectorKindSelectEl = document.getElementById('connector-kind-select');
const customConnectorsListEl = document.getElementById('custom-connectors-list');
const standardEdgesListEl = document.getElementById('standard-edges-list');
const glossaryAliasSuggestionsEl = document.getElementById('glossary-alias-suggestions');
const glossaryAllWordsSuggestionsEl = document.getElementById('glossary-all-words-suggestions');
const connectorSuggestionsEl = document.getElementById('connector-suggestions');
const copyTomlBtn = document.getElementById('copy-toml-btn');
const exportTomlBtn = document.getElementById('export-toml-btn');
const importTomlInput = document.getElementById('import-toml-input');
const exportFolderBtn = document.getElementById('export-folder-btn');
const importFolderInput = document.getElementById('import-folder-input');
const topbarExportFolderBtn = document.getElementById('topbar-export-folder-btn');
const topbarDriveBackupBtn = document.getElementById('topbar-drive-backup-btn');
const topbarDriveImportBtn = document.getElementById('topbar-drive-import-btn');
const topbarDriveUrlBtn = document.getElementById('topbar-drive-url-btn');
const DRIVE_FOLDER_URL_KEY = 'lovemap_drive_folder_url_v1';

if (topbarDriveImportBtn) {
  topbarDriveImportBtn.addEventListener('click', async () => {
    const savedUrl = localStorage.getItem(DRIVE_FOLDER_URL_KEY) || '';
    const link = prompt(
      'Google Drive link to open (leave blank to pick a local .zip directly):',
      savedUrl
    );
    if (link === null) return;
    const trimmed = link.trim();
    if (trimmed) localStorage.setItem(DRIVE_FOLDER_URL_KEY, trimmed);

    if (invoke) {
      try {
        const lastDir = localStorage.getItem('lovemap_export_folder_v1') || '';
        const msg = await invoke('import_private_zip_from_drive', {
          lastDir: lastDir || null,
          driveUrl: trimmed || null,
        });
        if (msg) {
          await syncAllViews();
          await loadPlacesFromDisk();
          await loadPhotosFromDisk();
          const posts = await invoke('list_posts');
          renderFeed(posts);
          showToast(msg);
        }
      } catch (err) {
        showToast(`Drive import failed: ${err}`);
      }
    } else {
      if (trimmed) window.open(trimmed, '_blank', 'noopener,noreferrer');
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = '.json,application/json';
      picker.addEventListener('change', async () => {
        const file = picker.files?.[0];
        if (!file) return;
        try {
          const data = JSON.parse(await file.text());
          if (Array.isArray(data.posts)) {
            localPosts = data.posts;
            saveLocalPosts(localPosts);
            renderFeed(localPosts);
          }
          if (data.post_edges && typeof data.post_edges === 'object') {
            postEdgesById = { ...postEdgesById, ...data.post_edges };
            savePostEdgesById();
          }
          if (Array.isArray(data.places)) {
            placesCache = data.places;
            savePlaces();
            renderPlacesList();
          }
          showToast(`Imported backup from ${file.name}`);
        } catch (err) {
          showToast(`Backup import failed: ${err}`);
        }
      });
      picker.click();
    }
  });
}

function promptDriveFolderUrl() {
  const current = localStorage.getItem(DRIVE_FOLDER_URL_KEY) || '';
  const next = prompt(
    'Paste your Google Drive folder link (e.g. https://drive.google.com/drive/folders/...):',
    current
  );
  if (next === null) return current;
  const trimmed = next.trim();
  if (trimmed) {
    localStorage.setItem(DRIVE_FOLDER_URL_KEY, trimmed);
    showToast('Saved Google Drive folder link');
  } else {
    localStorage.removeItem(DRIVE_FOLDER_URL_KEY);
    showToast('Cleared custom Google Drive folder link');
  }
  return trimmed;
}

if (topbarDriveUrlBtn) {
  topbarDriveUrlBtn.addEventListener('click', promptDriveFolderUrl);
}

if (topbarDriveBackupBtn) {
  topbarDriveBackupBtn.addEventListener('click', async () => {
    let driveUrl = localStorage.getItem(DRIVE_FOLDER_URL_KEY) || '';
    if (!driveUrl) {
      driveUrl = promptDriveFolderUrl() || 'https://drive.google.com/drive/my-drive';
    }
    if (invoke) {
      try {
        const lastDir = localStorage.getItem('lovemap_export_folder_v1') || '';
        const msg = await invoke('export_private_zip_for_drive', {
          lastDir: lastDir || null,
          driveUrl: driveUrl || null,
        });
        if (msg) showToast(msg);
      } catch (err) {
        showToast(`Drive backup failed: ${err}`);
      }
    } else {
      const snapshot = {
        exported_at: new Date().toISOString(),
        posts: localPosts,
        post_edges: postEdgesById,
        places: placesCache,
        private_nodes: [...privateNodeTitles],
      };
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'lovemap-private-backup.json';
      a.click();
      URL.revokeObjectURL(url);
      window.open(driveUrl, '_blank', 'noopener,noreferrer');
      showToast('Downloaded private backup & opened your Google Drive folder');
    }
  });
}
const topbarImportFolderInput = document.getElementById('topbar-import-folder-input');
const toggleTomlPreviewBtn = document.getElementById('toggle-toml-preview-btn');
const tomlPreviewEl = document.getElementById('toml-preview');
const resetDemoBtn = document.getElementById('reset-demo-btn');

// Toast elements
const toastEl = document.getElementById('toast');
const toastMessageEl = document.getElementById('toast-message');
const toastActionEl = document.getElementById('toast-action');

const EDGE_KINDS = ['relates_to', 'belongs_to', 'alias_of', 'caused_by', 'supported_by', 'solved_by'];
const MODALITIES = ['fact', 'want', 'negated', 'past', 'maybe'];
const BUILTIN_CONNECTOR_CUES = [
  'relates to',
  'caused by',
  'supported by',
  'solved by',
  'because',
  'due to',
  'caused',
  'helped',
  'supported',
  'encouraged',
  'blessed',
  'solved',
  'fixed',
  'resolved',
  'healed',
  'after',
  'before',
  'during',
];

let nodesCache = [];
let commonWordsCache = [];
let customConnectorsCache = [];
let standardEdgesCache = [];
let standardNodeIds = new Set();
const PRIVATE_NODES_KEY = 'lovemap_private_nodes';
let privateNodeTitles = (() => {
  try {
    const raw = localStorage.getItem(PRIVATE_NODES_KEY);
    return new Set(raw ? JSON.parse(raw).map((t) => String(t).toLowerCase()) : []);
  } catch {
    return new Set();
  }
})();

function savePrivateNodeTitles() {
  try {
    localStorage.setItem(PRIVATE_NODES_KEY, JSON.stringify([...privateNodeTitles]));
  } catch {
    // ignore storage errors
  }
}

function isPrivateItem(title) {
  return privateNodeTitles.has(String(title || '').trim().toLowerCase());
}

async function togglePrivateItem(category, title) {
  const key = String(title || '').trim().toLowerCase();
  if (!key) return { isPrivate: false, removedFromStd: false };
  if (privateNodeTitles.has(key)) {
    privateNodeTitles.delete(key);
    savePrivateNodeTitles();
    return { isPrivate: false, removedFromStd: false };
  }
  privateNodeTitles.add(key);
  savePrivateNodeTitles();
  let removedFromStd = false;
  const stdId = standardNodeIdFor(category, title);
  const lowerId = stdId ? stdId.toLowerCase() : '';
  if (lowerId && standardNodeIds.has(lowerId)) {
    if (invoke) {
      await invoke('remove_node_from_standard', { nodeId: stdId });
    }
    standardNodeIds.delete(lowerId);
    removedFromStd = true;
  }
  return { isPrivate: true, removedFromStd };
}

function createPrivateAndStdButtons({ category, title, summary = '', compact = false, onChange }) {
  const isPriv = isPrivateItem(title);
  const stdId = standardNodeIdFor(category, title);
  const inStd = !isPriv && standardNodeIds.has(stdId);

  const privBtn = document.createElement('button');
  privBtn.type = 'button';
  privBtn.className = 'map-edge-custom-btn';
  privBtn.textContent = isPriv ? '🔒' : '🔓';
  privBtn.style.color = isPriv ? '#fb4934' : '';
  privBtn.style.borderColor = isPriv ? '#fb4934' : '';
  privBtn.title = isPriv
    ? `Private ("${title}" stays in personal only) — click to unlock`
    : `Mark "${title}" as private (stays in personal only, locks out of standard.toml)`;
  privBtn.addEventListener('click', async () => {
    const res = await togglePrivateItem(category, title);
    if (onChange) onChange();
    showToast(
      res.isPrivate
        ? res.removedFromStd
          ? `Marked "${title}" private & removed from standard.toml`
          : `Marked "${title}" private (personal only)`
        : `Unlocked "${title}" (can now be saved to standard.toml)`
    );
  });

  const stdBtn = document.createElement('button');
  stdBtn.type = 'button';
  stdBtn.className = 'map-edge-custom-btn';
  stdBtn.textContent = compact ? (inStd ? '★' : '☆') : inStd ? '★ Std' : '☆ Std';
  if (isPriv) {
    stdBtn.disabled = true;
    stdBtn.style.opacity = '0.35';
    stdBtn.style.cursor = 'not-allowed';
    stdBtn.title = `"${title}" is private — unlock 🔒 to save to standard.toml`;
  } else {
    stdBtn.style.color = inStd ? '#fabd2f' : '';
    stdBtn.title = inStd
      ? `Remove "${title}" from standard.toml`
      : `Save "${title}" to standard.toml`;
    stdBtn.addEventListener('click', async () => {
      const res = await apiToggleStandard(category, title, summary);
      if (onChange) onChange();
      showToast(
        res.inStandard
          ? `Saved "${title}" to standard.toml`
          : `Removed "${title}" from standard.toml`
      );
    });
  }

  return { privBtn, stdBtn };
}
let placesCache = []; // [{ name, category: 'area'|'shop'|'park'|'chain', areas: string[] }]
let foodCache = []; // string[]
let activePlaceCategory = 'all';
let activeActivityCategory = 'all';
let draggedPlaceName = null;
let draggedActivityNodeId = null;
let attachedNodes = [];
let localPosts = [];
let postsCache = [];
const POST_EDGES_KEY = 'lovemap_post_edges_v1';
let postEdgesById = (() => {
  try {
    const raw = localStorage.getItem(POST_EDGES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
})(); // { [postId]: Edge[] }

function savePostEdgesById() {
  try {
    localStorage.setItem(POST_EDGES_KEY, JSON.stringify(postEdgesById));
  } catch {
    // ignore storage errors
  }
}
let postLocalAliasesById = {}; // { [postId]: [{ tag, targetNodeId }] }
let editingPostId = null;
let pendingEdges = []; // [{ from, to, kind }] (user-drawn / confirmed)
let proposedEdgeEdits = new Map(); // pairKey -> { flipped, kind, modality, note }
let compoundNodeLabels = new Map(); // compoundKey -> "Alice's home"
let compoundNodesMeta = new Map(); // compoundKey -> { label, parts, edges, kind, lastEdgeIdx, isTopLevel }
let expandedCompoundKeys = new Set(); // compoundKey -> expanded in Live Map
let dismissedProposedEdges = new Set(); // "from->to"
let pendingAliasMerges = []; // [{ tag, targetNodeId }]
let selectedPlaces = []; // Gmail/Outlook-style place chips
let pinnedNodeDates = {}; // { [mapKey]: string } (optional specific day/week/month/year)
let draggedMapKey = null;
let activeGlossaryTab = 'nodes'; // 'nodes' | 'common' | 'connectors' | 'permanent'
let refineFilterMode = 'all'; // 'all' | 'no-aliases' | 'unused'
let editingNodeId = null;
let editingAlias = null; // { nodeId, alias }
let pendingLearn = null; // { nodeId, nodeTitle, alias }
let toastTimer = null;

function cloneDefaults() {
  return DEFAULT_DEMO_NODES.map((n) => ({ ...n, aliases: [...n.aliases] }));
}

function loadLocalNodes() {
  try {
    const raw = localStorage.getItem(STORAGE_NODES_KEY);
    if (!raw) return cloneDefaults();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return cloneDefaults();
    return parsed.map((n) => ({
      id: String(n.id || ''),
      title: String(n.title || ''),
      aliases: Array.isArray(n.aliases) ? n.aliases.map(String) : [],
      summary: String(n.summary || ''),
    }));
  } catch {
    return cloneDefaults();
  }
}

function saveLocalNodes(nodes) {
  try {
    localStorage.setItem(STORAGE_NODES_KEY, JSON.stringify(nodes));
  } catch {
    // Ignore quota errors in private browsing.
  }
}

function loadLocalPosts() {
  try {
    const raw = localStorage.getItem(STORAGE_POSTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalPosts(posts) {
  try {
    localStorage.setItem(STORAGE_POSTS_KEY, JSON.stringify(posts));
  } catch {
    // Ignore quota errors in private browsing.
  }
}

function escapeTomlString(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n');
}

function serializeNodesToToml(nodes) {
  const lines = ['id = "personal"'];
  for (const node of nodes) {
    const aliases = (node.aliases || [])
      .map((a) => `"${escapeTomlString(a)}"`)
      .join(', ');
    lines.push('');
    lines.push('[[nodes]]');
    lines.push(`id = "${escapeTomlString(node.id)}"`);
    lines.push(`title = "${escapeTomlString(node.title)}"`);
    lines.push(`aliases = [${aliases}]`);
    lines.push(`summary = "${escapeTomlString(node.summary || '')}"`);
  }
  return lines.join('\n') + '\n';
}

function unescapeTomlString(str) {
  return str
    .replace(/\\n/g, '\n')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function parseTomlStringArray(raw) {
  const out = [];
  const re = /"((?:\\.|[^"\\])*)"/g;
  let match;
  while ((match = re.exec(raw)) !== null) {
    out.push(unescapeTomlString(match[1]));
  }
  return out;
}

function parseNodesFromToml(raw) {
  const parsedNodes = [];
  let current = null;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === '[[nodes]]') {
      if (current && current.id) parsedNodes.push(current);
      current = { id: '', title: '', aliases: [], summary: '' };
      continue;
    }
    if (trimmed.startsWith('[')) {
      if (current && current.id) parsedNodes.push(current);
      current = null;
      continue;
    }
    if (!current) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key === 'id' || key === 'title' || key === 'summary') {
      const m = val.match(/^"((?:\\.|[^"\\])*)"$/);
      if (m) current[key] = unescapeTomlString(m[1]);
    } else if (key === 'aliases') {
      const l = val.indexOf('[');
      const r = val.lastIndexOf(']');
      if (l !== -1 && r > l) {
        current.aliases = parseTomlStringArray(val.slice(l + 1, r));
      }
    }
  }
  if (current && current.id) parsedNodes.push(current);
  return parsedNodes;
}

function showToast(message, actionLabel = null, onAction = null) {
  toastMessageEl.textContent = message;
  if (actionLabel && onAction) {
    toastActionEl.textContent = actionLabel;
    toastActionEl.hidden = false;
    toastActionEl.onclick = () => {
      hideToast();
      onAction();
    };
  } else {
    toastActionEl.hidden = true;
    toastActionEl.onclick = null;
  }
  toastEl.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, actionLabel ? 8000 : 2800);
}

function hideToast() {
  toastEl.hidden = true;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
}

function addNodeLocal(node) {
  const id = String(node.id || '').trim();
  const title = String(node.title || '').trim();
  if (!id || !title) return false;
  const idLower = id.toLowerCase();
  const titleLower = title.toLowerCase();
  if (
    nodesCache.some(
      (n) =>
        n.id.toLowerCase() === idLower ||
        n.title.toLowerCase() === titleLower ||
        (n.aliases || []).some((a) => a.toLowerCase() === titleLower)
    )
  ) {
    return false;
  }
  nodesCache.push({
    id,
    title,
    aliases: Array.isArray(node.aliases) ? node.aliases.map(String) : [],
    summary: String(node.summary || ''),
  });
  saveLocalNodes(nodesCache);
  return true;
}

function addAliasLocal(nodeId, alias) {
  const trimmed = alias.trim();
  if (!trimmed) return false;
  const node = nodesCache.find((n) => n.id === nodeId);
  if (!node) return false;
  const lower = trimmed.toLowerCase();
  if (
    node.title.toLowerCase() === lower ||
    node.aliases.some((a) => a.toLowerCase() === lower)
  ) {
    return false;
  }
  node.aliases.push(trimmed);
  saveLocalNodes(nodesCache);
  return true;
}

function removeAliasLocal(nodeId, alias) {
  const lower = alias.trim().toLowerCase();
  const node = nodesCache.find((n) => n.id === nodeId);
  if (!node) return false;
  const before = node.aliases.length;
  node.aliases = node.aliases.filter((a) => a.toLowerCase() !== lower);
  if (node.aliases.length === before) return false;
  saveLocalNodes(nodesCache);
  return true;
}

function renameAliasLocal(nodeId, oldAlias, newAlias) {
  const oldTrimmed = oldAlias.trim();
  const newTrimmed = newAlias.trim();
  if (!oldTrimmed || !newTrimmed) return false;
  const node = nodesCache.find((n) => n.id === nodeId);
  if (!node) return false;
  const idx = node.aliases.findIndex((a) => a.toLowerCase() === oldTrimmed.toLowerCase());
  if (idx === -1) return false;
  const casingOnly = oldTrimmed.toLowerCase() === newTrimmed.toLowerCase();
  if (
    !casingOnly &&
    (node.title.toLowerCase() === newTrimmed.toLowerCase() ||
      node.aliases.some((a, i) => i !== idx && a.toLowerCase() === newTrimmed.toLowerCase()))
  ) {
    return false;
  }
  if (node.aliases[idx] === newTrimmed) return false;
  node.aliases[idx] = newTrimmed;
  saveLocalNodes(nodesCache);
  return true;
}

async function apiListNodes() {
  if (invoke) {
    nodesCache = await invoke('list_nodes');
  } else {
    nodesCache = loadLocalNodes();
  }
  return nodesCache;
}

async function apiAddNode(node) {
  const ok = invoke
    ? await invoke('add_node', { node })
    : addNodeLocal(node);
  if (ok) {
    await apiListNodes();
    await syncAllViews();
  }
  return ok;
}

async function apiAddEdge(edge) {
  if (!invoke) return true;
  return invoke('add_edge', { edge });
}

async function apiListCommonWords() {
  if (invoke) {
    commonWordsCache = await invoke('list_common_words');
  } else {
    try {
      commonWordsCache = JSON.parse(localStorage.getItem(STORAGE_COMMON_WORDS_KEY) || '[]');
    } catch {
      commonWordsCache = [];
    }
  }
  return commonWordsCache;
}

async function apiAddCommonWord(word) {
  const normalized = word.trim().toLowerCase();
  if (!normalized) return false;
  let ok = false;
  if (invoke) {
    ok = await invoke('add_common_word', { word: normalized });
  } else if (!commonWordsCache.includes(normalized)) {
    commonWordsCache.push(normalized);
    commonWordsCache.sort();
    try {
      localStorage.setItem(STORAGE_COMMON_WORDS_KEY, JSON.stringify(commonWordsCache));
    } catch {}
    ok = true;
  }
  if (ok) {
    await apiListCommonWords();
    renderDictionaryLists();
    renderRefineList();
  }
  return ok;
}

async function apiListCustomConnectors() {
  if (invoke) {
    customConnectorsCache = await invoke('list_custom_connectors');
  } else {
    try {
      customConnectorsCache = JSON.parse(localStorage.getItem(STORAGE_CONNECTORS_KEY) || '[]');
    } catch {
      customConnectorsCache = [];
    }
  }
  return customConnectorsCache;
}

async function apiAddCustomConnector(phrase, kind) {
  const normalized = phrase.trim().toLowerCase();
  if (!normalized) return false;
  let ok = false;
  if (invoke) {
    ok = await invoke('add_custom_connector', { phrase: normalized, kind });
  } else if (!customConnectorsCache.some((c) => c.phrase.toLowerCase() === normalized)) {
    customConnectorsCache.push({ phrase: normalized, kind });
    try {
      localStorage.setItem(STORAGE_CONNECTORS_KEY, JSON.stringify(customConnectorsCache));
    } catch {}
    ok = true;
  }
  if (ok) {
    await apiListCustomConnectors();
    renderDictionaryLists();
    renderRefineList();
    renderPostHighlights();
    renderComposerMap();
  }
  return ok;
}

function standardNodeIdFor(category, title) {
  const slug = String(title || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');
  return slug ? `std:${category}:${slug}` : '';
}

async function apiListStandardNodeIds() {
  if (invoke) {
    const ids = await invoke('list_standard_node_ids');
    standardNodeIds = new Set((ids || []).map((id) => String(id).toLowerCase()));
  }
  return standardNodeIds;
}

async function apiToggleStandard(category, title, summary = '') {
  if (isPrivateItem(title)) return { inStandard: false };
  const id = standardNodeIdFor(category, title);
  if (!id) return { inStandard: false };
  const lowerId = id.toLowerCase();
  if (standardNodeIds.has(lowerId)) {
    if (invoke) {
      await invoke('remove_node_from_standard', { nodeId: id });
    }
    standardNodeIds.delete(lowerId);
    return { inStandard: false };
  }
  const node = {
    id,
    title: String(title).trim(),
    aliases: [],
    summary,
  };
  if (invoke) {
    await invoke('promote_node_to_standard', { node });
  }
  standardNodeIds.add(lowerId);
  return { inStandard: true };
}

async function apiPromoteToStandard(category, title, summary = '') {
  if (isPrivateItem(title)) return false;
  const id = standardNodeIdFor(category, title);
  if (!id) return false;
  const node = {
    id,
    title: String(title).trim(),
    aliases: [],
    summary,
  };
  const ok = invoke ? await invoke('promote_node_to_standard', { node }) : true;
  if (ok) standardNodeIds.add(id.toLowerCase());
  return ok;
}

async function apiListStandardEdges() {
  if (invoke) {
    standardEdgesCache = await invoke('list_standard_edges');
  } else if (standardEdgesCache.length === 0) {
    try {
      const resp = await fetch('./packs/standard.toml');
      if (resp.ok) {
        const raw = await resp.text();
        const blocks = raw.split('[[edges]]').slice(1);
        standardEdgesCache = blocks
          .map((b) => ({
            from: b.match(/from\s*=\s*"([^"]+)"/)?.[1] || '',
            to: b.match(/to\s*=\s*"([^"]+)"/)?.[1] || '',
            kind: b.match(/kind\s*=\s*"([^"]+)"/)?.[1] || 'relates_to',
            modality: b.match(/modality\s*=\s*"([^"]+)"/)?.[1] || 'fact',
            note: b.match(/note\s*=\s*"([^"]+)"/)?.[1] || null,
          }))
          .filter((e) => e.from && e.to);
      }
    } catch {
      // Ignore in file:// preview
    }
  }
  return standardEdgesCache;
}

function fuzzyMatches(haystack, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  const h = String(haystack || '').toLowerCase();
  if (h.includes(q)) return true;
  let qi = 0;
  for (let hi = 0; hi < h.length && qi < q.length; hi += 1) {
    if (h[hi] === q[qi]) qi += 1;
  }
  return qi === q.length;
}

const PLACE_CATEGORY_LABELS = {
  area: 'Area',
  shop: 'Shop',
  park: 'Park',
  chain: 'Restaurant Chain',
};

function normalizePlaceEntry(raw) {
  if (typeof raw === 'string') {
    return { name: raw.trim(), category: 'area', areas: [] };
  }
  return {
    name: String(raw?.name || '').trim(),
    category: PLACE_CATEGORY_LABELS[raw?.category] ? raw.category : 'area',
    areas: Array.isArray(raw?.areas) ? raw.areas.map(String) : [],
  };
}

function loadPlaces() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_PLACES_KEY) || '[]');
    placesCache = Array.isArray(saved)
      ? saved.map(normalizePlaceEntry).filter((p) => p.name)
      : [];
  } catch {
    placesCache = [];
  }
  // Also collect any places already present on saved posts
  for (const p of postsCache) {
    if (!p.place_label) continue;
    for (const part of p.place_label.split(/[,;]+/).map((s) => s.trim()).filter(Boolean)) {
      if (!placesCache.some((x) => x.name.toLowerCase() === part.toLowerCase())) {
        placesCache.push({ name: part, category: 'area', areas: [] });
      }
    }
  }
}

function savePlaces() {
  const serialized = JSON.stringify(placesCache, null, 2);
  try {
    localStorage.setItem(STORAGE_PLACES_KEY, serialized);
  } catch {}
  if (invoke) {
    invoke('save_personal_places', { placesJson: serialized }).catch(() => {});
  }
}

function loadPlacePhotos() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_PLACE_PHOTOS_KEY) || '{}');
  } catch {
    return {};
  }
}

function getPlacePhotoList(photosMap, key) {
  const raw = photosMap[String(key || '').trim().toLowerCase()];
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === 'string') {
    if (raw.startsWith('[')) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter(Boolean);
      } catch {}
    }
    return [raw];
  }
  return [];
}

function savePlacePhotosList(placeName, list) {
  const key = String(placeName || '').trim().toLowerCase();
  if (!key) return;
  const photos = loadPlacePhotos();
  const clean = Array.isArray(list) ? list.filter(Boolean) : [];
  if (clean.length > 0) {
    photos[key] = clean;
  } else {
    delete photos[key];
  }
  try {
    localStorage.setItem(STORAGE_PLACE_PHOTOS_KEY, JSON.stringify(photos));
  } catch {}
  if (invoke) {
    invoke('save_personal_photo', {
      key: `place:${key}`,
      dataUrl: clean.length > 0 ? JSON.stringify(clean) : null,
    }).catch(() => {});
  }
}

function appendPlacePhotoFiles(placeKey, files, onDone) {
  const imageFiles = Array.from(files || []).filter((f) => f && f.type.startsWith('image/'));
  if (imageFiles.length === 0) return;
  const current = getPlacePhotoList(loadPlacePhotos(), placeKey);
  let remaining = imageFiles.length;
  for (const file of imageFiles) {
    readImageFileAsDataUrl(file, (dataUrl) => {
      if (dataUrl) current.push(dataUrl);
      remaining -= 1;
      if (remaining === 0) {
        savePlacePhotosList(placeKey, current);
        onDone(imageFiles.length);
      }
    });
  }
}

function buildMultiPhotoZone(photoKey, label, onRefresh) {
  const wrap = document.createElement('div');
  wrap.style.display = 'flex';
  wrap.style.flexDirection = 'column';
  wrap.style.gap = '0.35rem';

  const list = getPlacePhotoList(loadPlacePhotos(), photoKey);

  const photoZone = document.createElement('div');
  photoZone.className = 'profile-photo-zone';
  photoZone.title = 'Drop one or more photos here, or click to upload';

  if (list.length > 0) {
    const img = document.createElement('img');
    img.className = 'profile-photo-img';
    img.src = list[0];
    img.alt = `${label} photo`;
    photoZone.appendChild(img);
  } else {
    photoZone.textContent = 'Drop photos or click';
  }

  const photoInput = document.createElement('input');
  photoInput.type = 'file';
  photoInput.accept = 'image/*';
  photoInput.multiple = true;
  photoInput.hidden = true;
  photoInput.addEventListener('change', () => {
    const files = photoInput.files;
    photoInput.value = '';
    appendPlacePhotoFiles(photoKey, files, (n) => {
      onRefresh();
      showToast(`Added ${n} photo${n === 1 ? '' : 's'} to "${label}"`);
    });
  });

  photoZone.addEventListener('click', () => photoInput.click());
  photoZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    photoZone.classList.add('is-drop-target');
  });
  photoZone.addEventListener('dragleave', () => {
    photoZone.classList.remove('is-drop-target');
  });
  photoZone.addEventListener('drop', (e) => {
    e.preventDefault();
    photoZone.classList.remove('is-drop-target');
    appendPlacePhotoFiles(photoKey, e.dataTransfer?.files, (n) => {
      onRefresh();
      showToast(`Added ${n} photo${n === 1 ? '' : 's'} to "${label}"`);
    });
  });

  wrap.append(photoZone, photoInput);

  if (list.length > 0) {
    const thumbs = document.createElement('div');
    thumbs.className = 'photo-thumbs';
    list.forEach((src, idx) => {
      const tw = document.createElement('div');
      tw.className = 'photo-thumb-wrap';
      const ti = document.createElement('img');
      ti.className = 'photo-thumb-img';
      ti.src = src;
      ti.alt = `${label} ${idx + 1}`;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'photo-thumb-del';
      del.textContent = '×';
      del.title = 'Remove photo';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = list.filter((_, i) => i !== idx);
        savePlacePhotosList(photoKey, next);
        onRefresh();
      });
      tw.append(ti, del);
      thumbs.appendChild(tw);
    });
    const addMore = document.createElement('button');
    addMore.type = 'button';
    addMore.className = 'secondary-btn small-btn';
    addMore.textContent = '+';
    addMore.title = 'Add more photos';
    addMore.addEventListener('click', () => photoInput.click());
    thumbs.appendChild(addMore);
    wrap.appendChild(thumbs);
  }

  return wrap;
}

function savePlacePhoto(placeName, dataUrl) {
  savePlacePhotosList(placeName, dataUrl ? [dataUrl] : []);
}

function renderPlacesList() {
  if (!glossaryPlacesListEl) return;
  glossaryPlacesListEl.className = 'places-grid';
  if (glossaryCountPlacesEl) {
    glossaryCountPlacesEl.textContent = String(placesCache.length);
  }
  const q = refineFilterEl.value.trim();
  const visible = placesCache.filter((p) => {
    if (activePlaceCategory !== 'all' && p.category !== activePlaceCategory) return false;
    return fuzzyMatches(`${p.name} ${PLACE_CATEGORY_LABELS[p.category]} ${(p.areas || []).join(' ')}`, q);
  });
  glossaryPlacesListEl.innerHTML = '';
  if (visible.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'muted';
    empty.textContent =
      placesCache.length === 0
        ? 'No places yet — add one above or tag a Place in New Post.'
        : 'No places match your filter.';
    glossaryPlacesListEl.appendChild(empty);
    return;
  }

  const photos = loadPlacePhotos();
  for (const entry of visible) {
    const place = entry.name;
    const card = document.createElement('div');
    card.className = 'place-card';
    card.draggable = true;

    card.addEventListener('dragstart', (e) => {
      draggedPlaceName = place;
      e.dataTransfer?.setData('text/plain', place);
    });
    card.addEventListener('dragover', (e) => {
      if (draggedPlaceName && draggedPlaceName !== place && entry.category === 'area') {
        e.preventDefault();
        card.style.borderColor = 'var(--accent)';
      }
    });
    card.addEventListener('dragleave', () => {
      card.style.borderColor = '';
    });
    card.addEventListener('drop', (e) => {
      card.style.borderColor = '';
      if (!draggedPlaceName || draggedPlaceName === place || entry.category !== 'area') return;
      e.preventDefault();
      const sourceEntry = placesCache.find((p) => p.name === draggedPlaceName);
      draggedPlaceName = null;
      if (!sourceEntry) return;
      if (!sourceEntry.areas.some((a) => a.toLowerCase() === place.toLowerCase())) {
        sourceEntry.areas.push(place);
        savePlaces();
        renderPlacesList();
        showToast(`Linked "${sourceEntry.name}" → ${place}`);
      }
    });

    const catBadge = document.createElement('span');
    catBadge.className = 'profile-role-badge';
    catBadge.textContent = PLACE_CATEGORY_LABELS[entry.category] || 'Area';

    const photoWidget = buildMultiPhotoZone(place, place, renderPlacesList);

    const footer = document.createElement('div');
    footer.className = 'place-card-footer';

    const labelBtn = document.createElement('button');
    labelBtn.type = 'button';
    labelBtn.className = 'alias-label-btn';
    labelBtn.title = 'Click to edit place';
    labelBtn.textContent = place;
    labelBtn.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'alias-edit-input';
      input.value = place;
      const commit = () => {
        const next = input.value.trim();
        if (next && next !== place) {
          entry.name = next;
          if (savedPhoto) {
            savePlacePhoto(next, savedPhoto);
            savePlacePhoto(place, null);
          }
          savePlaces();
          updatePlaceSuggestions();
          showToast(`Updated place "${place}" → "${next}"`);
        }
        renderPlacesList();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        else if (e.key === 'Escape') renderPlacesList();
      });
      input.addEventListener('blur', commit);
      labelBtn.replaceWith(input);
      input.focus();
      input.select();
    });

    const query = entry.areas && entry.areas.length > 0
      ? `${place} ${entry.areas[0]}`
      : place;
    let mapFrame = document.createElement('iframe');
    mapFrame.className = 'place-map-frame';
    mapFrame.loading = 'lazy';
    mapFrame.referrerPolicy = 'no-referrer-when-downgrade';
    mapFrame.src = `https://maps.google.com/maps?q=${encodeURIComponent(query)}&output=embed`;

    const mapBtn = document.createElement('button');
    mapBtn.type = 'button';
    mapBtn.className = 'map-edge-custom-btn';
    mapBtn.textContent = 'Hide Map';
    mapBtn.title = `Toggle Google Map for "${place}"`;
    mapBtn.addEventListener('click', () => {
      if (mapFrame.hidden) {
        mapFrame.hidden = false;
        mapBtn.textContent = 'Hide Map';
      } else {
        mapFrame.hidden = true;
        mapBtn.textContent = 'Show Map';
      }
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'alias-remove-btn';
    delBtn.textContent = '×';
    delBtn.title = `Delete "${place}"`;
    delBtn.addEventListener('click', () => {
      placesCache = placesCache.filter((p) => p.name !== place);
      savePlacePhoto(place, null);
      savePlaces();
      updatePlaceSuggestions();
      renderPlacesList();
      showToast(`Deleted place "${place}"`);
    });

    const { privBtn, stdBtn } = createPrivateAndStdButtons({
      category: 'place',
      title: place,
      summary: `${PLACE_CATEGORY_LABELS[entry.category] || 'Place'}${entry.areas?.length ? ` (${entry.areas.join(', ')})` : ''}`,
      compact: false,
      onChange: () => renderPlacesList(),
    });

    const gLink = document.createElement('a');
    gLink.href = `https://www.google.com/search?q=${encodeURIComponent(place)}`;
    gLink.target = '_blank';
    gLink.rel = 'noopener noreferrer';
    gLink.className = 'map-edge-custom-btn';
    gLink.style.textDecoration = 'none';
    gLink.textContent = '🔍';
    gLink.title = `Search "${place}" on Google`;

    const rightBtns = document.createElement('div');
    rightBtns.style.display = 'inline-flex';
    rightBtns.style.alignItems = 'center';
    rightBtns.style.gap = '0.2rem';
    rightBtns.append(gLink, privBtn, stdBtn, mapBtn, delBtn);

    footer.append(labelBtn, rightBtns);
    card.append(catBadge, photoWidget, footer, mapFrame);

    if (entry.areas && entry.areas.length > 0) {
      const areaChips = document.createElement('div');
      areaChips.className = 'place-chips';
      for (const areaName of entry.areas) {
        const chip = document.createElement('span');
        chip.className = 'place-chip';
        chip.textContent = areaName;
        const rmArea = document.createElement('button');
        rmArea.type = 'button';
        rmArea.className = 'pill-remove';
        rmArea.textContent = '×';
        rmArea.addEventListener('click', () => {
          entry.areas = entry.areas.filter((a) => a !== areaName);
          savePlaces();
          renderPlacesList();
        });
        chip.appendChild(rmArea);
        areaChips.appendChild(chip);
      }
      card.appendChild(areaChips);
    }

    glossaryPlacesListEl.appendChild(card);
  }
}

function loadFood() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_FOOD_KEY) || '[]');
    foodCache = Array.isArray(saved) ? saved.map(String).filter(Boolean) : [];
  } catch {
    foodCache = [];
  }
}

function saveFood() {
  try {
    localStorage.setItem(STORAGE_FOOD_KEY, JSON.stringify(foodCache));
  } catch {}
}

function renderAllCategoryLists() {
  const q = refineFilterEl.value.trim();
  for (const cfg of NODE_CATEGORY_PANELS) {
    if (!cfg.listEl) continue;
    const catNodes = nodesCache.filter((n) => n.category === cfg.key);
    if (cfg.countEl) cfg.countEl.textContent = String(catNodes.length);
    const visible = catNodes.filter((n) => fuzzyMatches(n.title, q));
    cfg.listEl.innerHTML = '';
    if (visible.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'muted';
      empty.textContent =
        catNodes.length === 0
          ? `No ${cfg.label.toLowerCase()} yet — add one above.`
          : `No ${cfg.label.toLowerCase()} match your search.`;
      cfg.listEl.appendChild(empty);
      continue;
    }

    for (const node of visible) {
      const chip = document.createElement('span');
      chip.className = 'alias-chip';

      const labelBtn = document.createElement('button');
      labelBtn.type = 'button';
      labelBtn.className = 'alias-label-btn';
      labelBtn.title = `Click to edit ${cfg.label.toLowerCase()} item`;
      labelBtn.textContent = node.title;
      labelBtn.addEventListener('click', () => {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'alias-edit-input';
        input.value = node.title;
        const commit = async () => {
          const next = input.value.trim();
          if (next && next !== node.title) {
            await apiUpdateNode(node.id, next, node.summary || '');
            showToast(`Updated "${node.title}" → "${next}"`);
          } else {
            renderAllCategoryLists();
          }
        };
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit(); }
          else if (e.key === 'Escape') renderAllCategoryLists();
        });
        input.addEventListener('blur', commit);
        chip.replaceWith(input);
        input.focus();
        input.select();
      });

      const { privBtn, stdBtn } = createPrivateAndStdButtons({
        category: cfg.key,
        title: node.title,
        summary: cfg.label,
        compact: true,
        onChange: () => {
          renderAllCategoryLists();
          renderActivitiesGrid();
        },
      });

      const gLink = document.createElement('a');
      gLink.href = `https://www.google.com/search?q=${encodeURIComponent(`${node.title} ${cfg.label}`)}`;
      gLink.target = '_blank';
      gLink.rel = 'noopener noreferrer';
      gLink.className = 'map-edge-custom-btn';
      gLink.style.textDecoration = 'none';
      gLink.textContent = '🔍';
      gLink.title = `Search "${node.title}" on Google`;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'alias-remove-btn';
      delBtn.textContent = '×';
      delBtn.title = `Return "${node.title}" to unsorted Glossary`;
      delBtn.addEventListener('click', async () => {
        await apiSetNodeCategory(node.id, 'unsorted');
        showToast(`Returned "${node.title}" to unsorted Glossary`);
      });

      chip.append(labelBtn, gLink, privBtn, stdBtn, delBtn);
      cfg.listEl.appendChild(chip);
    }
  }
}

const ACTIVITY_CATEGORY_LABELS = {
  hobby: 'Hobby',
  movie: 'Movie',
  game: 'Game / Board Game',
  food: 'Food',
};

function loadActivityExtraCats() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_ACTIVITY_EXTRA_CATS_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveActivityExtraCats(map) {
  try {
    localStorage.setItem(STORAGE_ACTIVITY_EXTRA_CATS_KEY, JSON.stringify(map));
  } catch {}
}

function getNodeActivityCategories(node) {
  const cats = [];
  if (ACTIVITY_CATEGORY_LABELS[node.category]) cats.push(node.category);
  const extras = loadActivityExtraCats()[node.id] || [];
  for (const c of extras) {
    if (ACTIVITY_CATEGORY_LABELS[c] && !cats.includes(c)) cats.push(c);
  }
  return cats;
}

function openActivityDropMenu(x, y, node, targetCat) {
  closeNodeContextMenu();
  const menu = document.createElement('div');
  menu.className = 'node-context-menu';
  menu.style.left = `${Math.min(x, window.innerWidth - 240)}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - 160)}px`;

  const title = document.createElement('div');
  title.className = 'node-context-title';
  title.textContent = `"${node.title}" → ${ACTIVITY_CATEGORY_LABELS[targetCat] || targetCat}`;
  menu.appendChild(title);

  const moveBtn = document.createElement('button');
  moveBtn.type = 'button';
  moveBtn.className = 'node-context-item';
  moveBtn.textContent = `Move to ${ACTIVITY_CATEGORY_LABELS[targetCat] || targetCat}`;
  moveBtn.addEventListener('click', async () => {
    closeNodeContextMenu();
    const map = loadActivityExtraCats();
    delete map[node.id];
    saveActivityExtraCats(map);
    await apiSetNodeCategory(node.id, targetCat);
    showToast(`Moved "${node.title}" → ${ACTIVITY_CATEGORY_LABELS[targetCat] || targetCat}`);
  });

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'node-context-item';
  copyBtn.textContent = `Copy to ${ACTIVITY_CATEGORY_LABELS[targetCat] || targetCat} (keep both)`;
  copyBtn.addEventListener('click', () => {
    closeNodeContextMenu();
    const map = loadActivityExtraCats();
    const list = Array.isArray(map[node.id]) ? map[node.id] : [];
    if (!list.includes(targetCat) && node.category !== targetCat) {
      list.push(targetCat);
      map[node.id] = list;
      saveActivityExtraCats(map);
    }
    renderActivitiesGrid();
    showToast(`Copied "${node.title}" to ${ACTIVITY_CATEGORY_LABELS[targetCat] || targetCat}`);
  });

  menu.append(moveBtn, copyBtn);
  document.body.appendChild(menu);
  activeContextMenuEl = menu;
}

function renderActivitiesGrid() {
  if (!activitiesGridListEl) return;
  const activityNodes = nodesCache.filter((n) => getNodeActivityCategories(n).length > 0);
  if (activitiesCountBadgeEl) {
    activitiesCountBadgeEl.textContent = String(activityNodes.length);
  }
  const visible = activityNodes.filter((n) => {
    if (activeActivityCategory === 'all') return true;
    return getNodeActivityCategories(n).includes(activeActivityCategory);
  });
  activitiesGridListEl.innerHTML = '';
  if (visible.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'muted';
    empty.textContent =
      activityNodes.length === 0
        ? 'No activities yet — add a hobby, movie, game, or food above.'
        : 'No activities in this category yet.';
    activitiesGridListEl.appendChild(empty);
    return;
  }

  const photos = loadPlacePhotos();
  for (const node of visible) {
    const card = document.createElement('div');
    card.className = 'place-card';
    card.draggable = true;
    card.addEventListener('dragstart', (e) => {
      draggedActivityNodeId = node.id;
      e.dataTransfer?.setData('text/plain', node.id);
    });
    card.addEventListener('dragend', () => {
      draggedActivityNodeId = null;
    });

    const badgesWrap = document.createElement('div');
    badgesWrap.style.display = 'flex';
    badgesWrap.style.flexWrap = 'wrap';
    badgesWrap.style.gap = '0.3rem';
    for (const c of getNodeActivityCategories(node)) {
      const catBadge = document.createElement('span');
      catBadge.className = 'profile-role-badge';
      catBadge.textContent = ACTIVITY_CATEGORY_LABELS[c] || 'Activity';
      badgesWrap.appendChild(catBadge);
    }

    const photoKey = `activity:${node.id}`;
    const photoWidget = buildMultiPhotoZone(photoKey, node.title, renderActivitiesGrid);

    const footer = document.createElement('div');
    footer.className = 'place-card-footer';

    const labelBtn = document.createElement('button');
    labelBtn.type = 'button';
    labelBtn.className = 'alias-label-btn';
    labelBtn.title = 'Click to rename activity';
    labelBtn.textContent = node.title;
    labelBtn.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'alias-edit-input';
      input.value = node.title;
      const commit = async () => {
        const next = input.value.trim();
        if (next && next !== node.title) {
          await apiUpdateNode(node.id, next, node.summary || '');
          showToast(`Renamed "${node.title}" → "${next}"`);
        } else {
          renderActivitiesGrid();
        }
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        else if (e.key === 'Escape') renderActivitiesGrid();
      });
      input.addEventListener('blur', commit);
      labelBtn.replaceWith(input);
      input.focus();
      input.select();
    });

    const { privBtn, stdBtn } = createPrivateAndStdButtons({
      category: node.category,
      title: node.title,
      summary: ACTIVITY_CATEGORY_LABELS[node.category] || 'Activity',
      compact: false,
      onChange: () => {
        renderActivitiesGrid();
        renderAllCategoryLists();
      },
    });

    const gLink = document.createElement('a');
    gLink.href = `https://www.google.com/search?q=${encodeURIComponent(`${node.title} ${ACTIVITY_CATEGORY_LABELS[node.category] || ''}`.trim())}`;
    gLink.target = '_blank';
    gLink.rel = 'noopener noreferrer';
    gLink.className = 'map-edge-custom-btn';
    gLink.style.textDecoration = 'none';
    gLink.textContent = '🔍';
    gLink.title = `Search "${node.title}" on Google`;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'alias-remove-btn';
    delBtn.textContent = '×';
    delBtn.title = `Return "${node.title}" to unsorted Glossary`;
    delBtn.addEventListener('click', async () => {
      await apiSetNodeCategory(node.id, 'unsorted');
      showToast(`Returned "${node.title}" to unsorted Glossary`);
    });

    const rightBtns = document.createElement('div');
    rightBtns.style.display = 'inline-flex';
    rightBtns.style.alignItems = 'center';
    rightBtns.style.gap = '0.2rem';
    rightBtns.append(gLink, privBtn, stdBtn, delBtn);

    footer.append(labelBtn, rightBtns);
    const searchQuery = `${node.title} ${ACTIVITY_CATEGORY_LABELS[node.category] || ''}`.trim();
    const googlePreview = buildPostLinkPreviewCard({
      url: `https://www.google.com/search?q=${encodeURIComponent(searchQuery)}`,
      label: `Search "${node.title}" on Google`,
      wikiQuery: node.title,
    });
    if (googlePreview) {
      googlePreview.style.marginTop = '0.4rem';
      card.append(badgesWrap, photoWidget, footer, googlePreview);
    } else {
      card.append(badgesWrap, photoWidget, footer);
    }
    activitiesGridListEl.appendChild(card);
  }
}

function renderFoodList() {
  renderAllCategoryLists();
  renderActivitiesGrid();
}

function setGlossaryTab(tab) {
  activeGlossaryTab = tab;
  for (const btn of glossaryTabButtons) {
    btn.classList.toggle('active', btn.dataset.glossaryTab === tab);
  }
  if (nodesSubfiltersEl) nodesSubfiltersEl.hidden = tab !== 'nodes';
  if (refineNodeListEl) refineNodeListEl.hidden = tab !== 'nodes';
  for (const cfg of NODE_CATEGORY_PANELS) {
    if (cfg.panelEl) cfg.panelEl.hidden = tab !== cfg.key;
  }
  if (glossaryPanelCommonEl) glossaryPanelCommonEl.hidden = tab !== 'common';
  if (glossaryPanelConnectorsEl) glossaryPanelConnectorsEl.hidden = tab !== 'connectors';
  if (glossaryPanelModalitiesEl) glossaryPanelModalitiesEl.hidden = tab !== 'modalities';
  if (glossaryPanelPermanentEl) glossaryPanelPermanentEl.hidden = tab !== 'permanent';
  renderRefineList();
  renderAllCategoryLists();
  renderDictionaryLists();
  renderCustomModalitiesList();
  renderStandardEdgesList();
}

function renderStandardEdgesList() {
  if (!standardEdgesListEl) return;
  if (glossaryCountPermanentEl) {
    glossaryCountPermanentEl.textContent = String(standardEdgesCache.length);
  }
  const q = refineFilterEl.value.trim();
  const visibleEdges = standardEdgesCache.filter((edge) => {
    const fromTitle = nodeById(edge.from)?.title || edge.from;
    const toTitle = nodeById(edge.to)?.title || edge.to;
    const label = `${fromTitle} ${edge.note || edge.kind} ${toTitle}`;
    return fuzzyMatches(label, q);
  });
  standardEdgesListEl.innerHTML = '';
  if (visibleEdges.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'muted';
    empty.textContent =
      standardEdgesCache.length === 0
        ? 'No permanent connections yet — click "Save connections permanent" on a post.'
        : 'No permanent connections match your search.';
    standardEdgesListEl.appendChild(empty);
    return;
  }

  for (const edge of visibleEdges) {
    const pill = document.createElement('span');
    pill.className = 'map-edge-pill is-confirmed';

    const fromSpan = document.createElement('span');
    fromSpan.textContent = nodeById(edge.from)?.title || edge.from;

    const select = document.createElement('select');
    select.className = 'map-edge-select';
    for (const kind of EDGE_KINDS) {
      const opt = document.createElement('option');
      opt.value = `kind:${kind}`;
      opt.textContent = formatEdgeKindLabel(kind);
      select.appendChild(opt);
    }
    for (const c of customConnectorsCache) {
      const opt = document.createElement('option');
      opt.value = `custom:${c.kind}:${c.phrase}`;
      opt.textContent = c.phrase;
      select.appendChild(opt);
    }
    if (
      edge.note &&
      !customConnectorsCache.some((c) => c.phrase.toLowerCase() === edge.note.toLowerCase())
    ) {
      const opt = document.createElement('option');
      opt.value = `custom:${edge.kind}:${edge.note}`;
      opt.textContent = edge.note;
      select.appendChild(opt);
    }
    if (edge.note) {
      const matchVal = Array.from(select.options).find(
        (o) => o.value.startsWith('custom:') && o.textContent.toLowerCase() === edge.note.toLowerCase()
      )?.value;
      select.value = matchVal || `kind:${edge.kind}`;
    } else {
      select.value = `kind:${edge.kind}`;
    }

    select.addEventListener('change', async () => {
      const val = select.value;
      let nextKind = edge.kind;
      let nextNote = null;
      if (val.startsWith('kind:')) {
        nextKind = val.slice(5);
      } else if (val.startsWith('custom:')) {
        const rest = val.slice(7);
        const colon = rest.indexOf(':');
        nextKind = rest.slice(0, colon);
        nextNote = rest.slice(colon + 1);
      }
      const nextEdge = { ...edge, kind: nextKind, note: nextNote };
      if (invoke) {
        await invoke('update_standard_edge', { oldEdge: edge, newEdge: nextEdge });
        await apiListStandardEdges();
  await apiListStandardNodeIds();
      } else {
        edge.kind = nextKind;
        edge.note = nextNote;
      }
      renderStandardEdgesList();
      showToast('Updated permanent connection in standard.toml');
    });

    const toSpan = document.createElement('span');
    toSpan.textContent = nodeById(edge.to)?.title || edge.to;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'pill-remove';
    delBtn.textContent = '×';
    delBtn.title = 'Delete permanent connection';
    delBtn.addEventListener('click', async () => {
      if (invoke) {
        await invoke('remove_standard_edge', { edge });
        await apiListStandardEdges();
  await apiListStandardNodeIds();
      } else {
        standardEdgesCache = standardEdgesCache.filter((e) => e !== edge);
      }
      renderStandardEdgesList();
      showToast('Deleted permanent connection from standard.toml');
    });

    pill.append(fromSpan, select, toSpan, delBtn);
    standardEdgesListEl.appendChild(pill);
  }
}

async function apiUpdateNode(nodeId, title, summary) {
  let ok = false;
  if (invoke) {
    ok = await invoke('update_node', { nodeId, title, summary });
  } else {
    const node = nodesCache.find((n) => n.id === nodeId);
    if (node && title.trim()) {
      node.title = title.trim();
      node.summary = summary.trim();
      saveLocalNodes(nodesCache);
      ok = true;
    }
  }
  if (ok) {
    await apiListNodes();
    await syncAllViews();
  }
  return ok;
}

async function apiSetNodeCategory(nodeId, category) {
  let ok = false;
  if (invoke) {
    ok = await invoke('set_node_category', { nodeId, category });
  } else {
    const node = nodesCache.find((n) => n.id === nodeId);
    if (node) {
      node.category = category;
      saveLocalNodes(nodesCache);
      ok = true;
    }
  }
  if (ok) {
    await apiListNodes();
    await syncAllViews();
  }
  return ok;
}

async function apiRemoveNode(nodeId) {
  let ok = false;
  if (invoke) {
    ok = await invoke('remove_node', { nodeId });
  } else {
    const before = nodesCache.length;
    nodesCache = nodesCache.filter((n) => n.id !== nodeId);
    ok = nodesCache.length !== before;
    if (ok) saveLocalNodes(nodesCache);
  }
  if (ok) {
    attachedNodes = attachedNodes.filter((id) => id !== nodeId);
    await apiListNodes();
    await syncAllViews();
  }
  return ok;
}

async function apiRenameCommonWord(oldWord, newWord) {
  const next = newWord.trim().toLowerCase();
  if (!next) return false;
  let ok = false;
  if (invoke) {
    ok = await invoke('rename_common_word', { oldWord, newWord: next });
  } else {
    const idx = commonWordsCache.indexOf(oldWord);
    if (idx !== -1 && !commonWordsCache.includes(next)) {
      commonWordsCache[idx] = next;
      commonWordsCache.sort();
      try { localStorage.setItem(STORAGE_COMMON_WORDS_KEY, JSON.stringify(commonWordsCache)); } catch {}
      ok = true;
    }
  }
  if (ok) {
    await apiListCommonWords();
    renderDictionaryLists();
    renderRefineList();
  }
  return ok;
}

async function apiRemoveCommonWord(word) {
  let ok = false;
  if (invoke) {
    ok = await invoke('remove_common_word', { word });
  } else {
    const before = commonWordsCache.length;
    commonWordsCache = commonWordsCache.filter((w) => w !== word);
    ok = commonWordsCache.length !== before;
    if (ok) {
      try { localStorage.setItem(STORAGE_COMMON_WORDS_KEY, JSON.stringify(commonWordsCache)); } catch {}
    }
  }
  if (ok) {
    await apiListCommonWords();
    renderDictionaryLists();
    renderRefineList();
  }
  return ok;
}

async function apiUpdateCustomConnector(oldPhrase, newPhrase, kind) {
  const next = newPhrase.trim().toLowerCase();
  if (!next) return false;
  let ok = false;
  if (invoke) {
    ok = await invoke('update_custom_connector', { oldPhrase, newPhrase: next, kind });
  } else {
    const target = customConnectorsCache.find((c) => c.phrase === oldPhrase);
    if (target) {
      target.phrase = next;
      target.kind = kind;
      try { localStorage.setItem(STORAGE_CONNECTORS_KEY, JSON.stringify(customConnectorsCache)); } catch {}
      ok = true;
    }
  }
  if (ok) {
    await apiListCustomConnectors();
    renderDictionaryLists();
    renderRefineList();
    renderPostHighlights();
    renderComposerMap();
  }
  return ok;
}

async function apiRemoveCustomConnector(phrase) {
  let ok = false;
  if (invoke) {
    ok = await invoke('remove_custom_connector', { phrase });
  } else {
    const before = customConnectorsCache.length;
    customConnectorsCache = customConnectorsCache.filter((c) => c.phrase !== phrase);
    ok = customConnectorsCache.length !== before;
    if (ok) {
      try { localStorage.setItem(STORAGE_CONNECTORS_KEY, JSON.stringify(customConnectorsCache)); } catch {}
    }
  }
  if (ok) {
    await apiListCustomConnectors();
    renderDictionaryLists();
    renderRefineList();
    renderPostHighlights();
    renderComposerMap();
  }
  return ok;
}

function updateDictionaryAutocomplete() {
  if (glossaryAllWordsSuggestionsEl) {
    const seen = new Set();
    glossaryAllWordsSuggestionsEl.innerHTML = '';
    const addWord = (w) => {
      const t = String(w || '').trim().toLowerCase();
      if (!t || seen.has(t)) return;
      seen.add(t);
      const opt = document.createElement('option');
      opt.value = t;
      glossaryAllWordsSuggestionsEl.appendChild(opt);
    };
    for (const w of commonWordsCache) addWord(w);
    for (const n of nodesCache) {
      addWord(n.title);
      for (const a of n.aliases || []) addWord(a);
    }
    for (const p of postsCache) {
      for (const word of String(p.text || '').split(/[^a-zA-Z0-9_-]+/)) {
        if (word.length >= 2) addWord(word);
      }
    }
  }

  if (connectorSuggestionsEl) {
    const seen = new Set();
    connectorSuggestionsEl.innerHTML = '';
    for (const phrase of [...customConnectorsCache.map((c) => c.phrase), ...BUILTIN_CONNECTOR_CUES]) {
      const t = String(phrase || '').trim().toLowerCase();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      const opt = document.createElement('option');
      opt.value = t;
      connectorSuggestionsEl.appendChild(opt);
    }
  }
}

function renderDictionaryLists() {
  updateDictionaryAutocomplete();
  if (!commonWordsListEl || !customConnectorsListEl) return;
  const q = refineFilterEl.value.trim();

  if (glossaryCountCommonEl) {
    glossaryCountCommonEl.textContent = String(commonWordsCache.length);
  }
  if (glossaryCountConnectorsEl) {
    glossaryCountConnectorsEl.textContent = String(customConnectorsCache.length);
  }

  const visibleCommon = commonWordsCache.filter((w) => fuzzyMatches(w, q));
  commonWordsListEl.innerHTML = '';
  if (visibleCommon.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'muted';
    empty.textContent =
      commonWordsCache.length === 0
        ? 'No custom common words yet.'
        : 'No common words match your search.';
    commonWordsListEl.appendChild(empty);
  } else {
    for (const w of visibleCommon) {
      const chip = document.createElement('span');
      chip.className = 'alias-chip';

      const labelBtn = document.createElement('button');
      labelBtn.type = 'button';
      labelBtn.className = 'alias-label-btn';
      labelBtn.title = 'Click to edit common word';
      labelBtn.textContent = w;
      labelBtn.addEventListener('click', () => {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'alias-edit-input';
        input.value = w;
        const commit = async () => {
          const next = input.value.trim().toLowerCase();
          if (next && next !== w) {
            await apiRenameCommonWord(w, next);
            showToast(`Updated common word "${w}" → "${next}"`);
          } else {
            renderDictionaryLists();
          }
        };
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit(); }
          else if (e.key === 'Escape') renderDictionaryLists();
        });
        input.addEventListener('blur', commit);
        chip.replaceWith(input);
        input.focus();
        input.select();
      });

      const { privBtn, stdBtn } = createPrivateAndStdButtons({
        category: 'common',
        title: w,
        summary: 'Common word',
        compact: true,
        onChange: () => renderDictionaryLists(),
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'alias-remove-btn';
      delBtn.textContent = '×';
      delBtn.title = `Delete "${w}"`;
      delBtn.addEventListener('click', async () => {
        await apiRemoveCommonWord(w);
        showToast(`Deleted "${w}" from common_words.toml`);
      });

      chip.append(labelBtn, privBtn, stdBtn, delBtn);
      commonWordsListEl.appendChild(chip);
    }
  }

  const visibleConnectors = customConnectorsCache.filter((c) =>
    fuzzyMatches(`${c.phrase} ${c.kind}`, q)
  );
  customConnectorsListEl.innerHTML = '';
  if (visibleConnectors.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'muted';
    empty.textContent =
      customConnectorsCache.length === 0
        ? 'No custom connectors yet.'
        : 'No custom connectors match your search.';
    customConnectorsListEl.appendChild(empty);
  } else {
    for (const c of visibleConnectors) {
      const chip = document.createElement('span');
      chip.className = 'alias-chip';

      const labelBtn = document.createElement('button');
      labelBtn.type = 'button';
      labelBtn.className = 'alias-label-btn';
      labelBtn.title = 'Click to edit connector phrase';
      labelBtn.textContent = `${c.phrase} (${String(c.kind).replace(/_/g, ' ')})`;
      labelBtn.addEventListener('click', () => {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'alias-edit-input';
        input.value = c.phrase;
        const commit = async () => {
          const next = input.value.trim().toLowerCase();
          if (next && next !== c.phrase) {
            await apiUpdateCustomConnector(c.phrase, next, c.kind);
            showToast(`Updated connector "${c.phrase}" → "${next}"`);
          } else {
            renderDictionaryLists();
          }
        };
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit(); }
          else if (e.key === 'Escape') renderDictionaryLists();
        });
        input.addEventListener('blur', commit);
        chip.replaceWith(input);
        input.focus();
        input.select();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'alias-remove-btn';
      delBtn.textContent = '×';
      delBtn.title = `Delete "${c.phrase}"`;
      delBtn.addEventListener('click', async () => {
        await apiRemoveCustomConnector(c.phrase);
        showToast(`Deleted "${c.phrase}" from predicates_en.toml`);
      });

      chip.append(labelBtn, delBtn);
      customConnectorsListEl.appendChild(chip);
    }
  }
}

async function apiAddAlias(nodeId, alias) {
  const ok = invoke
    ? await invoke('add_alias', { nodeId, alias })
    : addAliasLocal(nodeId, alias);
  if (ok) {
    await apiListNodes();
    await syncAllViews();
  }
  return ok;
}

async function apiRemoveAlias(nodeId, alias) {
  const ok = invoke
    ? await invoke('remove_alias', { nodeId, alias })
    : removeAliasLocal(nodeId, alias);
  if (ok) {
    await apiListNodes();
    await syncAllViews();
  }
  return ok;
}

async function apiRenameAlias(nodeId, oldAlias, newAlias) {
  const ok = invoke
    ? await invoke('rename_alias', { nodeId, oldAlias, newAlias })
    : renameAliasLocal(nodeId, oldAlias, newAlias);
  if (ok) {
    await apiListNodes();
    await syncAllViews();
  }
  return ok;
}

async function apiExportToml() {
  if (invoke) {
    return invoke('export_pack_toml');
  }
  return serializeNodesToToml(nodesCache);
}

async function apiImportToml(tomlText) {
  if (invoke) {
    const summary = await invoke('import_pack_toml', { toml: tomlText });
    await apiListNodes();
    await syncAllViews();
    return summary;
  }

  const incoming = parseNodesFromToml(tomlText);
  let nodesAdded = 0;
  let aliasesAdded = 0;
  for (const node of incoming) {
    let existing = nodesCache.find((n) => n.id === node.id);
    if (!existing) {
      existing = {
        id: node.id,
        title: node.title || node.id,
        aliases: [],
        summary: node.summary || '',
      };
      nodesCache.push(existing);
      nodesAdded += 1;
    }
    for (const alias of node.aliases || []) {
      if (addAliasLocal(existing.id, alias)) {
        aliasesAdded += 1;
      }
    }
  }
  saveLocalNodes(nodesCache);
  await syncAllViews();
  return { nodes_added: nodesAdded, aliases_added: aliasesAdded };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesWholePhrase(haystack, needle) {
  if (!needle.trim()) return false;
  const pattern = new RegExp(`(^|[^a-zA-Z0-9_])${escapeRegExp(needle.trim())}($|[^a-zA-Z0-9_])`, 'i');
  return pattern.test(haystack);
}

function trailingWordPrefix(text) {
  const match = text.match(/([a-zA-Z0-9_]{2,})$/);
  return match ? match[1].toLowerCase() : '';
}

function extractHashtags(text) {
  const seen = new Set();
  const tags = [];
  const re = /(^|[^\w])#([a-zA-Z0-9][a-zA-Z0-9_-]*)/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    const raw = match[2];
    const key = raw.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(raw);
    }
  }
  return tags;
}

function trailingHashtag(text) {
  const match = text.match(/(?:^|[^\w])#([a-zA-Z0-9][a-zA-Z0-9_-]*)$/);
  return match ? match[1] : '';
}

function normalizeTagForMatch(tag) {
  return tag.trim().toLowerCase().replace(/[-_]+/g, ' ');
}

function findNodeForHashtag(tag) {
  const rawLower = tag.trim().toLowerCase();
  const norm = normalizeTagForMatch(tag);
  if (!rawLower) return null;
  for (const node of nodesCache) {
    const idLower = node.id.toLowerCase();
    const idSuffix = idLower.includes(':') ? idLower.slice(idLower.indexOf(':') + 1) : idLower;
    if (idLower === rawLower || idSuffix === rawLower) return node;
    if (node.title.toLowerCase() === rawLower || node.title.toLowerCase() === norm) return node;
    if (
      (node.aliases || []).some(
        (a) => a.toLowerCase() === rawLower || a.toLowerCase() === norm
      )
    ) {
      return node;
    }
  }
  return null;
}

function buildNodeFromHashtag(tag) {
  const slug = tag.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  const words = tag.trim().split(/[-_]+/).filter(Boolean);
  const title =
    words.length > 1
      ? words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
      : tag.trim();
  const aliases = title.toLowerCase() !== tag.trim().toLowerCase() ? [tag.trim()] : [];
  return {
    id: `love:${slug}`,
    title,
    aliases,
    summary: '',
  };
}

function suggestLocally(postText, query) {
  const q = query.trim().toLowerCase();
  const available = nodesCache.filter((n) => !attachedNodes.includes(n.id));
  const hits = [];

  if (!q) {
    if (!postText.trim()) {
      return available.slice(0, MAX_SUGGESTIONS).map((n) => ({
        node_id: n.id,
        title: n.title,
        summary: n.summary,
        reason: n.aliases.length ? `Aliases: ${n.aliases.join(', ')}` : 'Known node',
      }));
    }

    // 1. Exact whole-phrase matches anywhere in the main text
    for (const node of available) {
      const terms = [node.title, ...node.aliases].sort((a, b) => b.length - a.length);
      const matched = terms.find((t) => matchesWholePhrase(postText, t));
      if (matched) {
        const isAlias = matched.toLowerCase() !== node.title.toLowerCase();
        hits.push({
          node_id: node.id,
          title: node.title,
          summary: node.summary,
          reason: isAlias ? `Matched alias "${matched}"` : `Matched "${matched}"`,
        });
        if (hits.length >= MAX_SUGGESTIONS) return hits;
      }
    }

    // 2. Live prefix match on the word currently being typed in the main text
    const prefix = trailingWordPrefix(postText);
    if (prefix) {
      for (const node of available) {
        if (hits.some((h) => h.node_id === node.id)) continue;
        const terms = [node.title, ...node.aliases];
        const prefixHit = terms.find((t) =>
          t
            .toLowerCase()
            .split(/[^a-z0-9_]+/)
            .some((word) => word.startsWith(prefix))
        );
        if (prefixHit) {
          hits.push({
            node_id: node.id,
            title: node.title,
            summary: node.summary,
            reason: `Typing "${prefix}"…`,
          });
          if (hits.length >= MAX_SUGGESTIONS) return hits;
        }
      }
    }
    return hits;
  }

  for (const node of available) {
    const titleHit = fuzzyMatches(node.title, q);
    const aliasHit = node.aliases.some((a) => fuzzyMatches(a, q));
    const summaryHit = fuzzyMatches(node.summary || '', q);
    if (titleHit || aliasHit || summaryHit) {
      hits.push({
        node_id: node.id,
        title: node.title,
        summary: node.summary,
        reason: titleHit ? 'Title match' : aliasHit ? 'Alias match' : 'Summary match',
      });
      if (hits.length >= MAX_SUGGESTIONS) break;
    }
  }
  return hits;
}

function nodeById(id) {
  return nodesCache.find((n) => n.id === id);
}

function nodeHasTerm(node, term) {
  const lower = term.trim().toLowerCase();
  if (!lower) return true;
  return (
    node.title.toLowerCase() === lower ||
    node.aliases.some((a) => a.toLowerCase() === lower)
  );
}

function renderLearnPrompt() {
  learnPromptEl.innerHTML = '';
  if (!pendingLearn) {
    learnPromptEl.hidden = true;
    return;
  }
  const { nodeId, nodeTitle, alias } = pendingLearn;
  const text = document.createElement('span');
  text.textContent = `Remember "${alias}" as alias for ${nodeTitle}?`;

  const actions = document.createElement('div');
  actions.className = 'learn-prompt-actions';

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'primary-btn small-btn';
  saveBtn.textContent = 'Save alias';
  saveBtn.addEventListener('click', async () => {
    const ok = await apiAddAlias(nodeId, alias);
    pendingLearn = null;
    renderLearnPrompt();
    if (ok) {
      showToast(`Saved alias "${alias}" → ${nodeTitle}`);
    } else {
      showToast(`"${alias}" is already known for ${nodeTitle}`);
    }
  });

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'secondary-btn small-btn';
  dismissBtn.textContent = 'Dismiss';
  dismissBtn.addEventListener('click', () => {
    pendingLearn = null;
    renderLearnPrompt();
  });

  actions.append(saveBtn, dismissBtn);
  learnPromptEl.append(text, actions);
  learnPromptEl.hidden = false;
}

async function refreshSuggestions() {
  const postText = postTextEl.value;
  const query = linkSearchEl.value;
  const activeTag = !query.trim() ? trailingHashtag(postText) : '';
  const effectiveQuery = activeTag ? normalizeTagForMatch(activeTag) : query;
  const hits = invoke
    ? await invoke('suggest_links', { postText, query: effectiveQuery })
    : suggestLocally(postText, effectiveQuery);

  suggestionsEl.innerHTML = '';

  if (activeTag && !findNodeForHashtag(activeTag)) {
    const createBtn = document.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'suggestion-btn';

    const titleSpan = document.createElement('span');
    titleSpan.textContent = `+ Create #${activeTag}`;
    const reasonSpan = document.createElement('span');
    reasonSpan.className = 'suggestion-reason';
    reasonSpan.textContent = 'New node from hashtag';

    createBtn.append(titleSpan, reasonSpan);
    createBtn.addEventListener('click', async () => {
      const node = buildNodeFromHashtag(activeTag);
      const ok = await apiAddNode(node);
      if (ok) {
        if (!attachedNodes.includes(node.id)) {
          attachedNodes.push(node.id);
        }
        renderAttached();
        await refreshSuggestions();
        showToast(`Created node "${node.title}" from #${activeTag}`);
      }
    });
    suggestionsEl.appendChild(createBtn);
  }

  if (hits.length === 0 && query.trim()) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.textContent = 'No matching nodes yet — try See Glossary to teach this phrase.';
    suggestionsEl.appendChild(empty);
    return;
  }
  for (const hit of hits.slice(0, MAX_SUGGESTIONS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'suggestion-btn';

    const titleSpan = document.createElement('span');
    titleSpan.textContent = `+ ${hit.title}`;
    const reasonSpan = document.createElement('span');
    reasonSpan.className = 'suggestion-reason';
    reasonSpan.textContent = hit.reason;

    btn.append(titleSpan, reasonSpan);
    btn.addEventListener('click', () => {
      if (!attachedNodes.includes(hit.node_id)) {
        attachedNodes.push(hit.node_id);
        renderAttached();
        refreshSuggestions();
      }
      const typed = linkSearchEl.value.trim();
      const node = nodeById(hit.node_id);
      if (typed.length >= 2 && node && !nodeHasTerm(node, typed)) {
        pendingLearn = { nodeId: node.id, nodeTitle: node.title, alias: typed };
        renderLearnPrompt();
      }
    });
    suggestionsEl.appendChild(btn);
  }
}

function renderAttached() {
  attachedEl.innerHTML = '';
  for (const id of attachedNodes) {
    const node = nodeById(id);
    const pill = document.createElement('span');
    pill.className = 'pill';

    const label = document.createElement('span');
    label.textContent = node ? node.title : id;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'pill-remove';
    removeBtn.setAttribute('aria-label', `Remove link ${label.textContent}`);
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      attachedNodes = attachedNodes.filter((n) => n !== id);
      renderAttached();
      refreshSuggestions();
    });

    pill.append(label, removeBtn);
    attachedEl.appendChild(pill);
  }
  renderComposerMap();
}

function renderCompoundTagsInAttached() {
  if (!attachedEl) return;
  for (const old of attachedEl.querySelectorAll('.pill-compound')) {
    old.remove();
  }
  for (const [key, meta] of compoundNodesMeta.entries()) {
    if (!meta.isTopLevel) continue;
    const pill = document.createElement('span');
    pill.className = 'pill pill-compound';
    pill.style.borderColor = '#fabd2f';
    pill.style.color = '#fabd2f';
    pill.title = `Solidified ${meta.kind} compound tag (${meta.parts.length} parts)`;

    const label = document.createElement('span');
    label.textContent = `⛓ ${meta.label}`;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'pill-remove';
    removeBtn.setAttribute('aria-label', `Un-solidify ${meta.label}`);
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      if (typeof meta.lastEdgeIdx === 'number' && meta.lastEdgeIdx >= 0) {
        pendingEdges.splice(meta.lastEdgeIdx, 1);
      }
      renderComposerMap();
    });

    pill.append(label, removeBtn);
    attachedEl.appendChild(pill);
  }
}

function restoreComposerHome() {
  if (composerCardEl && composerHomeMarker.parentNode) {
    composerHomeMarker.parentNode.insertBefore(composerCardEl, composerHomeMarker.nextSibling);
  }
}

function exitEditMode() {
  editingPostId = null;
  restoreComposerHome();
  composerHeadingEl.textContent = 'New Post';
  postBtnEl.textContent = 'Save Memory';
  cancelEditBtnEl.hidden = true;
  postTextEl.value = '';
  linkSearchEl.value = '';
  memoryDateEl.value = todayIsoDate();
  memoryPlaceEl.value = '';
  selectedPlaces = [];
  renderPlaceChips();
  attachedNodes = [];
  selectedPostLinks = [];
  renderPostLinkChips();
  pendingEdges = [];
  dismissedProposedEdges = new Set();
  pendingAliasMerges = [];
  pinnedNodeDates = {};
  renderAttached();
  renderPostHighlights();
  renderComposerMap();
  refreshSuggestions();
  renderFeed(postsCache);
}

function getAllUnsavedUserEdges() {
  const all = [];
  for (const post of postsCache) {
    const edges = postEdgesById[post.id] || post.edges || [];
    for (const e of edges) {
      all.push(e);
    }
  }
  return all;
}

function updateSaveAllPermanentButton() {
  if (!saveAllPermanentBtnEl) return;
  const count = getAllUnsavedUserEdges().length;
  saveAllPermanentBtnEl.disabled = count === 0;
}

function renderFeed(posts) {
  postsCache = Array.isArray(posts) ? posts : [];
  updateSaveAllPermanentButton();
  // Keep composer safe before clearing feedEl
  restoreComposerHome();
  feedEl.innerHTML = '';
  for (const post of postsCache) {
    if (editingPostId === post.id && composerCardEl) {
      feedEl.appendChild(composerCardEl);
      continue;
    }
    const card = document.createElement('article');
    card.className = 'card';

    const header = document.createElement('div');
    header.className = 'post-header';

    const meta = document.createElement('div');
    meta.className = 'muted';
    const vis = post.visibility === 'public' ? 'Public' : 'Private';
    const mediaLabel =
      post.media && post.media.length > 0 ? `${post.media.length} photo(s)` : null;
    meta.textContent = [vis, post.date_label, post.place_label, mediaLabel]
      .filter(Boolean)
      .join(' · ');

    const actions = document.createElement('div');
    actions.className = 'post-actions';

    const userEdges = postEdgesById[post.id] || post.edges || [];
    if (userEdges.length > 0) {
      const permBtn = document.createElement('button');
      permBtn.type = 'button';
      permBtn.className = 'secondary-btn small-btn';
      permBtn.textContent = 'Save connections permanently';
      permBtn.addEventListener('click', async () => {
        if (invoke) {
          const count = await invoke('promote_edges_to_standard', { edges: userEdges });
          delete postEdgesById[post.id];
          await apiListStandardEdges();
  await apiListStandardNodeIds();
          renderStandardEdgesList();
          renderFeed(postsCache);
          showToast(
            count > 0
              ? `Saved ${count} connection${count === 1 ? '' : 's'} to standard.toml`
              : 'Connections already in standard.toml'
          );
        } else {
          delete postEdgesById[post.id];
          renderFeed(postsCache);
          showToast(`Promoted ${userEdges.length} connection(s) to standard pack (preview)`);
        }
      });
      actions.appendChild(permBtn);
    }

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'secondary-btn small-btn';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => {
      editingPostId = post.id;
      composerHeadingEl.textContent = 'Edit Post';
      postBtnEl.textContent = 'Update Post';
      cancelEditBtnEl.hidden = false;

      postTextEl.value = post.text || '';
      memoryDateEl.value = extractPrimaryEventDate(post.date_label);
      selectedPlaces = post.place_label
        ? post.place_label.split(/[,;]+/).map((s) => s.trim()).filter(Boolean)
        : [];
      memoryPlaceEl.value = '';
      renderPlaceChips();
      visibilityEl.checked = post.visibility === 'public';
      visibilityLabelEl.textContent = visibilityEl.checked
        ? 'Public (Wedding Site)'
        : 'Private (Encrypted)';
      attachedNodes = [...(post.linked_nodes || [])];
      selectedPostLinks = (post.links || []).map((l) => ({
        url: l.url,
        label: l.label || null,
      }));
      renderPostLinkChips();
      pendingEdges = (postEdgesById[post.id] || post.edges || []).map((e) => ({
        from: e.from,
        to: e.to,
        kind: e.kind,
        note: e.note || null,
      }));
      dismissedProposedEdges = new Set();
      pendingAliasMerges = (postLocalAliasesById[post.id] || []).map((m) => ({ ...m }));
      renderFeed(postsCache);
      renderAttached();
      renderPostHighlights();
      renderComposerMap();
      refreshSuggestions();
      postTextEl.focus();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'secondary-btn small-btn danger-btn';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      const edgesToRemove = postEdgesById[post.id] || post.edges || [];
      delete postEdgesById[post.id];
      savePostEdgesById();
      if (invoke) {
        await invoke('delete_post', { postId: post.id, edgesToRemove });
        const nextPosts = await invoke('list_posts');
        renderFeed(nextPosts);
      } else {
        localPosts = localPosts.filter((p) => p.id !== post.id);
        saveLocalPosts(localPosts);
        renderFeed(localPosts);
      }
      showToast(
        edgesToRemove.length > 0
          ? `Deleted post & removed ${edgesToRemove.length} user connection(s)`
          : 'Deleted post'
      );
    });

    actions.append(editBtn, delBtn);
    header.append(meta, actions);

    card.appendChild(header);

    const body = document.createElement('p');
    body.className = 'post-text';
    body.textContent = post.text;
    card.appendChild(body);

    const linksWrap = document.createElement('div');
    linksWrap.className = 'attached-links';
    for (const id of post.linked_nodes || []) {
      const span = document.createElement('span');
      span.className = 'pill';
      span.textContent = nodeById(id)?.title || id;
      linksWrap.appendChild(span);
    }
    for (const link of post.links || []) {
      if (!link || !link.url) continue;
      const a = document.createElement('a');
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'pill';
      a.style.color = '#83a598';
      a.style.textDecoration = 'none';
      a.textContent = `🔗 ${formatWebLinkLabel(link)} ↗`;
      linksWrap.appendChild(a);
    }

    card.appendChild(linksWrap);

    if (Array.isArray(post.links) && post.links.length > 0) {
      const previewsWrap = document.createElement('div');
      previewsWrap.className = 'post-link-previews';
      for (const link of post.links) {
        const previewCard = buildPostLinkPreviewCard(link);
        if (previewCard) previewsWrap.appendChild(previewCard);
      }
      if (previewsWrap.childElementCount > 0) {
        card.appendChild(previewsWrap);
      }
    }

    feedEl.appendChild(card);
  }
}

function totalAliasCount() {
  return nodesCache.reduce((sum, n) => sum + (n.aliases?.length || 0), 0);
}

function countAliasMatches(alias) {
  if (!postsCache.length || !alias.trim()) return 0;
  let count = 0;
  for (const post of postsCache) {
    if (post.text && matchesWholePhrase(post.text, alias)) {
      count += 1;
    }
  }
  return count;
}

function nodeHasUnusedAlias(node) {
  if (!node.aliases || node.aliases.length === 0) return false;
  return node.aliases.some((alias) => countAliasMatches(alias) === 0);
}

function findAliasOwner(term, excludeNodeId) {
  const lower = term.trim().toLowerCase();
  if (!lower) return null;
  for (const other of nodesCache) {
    if (other.id === excludeNodeId) continue;
    if (other.title.toLowerCase() === lower) {
      return { node: other, matchedOn: 'title', exactTerm: other.title };
    }
    const existing = (other.aliases || []).find((a) => a.toLowerCase() === lower);
    if (existing) {
      return { node: other, matchedOn: 'alias', exactTerm: existing };
    }
  }
  return null;
}

function setNodeFeedback(feedbackEl, message, isHint = false) {
  feedbackEl.classList.toggle('is-hint', isHint);
  feedbackEl.textContent = message;
}

async function mergeNodeIntoProfile(sourceNode, profileNodeId) {
  if (!sourceNode || sourceNode.id === profileNodeId) return false;
  const phrases = [sourceNode.title, ...(sourceNode.aliases || [])];
  for (const p of phrases) {
    await apiAddAlias(profileNodeId, p);
  }
  await apiRemoveNode(sourceNode.id);
  return true;
}

async function mergeNodeAsAlias(nodeA, nodeBId) {
  if (!nodeA || nodeA.id === nodeBId) return false;
  const nodeB = nodeById(nodeBId);
  if (!nodeB) return false;

  // Older node (earlier in nodesCache) takes precedence
  const idxA = nodesCache.findIndex((n) => n.id === nodeA.id);
  const idxB = nodesCache.findIndex((n) => n.id === nodeB.id);
  const [winner, loser] = idxA !== -1 && idxA < idxB ? [nodeA, nodeB] : [nodeB, nodeA];

  const phrases = [loser.title, ...(loser.aliases || [])];
  for (const p of phrases) {
    await apiAddAlias(winner.id, p);
  }
  await apiRemoveNode(loser.id);
  return winner;
}

function showCollisionHint(feedbackEl, owner, targetNode, term, onMove) {
  feedbackEl.innerHTML = '';
  feedbackEl.classList.add('is-hint');

  const msg = document.createElement('span');
  if (owner.matchedOn === 'title') {
    msg.textContent = `Already the title of "${owner.node.title}".`;
    feedbackEl.appendChild(msg);
    return;
  }

  msg.textContent = `Already on "${owner.node.title}" —`;
  const moveBtn = document.createElement('button');
  moveBtn.type = 'button';
  moveBtn.className = 'link-btn';
  moveBtn.textContent = 'Move here';
  moveBtn.addEventListener('click', () => onMove(owner, targetNode, term));

  feedbackEl.append(msg, moveBtn);
}

function getConnectorWordSet() {
  const set = new Set();
  for (const c of customConnectorsCache) {
    const phrase = String(c.phrase || '').trim().toLowerCase();
    if (!phrase) continue;
    set.add(phrase);
    for (const word of phrase.split(/[^a-z0-9']+/).filter(Boolean)) {
      set.add(word);
    }
  }
  return set;
}

function renderRefineList() {
  const filter = refineFilterEl.value.trim();
  const commonSet = new Set(commonWordsCache.map((w) => w.toLowerCase()));
  const connectorSet = getConnectorWordSet();
  const modalitySet = getModalityWordSet();
  const placeSet = new Set(placesCache.map((p) => p.name.toLowerCase()));
  const profileIds = new Set(LOVER_PROFILES.map((p) => p.id.toLowerCase()));
  const visibleNodesPool = nodesCache.filter((node) => {
    if (profileIds.has(node.id.toLowerCase())) return false;
    if (node.category && node.category !== 'unsorted') return false;
    const t = node.title.trim().toLowerCase();
    return (
      !commonSet.has(t) &&
      !connectorSet.has(t) &&
      !modalitySet.has(t) &&
      !placeSet.has(t)
    );
  });

  const aliasCount = visibleNodesPool.reduce((sum, n) => sum + (n.aliases?.length || 0), 0);
  if (glossaryAliasSuggestionsEl) {
    const seenTerms = new Set();
    glossaryAliasSuggestionsEl.innerHTML = '';
    for (const n of nodesCache) {
      for (const term of [n.title, ...(n.aliases || [])]) {
        const trimmed = String(term || '').trim();
        if (!trimmed || seenTerms.has(trimmed.toLowerCase())) continue;
        seenTerms.add(trimmed.toLowerCase());
        const opt = document.createElement('option');
        opt.value = trimmed;
        glossaryAliasSuggestionsEl.appendChild(opt);
      }
    }
  }
  aliasCountBadge.textContent = String(aliasCount);
  if (glossaryCountNodesEl) {
    glossaryCountNodesEl.textContent = String(visibleNodesPool.length);
  }
  refineStatsEl.textContent = `${visibleNodesPool.length} node${visibleNodesPool.length === 1 ? '' : 's'} · ${aliasCount} alias${aliasCount === 1 ? '' : 'es'}`;

  const noAliasesCount = visibleNodesPool.filter((n) => !n.aliases || n.aliases.length === 0).length;
  const unusedCount = visibleNodesPool.filter((n) => nodeHasUnusedAlias(n)).length;
  filterCountAllEl.textContent = String(visibleNodesPool.length);
  filterCountNoneEl.textContent = String(noAliasesCount);
  filterCountUnusedEl.textContent = String(unusedCount);

  const filtered = visibleNodesPool.filter((node) => {
    if (refineFilterMode === 'no-aliases' && node.aliases && node.aliases.length > 0) {
      return false;
    }
    if (refineFilterMode === 'unused' && !nodeHasUnusedAlias(node)) {
      return false;
    }
    if (!filter) return true;
    return (
      fuzzyMatches(node.title, filter) ||
      fuzzyMatches(node.id, filter) ||
      fuzzyMatches(node.summary || '', filter) ||
      (node.aliases || []).some((a) => fuzzyMatches(a, filter))
    );
  });

  refineNodeListEl.innerHTML = '';
  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'card empty-state';
    if (nodesCache.length === 0) {
      empty.textContent = 'No nodes loaded yet. Import a personal.toml pack above to refine aliases.';
    } else if (refineFilterMode === 'no-aliases' && !filter) {
      empty.textContent = 'Every node already has at least one alias.';
    } else if (refineFilterMode === 'unused' && !filter) {
      empty.textContent = 'No unused aliases found.';
    } else {
      empty.textContent = 'No nodes or aliases match your filter.';
    }
    refineNodeListEl.appendChild(empty);
    return;
  }

  for (const node of filtered) {
    const card = document.createElement('article');
    card.className = 'card';

    const header = document.createElement('div');
    header.className = 'node-card-header';
    const title = document.createElement('h3');
    title.className = 'node-title';
    title.title = 'Click to rename node title';
    title.style.cursor = 'text';
    title.textContent = node.title;
    title.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'alias-edit-input';
      input.value = node.title;
      const commit = async () => {
        const next = input.value.trim();
        if (next && next !== node.title) {
          await apiUpdateNode(node.id, next, node.summary || '');
          showToast(`Renamed "${node.title}" → "${next}"`);
        } else {
          renderRefineList();
        }
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        else if (e.key === 'Escape') renderRefineList();
      });
      input.addEventListener('blur', commit);
      title.replaceWith(input);
      input.focus();
      input.select();
    });
    const idBadge = document.createElement('span');
    idBadge.className = 'node-id';
    idBadge.textContent = node.id;

    const nodeActions = document.createElement('div');
    nodeActions.className = 'post-actions';
    nodeActions.style.marginLeft = 'auto';

    const { privBtn, stdBtn } = createPrivateAndStdButtons({
      category: node.category || 'unsorted',
      title: node.title,
      summary: node.summary || '',
      compact: true,
      onChange: () => renderRefineList(),
    });
    nodeActions.append(privBtn, stdBtn);

    const editNodeBtn = document.createElement('button');
    editNodeBtn.type = 'button';
    editNodeBtn.className = 'secondary-btn small-btn';
    editNodeBtn.textContent = 'Edit';
    editNodeBtn.addEventListener('click', () => {
      editingNodeId = editingNodeId === node.id ? null : node.id;
      renderRefineList();
    });

    const delNodeBtn = document.createElement('button');
    delNodeBtn.type = 'button';
    delNodeBtn.className = 'secondary-btn small-btn danger-btn';
    delNodeBtn.textContent = 'Delete';
    delNodeBtn.addEventListener('click', async () => {
      const ok = await apiRemoveNode(node.id);
      if (ok) showToast(`Deleted node "${node.title}"`);
    });

    nodeActions.append(editNodeBtn, delNodeBtn);
    header.append(title, idBadge, nodeActions);

    let summaryEl;
    if (editingNodeId === node.id) {
      const editForm = document.createElement('form');
      editForm.className = 'post-edit-box';
      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.value = node.title;
      titleInput.placeholder = 'Node title';
      const sumInput = document.createElement('input');
      sumInput.type = 'text';
      sumInput.value = node.summary || '';
      sumInput.placeholder = 'Node summary';
      const row = document.createElement('div');
      row.className = 'post-actions';
      const saveBtn = document.createElement('button');
      saveBtn.type = 'submit';
      saveBtn.className = 'primary-btn small-btn';
      saveBtn.textContent = 'Save';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'secondary-btn small-btn';
      cancelBtn.textContent = 'Cancel';
      cancelBtn.addEventListener('click', () => {
        editingNodeId = null;
        renderRefineList();
      });
      editForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const ok = await apiUpdateNode(node.id, titleInput.value, sumInput.value);
        if (ok) {
          editingNodeId = null;
          showToast(`Updated node "${titleInput.value.trim()}"`);
        }
      });
      row.append(saveBtn, cancelBtn);
      editForm.append(titleInput, sumInput, row);
      summaryEl = editForm;
    } else {
      const summary = document.createElement('p');
      summary.className = 'node-summary';
      summary.textContent = node.summary || 'No summary yet.';
      summaryEl = summary;
    }

    const chips = document.createElement('div');
    chips.className = 'alias-chips';
    const feedback = document.createElement('div');
    feedback.className = 'node-feedback';

    if (!node.aliases || node.aliases.length === 0) {
      const none = document.createElement('span');
      none.className = 'muted';
      none.textContent = 'This is the same as…';
      chips.appendChild(none);
    } else {
      for (const alias of node.aliases) {
        const isEditing =
          editingAlias && editingAlias.nodeId === node.id && editingAlias.alias === alias;

        if (isEditing) {
          const form = document.createElement('form');
          form.className = 'alias-edit-form';

          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'alias-edit-input';
          input.value = alias;
          input.setAttribute('aria-label', `Edit alias ${alias}`);

          const saveBtn = document.createElement('button');
          saveBtn.type = 'submit';
          saveBtn.className = 'primary-btn small-btn';
          saveBtn.textContent = 'Save';

          const cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'secondary-btn small-btn';
          cancelBtn.textContent = 'Cancel';
          cancelBtn.addEventListener('click', () => {
            editingAlias = null;
            renderRefineList();
          });

          input.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
              editingAlias = null;
              renderRefineList();
            }
          });

          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const next = input.value.trim();
            if (!next) {
              setNodeFeedback(feedback, 'Alias cannot be empty.');
              return;
            }
            if (next === alias) {
              editingAlias = null;
              renderRefineList();
              return;
            }
            const owner = findAliasOwner(next, node.id);
            if (owner) {
              showCollisionHint(feedback, owner, node, next, async (own, target, term) => {
                await apiRemoveAlias(own.node.id, own.exactTerm);
                const moved = await apiRenameAlias(target.id, alias, term);
                if (moved) {
                  editingAlias = null;
                  showToast(
                    `Moved "${term}" from ${own.node.title} → ${target.title}`,
                    'Undo',
                    async () => {
                      await apiRenameAlias(target.id, term, alias);
                      await apiAddAlias(own.node.id, own.exactTerm);
                    }
                  );
                }
              });
              return;
            }
            const ok = await apiRenameAlias(node.id, alias, next);
            if (!ok) {
              setNodeFeedback(feedback, `"${next}" duplicates the title or another alias.`);
              return;
            }
            editingAlias = null;
            showToast(`Refined "${alias}" → "${next}"`, 'Undo', async () => {
              await apiRenameAlias(node.id, next, alias);
            });
          });

          form.append(input, saveBtn, cancelBtn);
          chips.appendChild(form);
          requestAnimationFrame(() => {
            input.focus();
            input.select();
          });
          continue;
        }

        const matchCount = countAliasMatches(alias);
        const chip = document.createElement('span');
        chip.className =
          postsCache.length > 0 && matchCount === 0
            ? 'alias-chip alias-chip-unused'
            : 'alias-chip';

        const labelBtn = document.createElement('button');
        labelBtn.type = 'button';
        labelBtn.className = 'alias-label-btn';
        labelBtn.title = 'Click to edit alias';
        labelBtn.textContent = alias;
        labelBtn.addEventListener('click', () => {
          editingAlias = { nodeId: node.id, alias };
          renderRefineList();
        });

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'alias-remove-btn';
        removeBtn.title = `Remove alias "${alias}"`;
        removeBtn.setAttribute('aria-label', `Remove alias ${alias}`);
        removeBtn.textContent = '×';
        removeBtn.addEventListener('click', async () => {
          const ok = await apiRemoveAlias(node.id, alias);
          if (ok) {
            showToast(`Removed alias "${alias}" from ${node.title}`, 'Undo', async () => {
              await apiAddAlias(node.id, alias);
            });
          }
        });

        chip.append(labelBtn);
        if (matchCount > 0) {
          const countBadge = document.createElement('span');
          countBadge.className = 'alias-count';
          countBadge.title = `Matched in ${matchCount} memor${matchCount === 1 ? 'y' : 'ies'}`;
          countBadge.textContent = `${matchCount}×`;
          chip.append(countBadge);
        }
        chip.append(removeBtn);
        chips.appendChild(chip);
      }
    }

    const addForm = document.createElement('form');
    addForm.className = 'add-alias-form';
    const addInput = document.createElement('input');
    addInput.type = 'text';
    addInput.className = 'add-alias-input';
    addInput.placeholder = `This is the same as… (for ${node.title})`;
    addInput.setAttribute('list', 'glossary-alias-suggestions');
    addInput.setAttribute('aria-label', `Add alias for ${node.title}`);
    const addBtn = document.createElement('button');
    addBtn.type = 'submit';
    addBtn.className = 'secondary-btn';
    addBtn.textContent = 'Add';

    addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = addInput.value.trim();
      if (!val) {
        setNodeFeedback(feedback, 'Enter an alias phrase first.');
        return;
      }
      const owner = findAliasOwner(val, node.id);
      if (owner) {
        if (owner.matchedOn === 'title') {
          const winner = await mergeNodeAsAlias(owner.node, node.id);
          setNodeFeedback(feedback, '');
          showToast(`Merged into "${winner ? winner.title : node.title}"`);
          return;
        }
        showCollisionHint(feedback, owner, node, val, async (own, target, term) => {
          await apiRemoveAlias(own.node.id, own.exactTerm);
          const added = await apiAddAlias(target.id, term);
          if (added) {
            showToast(
              `Moved "${term}" from ${own.node.title} → ${target.title}`,
              'Undo',
              async () => {
                await apiRemoveAlias(target.id, term);
                await apiAddAlias(own.node.id, own.exactTerm);
              }
            );
          }
        });
        return;
      }
      const ok = await apiAddAlias(node.id, val);
      if (!ok) {
        setNodeFeedback(feedback, `"${val}" already matches this node's title or aliases.`);
        return;
      }
      setNodeFeedback(feedback, '');
      showToast(`Added alias "${val}" → ${node.title}`, 'Undo', async () => {
        await apiRemoveAlias(node.id, val);
      });
    });

    addForm.append(addInput, addBtn);
    card.append(header, summaryEl, chips, addForm, feedback);
    refineNodeListEl.appendChild(card);
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderPostHighlights() {
  const text = postTextEl.value;
  if (!text) {
    postHighlightsEl.innerHTML = '';
    return;
  }

  const spans = [];

  // 1. Hashtags (and collect newly defined hashtag terms so subsequent mentions highlight too)
  const draftHashtagTerms = [];
  const hashRe = /(^|[^\w])(#[a-zA-Z0-9][a-zA-Z0-9_-]*)/g;
  let m;
  while ((m = hashRe.exec(text)) !== null) {
    const start = m.index + m[1].length;
    const end = start + m[2].length;
    const tag = m[2].slice(1);
    const isKnown = Boolean(findNodeForHashtag(tag));
    spans.push({ start, end, cls: isKnown ? 'hl-known' : 'hl-hashtag' });
    if (!isKnown) {
      draftHashtagTerms.push(tag);
      const normTitle = buildNodeFromHashtag(tag).title;
      if (normTitle.toLowerCase() !== tag.toLowerCase()) {
        draftHashtagTerms.push(normTitle);
      }
    }
  }

  // 2. Known node titles & aliases (longest first)
  const terms = [];
  for (const node of nodesCache) {
    if (node.title) terms.push(node.title);
    for (const a of node.aliases || []) {
      if (a) terms.push(a);
    }
  }
  terms.sort((a, b) => b.length - a.length);

  for (const term of terms) {
    const re = new RegExp(`(^|[^a-zA-Z0-9_#])(${escapeRegExp(term)})(?=$|[^a-zA-Z0-9_])`, 'gi');
    while ((m = re.exec(text)) !== null) {
      const start = m.index + m[1].length;
      const end = start + m[2].length;
      const overlaps = spans.some((s) => start < s.end && end > s.start);
      if (!overlaps) {
        spans.push({ start, end, cls: 'hl-known' });
      }
    }
  }

  // 2b. Subsequent exact matches of newly hashtagged words in the same draft
  draftHashtagTerms.sort((a, b) => b.length - a.length);
  for (const term of draftHashtagTerms) {
    const re = new RegExp(`(^|[^a-zA-Z0-9_#])(${escapeRegExp(term)})(?=$|[^a-zA-Z0-9_])`, 'gi');
    while ((m = re.exec(text)) !== null) {
      const start = m.index + m[1].length;
      const end = start + m[2].length;
      const overlaps = spans.some((s) => start < s.end && end > s.start);
      if (!overlaps) {
        spans.push({ start, end, cls: 'hl-hashtag' });
      }
    }
  }

  // 3. Built-in & custom connectors (longest first)
  const connectorTerms = [
    ...customConnectorsCache.map((c) => c.phrase),
    ...BUILTIN_CONNECTOR_CUES,
  ]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  for (const phrase of connectorTerms) {
    const re = new RegExp(`(^|[^a-zA-Z0-9_#])(${escapeRegExp(phrase)})(?=$|[^a-zA-Z0-9_])`, 'gi');
    while ((m = re.exec(text)) !== null) {
      const start = m.index + m[1].length;
      const end = start + m[2].length;
      const overlaps = spans.some((s) => start < s.end && end > s.start);
      if (!overlaps) {
        spans.push({ start, end, cls: 'hl-connector' });
      }
    }
  }

  spans.sort((a, b) => a.start - b.start);

  let html = '';
  let cursor = 0;
  for (const s of spans) {
    if (s.start < cursor) continue;
    html += escapeHtml(text.slice(cursor, s.start));
    html += `<mark class="${s.cls}">${escapeHtml(text.slice(s.start, s.end))}</mark>`;
    cursor = s.end;
  }
  html += escapeHtml(text.slice(cursor));
  if (text.endsWith('\n')) html += ' ';

  postHighlightsEl.innerHTML = html;
  postHighlightsEl.scrollTop = postTextEl.scrollTop;
}

function getDraftMapItems() {
  const text = postTextEl.value;
  const items = [];
  const seenKeys = new Set();
  const connectorSet = getConnectorWordSet();
  const modalitySet = getModalityWordSet();

  const addExisting = (node, source) => {
    if (!node || seenKeys.has(node.id)) return;
    const lowerTitle = node.title.trim().toLowerCase();
    if (connectorSet.has(lowerTitle) || modalitySet.has(lowerTitle)) return;
    seenKeys.add(node.id);
    items.push({
      key: node.id,
      id: node.id,
      label: node.title,
      isHashtag: false,
      source,
    });
  };

  // 1. Manually attached nodes
  for (const id of attachedNodes) {
    addExisting(nodeById(id), 'tagged');
  }

  // 2. Nodes matched in prose
  if (text.trim()) {
    for (const node of nodesCache) {
      const terms = [node.title, ...(node.aliases || [])];
      if (terms.some((t) => matchesWholePhrase(text, t))) {
        addExisting(node, 'detected');
      }
    }
  }

  // 3. Hashtags in prose
  for (const tag of extractHashtags(text)) {
    const existing = findNodeForHashtag(tag);
    if (existing) {
      addExisting(existing, 'hashtag');
      continue;
    }
    const merged = pendingAliasMerges.find(
      (m) => m.tag.toLowerCase() === tag.toLowerCase()
    );
    if (merged) {
      addExisting(nodeById(merged.targetNodeId), 'merged');
      continue;
    }
    const candidate = buildNodeFromHashtag(tag);
    if (!seenKeys.has(candidate.id)) {
      seenKeys.add(candidate.id);
      items.push({
        key: candidate.id,
        id: candidate.id,
        label: `#${tag}`,
        rawTag: tag,
        isHashtag: true,
        source: 'new-hashtag',
      });
    }
  }

  return items;
}

function formatEdgeKindLabel(kind) {
  if (kind === 'alias_of') return 'also known as';
  return String(kind || '').replace(/_/g, ' ');
}

let activeContextMenuEl = null;
function closeNodeContextMenu() {
  if (activeContextMenuEl) {
    activeContextMenuEl.remove();
    activeContextMenuEl = null;
  }
}

function openAliasContextMenu(x, y, sourceItem) {
  closeNodeContextMenu();
  const targets = nodesCache.filter((n) => n.id !== sourceItem.key);
  const menu = document.createElement('div');
  menu.className = 'node-context-menu';
  menu.style.left = `${Math.min(x, window.innerWidth - 240)}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - 260)}px`;

  const title = document.createElement('div');
  title.className = 'node-context-title';
  title.textContent = `${sourceItem.label} is also known as…`;
  menu.appendChild(title);

  if (targets.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.style.padding = '0.35rem 0.5rem';
    empty.style.fontSize = '0.78rem';
    empty.textContent = 'No existing glossary nodes yet.';
    menu.appendChild(empty);
  } else {
    for (const target of targets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'node-context-item';
      btn.textContent = target.title;
      btn.addEventListener('click', () => {
        if (!attachedNodes.includes(target.id)) {
          attachedNodes.push(target.id);
        }
        const pairKey = edgePairKey(sourceItem.key, target.id);
        dismissedProposedEdges.delete(pairKey);
        pendingEdges = pendingEdges.filter((e) => edgePairKey(e.from, e.to) !== pairKey);
        pendingEdges.push({
          from: sourceItem.key,
          to: target.id,
          kind: 'alias_of',
          note: null,
        });
        closeNodeContextMenu();
        renderAttached();
        renderComposerMap();
        showToast(`Linked "${sourceItem.label}" also known as "${target.title}" (saves alias on Save)`);
      });
      menu.appendChild(btn);
    }
  }

  // Optional: Pin to specific Day / Week / Month / Year (great for relative time words)
  const timeTitle = document.createElement('div');
  timeTitle.className = 'node-context-title';
  timeTitle.style.marginTop = '0.35rem';
  timeTitle.textContent = 'Pin to date / period (optional)';
  menu.appendChild(timeTitle);

  const timeControls = document.createElement('div');
  timeControls.style.display = 'flex';
  timeControls.style.flexDirection = 'column';
  timeControls.style.gap = '0.3rem';
  timeControls.style.padding = '0.25rem 0.35rem';

  const granSelect = document.createElement('select');
  granSelect.className = 'connector-select';
  for (const [val, label] of [
    ['day', 'Day (YYYY-MM-DD)'],
    ['week', 'Week (YYYY-Www)'],
    ['month', 'Month (YYYY-MM)'],
    ['year', 'Year (YYYY)'],
  ]) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    granSelect.appendChild(opt);
  }

  const pickerWrap = document.createElement('div');
  const buildPicker = (gran) => {
    pickerWrap.innerHTML = '';
    const inp = document.createElement('input');
    inp.className = 'add-alias-input';
    inp.style.width = '100%';
    if (gran === 'day') {
      inp.type = 'date';
      inp.value = memoryDateEl.value || todayIsoDate();
    } else if (gran === 'week') {
      inp.type = 'week';
    } else if (gran === 'month') {
      inp.type = 'month';
      inp.value = (memoryDateEl.value || todayIsoDate()).slice(0, 7);
    } else {
      inp.type = 'number';
      inp.min = '1900';
      inp.max = '2100';
      inp.value = (memoryDateEl.value || todayIsoDate()).slice(0, 4);
      inp.placeholder = 'YYYY';
    }
    pickerWrap.appendChild(inp);
    return inp;
  };

  let activePicker = buildPicker('day');
  granSelect.addEventListener('change', () => {
    activePicker = buildPicker(granSelect.value);
  });

  const pinRow = document.createElement('div');
  pinRow.style.display = 'flex';
  pinRow.style.gap = '0.3rem';

  const pinBtn = document.createElement('button');
  pinBtn.type = 'button';
  pinBtn.className = 'primary-btn small-btn';
  pinBtn.textContent = 'Pin';
  pinBtn.addEventListener('click', () => {
    const val = String(activePicker.value || '').trim();
    if (!val) return;
    pinnedNodeDates[sourceItem.key] = val;
    closeNodeContextMenu();
    renderComposerMap();
    showToast(`Pinned "${sourceItem.label}" → ${val}`);
  });

  const clearPinBtn = document.createElement('button');
  clearPinBtn.type = 'button';
  clearPinBtn.className = 'secondary-btn small-btn';
  clearPinBtn.textContent = 'Clear';
  clearPinBtn.addEventListener('click', () => {
    delete pinnedNodeDates[sourceItem.key];
    closeNodeContextMenu();
    renderComposerMap();
  });

  pinRow.append(pinBtn, clearPinBtn);
  timeControls.append(granSelect, pickerWrap, pinRow);

  // Only show date/period pin controls for Time-category or relative time nodes
  const existingNode = nodeById(sourceItem.key);
  const isTimeNode =
    existingNode?.category === 'time' ||
    Boolean(resolveRelativeTimeHint(sourceItem.label, memoryDateEl.value || todayIsoDate())) ||
    Boolean(pinnedNodeDates[sourceItem.key]);
  if (isTimeNode) {
    menu.prepend(timeControls);
    menu.prepend(timeTitle);
  }

  document.body.appendChild(menu);
  activeContextMenuEl = menu;
}

document.addEventListener('click', (e) => {
  if (activeContextMenuEl && !activeContextMenuEl.contains(e.target)) {
    closeNodeContextMenu();
  }
});
document.addEventListener('click', (e) => {
  if (!invoke) return;
  const link = e.target?.closest?.('a[href]');
  if (!link) return;
  const href = link.getAttribute('href') || '';
  if (/^https?:\/\//i.test(href)) {
    e.preventDefault();
    invoke('open_external_url', { url: href }).catch((err) => {
      showToast(`Could not open link: ${err}`);
    });
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeNodeContextMenu();
});

function resolveRelativeTimeHint(label, baseIso) {
  const lower = String(label || '').replace(/^#/, '').trim().toLowerCase();
  const base = new Date(`${baseIso || todayIsoDate()}T00:00:00`);
  if (Number.isNaN(base.getTime())) return null;
  const fmt = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (n) => {
    const d = new Date(base);
    d.setDate(d.getDate() + n);
    return fmt(d);
  };
  if (lower === 'today' || lower === 'tonight') return `📅 ${fmt(base)}`;
  if (lower === 'yesterday') return `📅 ${addDays(-1)}`;
  if (lower === 'tomorrow') return `📅 ${addDays(1)}`;
  if (lower === 'last week') return `📅 week of ${addDays(-7)}`;
  if (lower === 'next week') return `📅 week of ${addDays(7)}`;
  if (lower === 'this week') return `📅 week of ${fmt(base)}`;
  if (lower === 'last month') {
    const d = new Date(base.getFullYear(), base.getMonth() - 1, 1);
    return `📅 ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  if (lower === 'next month') {
    const d = new Date(base.getFullYear(), base.getMonth() + 1, 1);
    return `📅 ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  if (lower === 'last year') return `📅 ${base.getFullYear() - 1}`;
  if (lower === 'next year') return `📅 ${base.getFullYear() + 1}`;
  return null;
}

function edgePairKey(a, b) {
  return [a, b].sort().join('::');
}

function inferModalityFromBridge(bridgeText) {
  const lower = String(bridgeText || '').toLowerCase();
  // 1. Check user's custom modality phrases / aliases first (longest phrase first)
  const sortedMods = [...customModalitiesCache].sort(
    (a, b) => (b.phrase?.length || 0) - (a.phrase?.length || 0)
  );
  for (const m of sortedMods) {
    if (m.phrase && matchesWholePhrase(lower, m.phrase)) {
      return m.modality || 'fact';
    }
  }
  // 2. Built-in fallbacks
  if (/\b(going to|would like to|want to|wants to|wish to|hope to|plan to|planning to|love to)\b/.test(lower)) {
    return 'want';
  }
  if (/\b(don't|doesn't|didn't|never|not|hate to|dislike)\b/.test(lower)) {
    return 'negated';
  }
  if (/\b(used to|formerly|previously)\b/.test(lower)) {
    return 'past';
  }
  if (/\b(might|maybe|probably|possibly)\b/.test(lower)) {
    return 'maybe';
  }
  return 'fact';
}

function modalityLabel(m) {
  if (m === 'negated') return 'not';
  return m || 'fact';
}

function inferEdgeFromBridge(bridgeText) {
  const lower = bridgeText.toLowerCase();
  const modality = inferModalityFromBridge(lower);
  // 1. Check user's custom connectors first (longest phrase first)
  const sortedCustom = [...customConnectorsCache].sort(
    (a, b) => b.phrase.length - a.phrase.length
  );
  for (const c of sortedCustom) {
    if (c.phrase && matchesWholePhrase(lower, c.phrase)) {
      return { kind: c.kind || 'relates_to', modality, note: c.phrase };
    }
  }
  // 2. Built-in directional/semantic cues
  if (/(?:'s|’s)\b|\b(belongs?\s+to|belonging\s+to|owned\s+by|part\s+of|owns?|possess(?:es)?)\b/.test(lower)) {
    return { kind: 'belongs_to', modality, note: null };
  }
  if (/\b(because|due to|caused|from)\b/.test(lower)) {
    return { kind: 'caused_by', modality, note: null };
  }
  if (/\b(helped|supported|encouraged|blessed)\b/.test(lower)) {
    return { kind: 'supported_by', modality, note: null };
  }
  if (/\b(solved|fixed|resolved|healed)\b/.test(lower)) {
    return { kind: 'solved_by', modality, note: null };
  }
  return { kind: 'relates_to', modality, note: null };
}

function splitSentences(text) {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function findItemMentionsInSentence(sentence, items) {
  const hits = [];
  for (const item of items) {
    let pos = -1;
    if (item.isHashtag && item.rawTag) {
      const hashIdx = sentence.toLowerCase().indexOf(`#${item.rawTag.toLowerCase()}`);
      if (hashIdx !== -1) pos = hashIdx;
      const tagTerms = [item.rawTag, buildNodeFromHashtag(item.rawTag).title];
      for (const t of tagTerms) {
        const re = new RegExp(`(^|[^a-zA-Z0-9_])(${escapeRegExp(t)})(?=$|[^a-zA-Z0-9_])`, 'i');
        const m = re.exec(sentence);
        if (m) {
          const start = m.index + m[1].length;
          if (pos === -1 || start < pos) pos = start;
        }
      }
    } else {
      const node = nodeById(item.id);
      const terms = node ? [node.title, ...(node.aliases || [])] : [item.label];
      for (const t of terms) {
        const re = new RegExp(`(^|[^a-zA-Z0-9_])(${escapeRegExp(t)})(?=$|[^a-zA-Z0-9_])`, 'i');
        const m = re.exec(sentence);
        if (m) {
          const start = m.index + m[1].length;
          if (pos === -1 || start < pos) pos = start;
        }
      }
      // Also check #hashtag form of existing node
      for (const tag of extractHashtags(sentence)) {
        const matched = findNodeForHashtag(tag);
        if (matched && matched.id === item.id) {
          const idx = sentence.toLowerCase().indexOf(`#${tag.toLowerCase()}`);
          if (idx !== -1 && (pos === -1 || idx < pos)) pos = idx;
        }
      }
    }
    if (pos !== -1) {
      hits.push({ key: item.key, pos });
    }
  }
  hits.sort((a, b) => a.pos - b.pos);
  return hits;
}

function computeProgressiveDraftMap(items) {
  const sentences = splitSentences(postTextEl.value);
  const itemSentenceIdx = new Map();
  const proposedEdges = [];
  const seenProposed = new Set();

  sentences.forEach((sentence, sIdx) => {
    const mentions = findItemMentionsInSentence(sentence, items);
    for (const m of mentions) {
      if (!itemSentenceIdx.has(m.key)) {
        itemSentenceIdx.set(m.key, sIdx);
      }
    }
    for (let i = 0; i + 1 < mentions.length; i += 1) {
      const from = mentions[i].key;
      const to = mentions[i + 1].key;
      if (from === to) continue;
      const pairKey = edgePairKey(from, to);
      if (seenProposed.has(pairKey) || dismissedProposedEdges.has(pairKey)) continue;
      seenProposed.add(pairKey);
      const bridge = sentence.slice(mentions[i].pos, mentions[i + 1].pos);
      const inferred = inferEdgeFromBridge(bridge);
      proposedEdges.push({
        from,
        to,
        kind: inferred.kind,
        modality: inferred.modality,
        note: inferred.note,
        bridge,
        sentenceIdx: sIdx,
        pairKey,
      });
    }
  });

  // Determine the furthest active sentence: starts at 0 and advances as
  // connections in earlier sentences are confirmed/drawn.
  const confirmedPairs = new Set(pendingEdges.map((e) => edgePairKey(e.from, e.to)));
  let activeSentenceIdx = 0;
  for (let sIdx = 0; sIdx < sentences.length; sIdx += 1) {
    const edgesInSentence = proposedEdges.filter((e) => e.sentenceIdx === sIdx);
    const hasUnconfirmed = edgesInSentence.some((e) => !confirmedPairs.has(e.pairKey));
    if (hasUnconfirmed) {
      activeSentenceIdx = sIdx;
      break;
    }
    activeSentenceIdx = sIdx + 1;
  }

  return { sentences, itemSentenceIdx, proposedEdges, confirmedPairs, activeSentenceIdx };
}

function drawComposerMapEdges(allEdges) {
  composerMapSvgEl.innerHTML = '';
  const canvasRect = composerMapCanvasEl.getBoundingClientRect();
  if (canvasRect.width === 0 || canvasRect.height === 0) return;

  const nodeEls = new Map();
  for (const el of composerMapNodesEl.querySelectorAll('.map-node')) {
    nodeEls.set(el.dataset.mapKey, el);
  }

  for (const edge of allEdges) {
    const fromEl = nodeEls.get(edge.from);
    const toEl = nodeEls.get(edge.to);
    if (!fromEl || !toEl) continue;

    const r1 = fromEl.getBoundingClientRect();
    const r2 = toEl.getBoundingClientRect();
    const x1 = r1.left - canvasRect.left + r1.width / 2;
    const y1 = r1.top - canvasRect.top + r1.height / 2;
    const x2 = r2.left - canvasRect.left + r2.width / 2;
    const y2 = r2.top - canvasRect.top + r2.height / 2;

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', String(x1));
    line.setAttribute('y1', String(y1));
    line.setAttribute('x2', String(x2));
    line.setAttribute('y2', String(y2));
    if (edge.confirmed) {
      line.setAttribute('stroke', '#1f6f3d');
      line.setAttribute('stroke-width', '2.2');
    } else if (edge.dimmed) {
      line.setAttribute('stroke', '#b8b0a4');
      line.setAttribute('stroke-width', '1.5');
      line.setAttribute('stroke-dasharray', '3 4');
      line.setAttribute('opacity', '0.45');
    } else {
      line.setAttribute('stroke', '#b35900');
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-dasharray', '4 3');
    }
    composerMapSvgEl.appendChild(line);
  }
}

function nowTimestampLabel() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function formatPostDateLabel(eventDate, pinnedDatesMap, isEdit) {
  const eventParts = [];
  if (eventDate) eventParts.push(eventDate);
  for (const val of Object.values(pinnedDatesMap || {})) {
    if (val && !eventParts.includes(val)) eventParts.push(val);
  }
  const eventStr = eventParts.length > 0 ? `Event: ${eventParts.join(', ')}` : null;
  const stampStr = `${isEdit ? 'Edited' : 'Posted'}: ${nowTimestampLabel()}`;
  return [eventStr, stampStr].filter(Boolean).join(' · ');
}

function extractPrimaryEventDate(dateLabel) {
  const m = String(dateLabel || '').match(/\b(\d{4}-\d{2}-\d{2})\b/);
  return m ? m[1] : todayIsoDate();
}

function todayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function renderPlaceChips() {
  if (!placeChipsEl) return;
  placeChipsEl.innerHTML = '';
  for (const place of selectedPlaces) {
    const chip = document.createElement('span');
    chip.className = 'place-chip';
    const text = document.createElement('span');
    text.textContent = place;
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'pill-remove';
    removeBtn.textContent = '×';
    removeBtn.setAttribute('aria-label', `Remove place ${place}`);
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      selectedPlaces = selectedPlaces.filter((p) => p !== place);
      renderPlaceChips();
    });
    chip.append(text, removeBtn);
    placeChipsEl.appendChild(chip);
  }
}

function addPlaceChip(raw) {
  const parts = String(raw || '')
    .split(/[,;]+/)
    .map((s) => s.trim().replace(/^#/, ''))
    .filter(Boolean);
  let added = false;
  for (const p of parts) {
    if (!selectedPlaces.some((x) => x.toLowerCase() === p.toLowerCase())) {
      selectedPlaces.push(p);
      added = true;
    }
  }
  if (added) renderPlaceChips();
  return added;
}

function updatePlaceSuggestions() {
  if (!placeSuggestionsEl) return;
  const seen = new Set();
  const options = [];
  const addOpt = (val) => {
    const trimmed = String(val || '').trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    options.push(trimmed);
  };

  // 1. Prioritize #hashtags from the current draft
  for (const tag of extractHashtags(postTextEl.value)) {
    const existing = findNodeForHashtag(tag);
    if (existing) {
      addOpt(existing.title);
    } else {
      addOpt(buildNodeFromHashtag(tag).title);
    }
    addOpt(`#${tag}`);
  }

  // 2. Include saved places & known node titles/aliases
  for (const place of placesCache) addOpt(place.name);
  for (const node of nodesCache) {
    addOpt(node.title);
    for (const alias of node.aliases || []) {
      addOpt(alias);
    }
  }

  placeSuggestionsEl.innerHTML = '';
  for (const label of options) {
    const opt = document.createElement('option');
    opt.value = label;
    placeSuggestionsEl.appendChild(opt);
  }
}

function renderComposerMap() {
  updatePlaceSuggestions();
  const baseItems = getDraftMapItems();
  if (baseItems.length === 0) {
    composerMapNodesEl.innerHTML =
      '<span class="muted">Type or add #hashtags to see your live map here...</span>';
    composerMapEdgesEl.innerHTML = '';
    composerMapSvgEl.innerHTML = '';
    return;
  }

  const baseKeys = new Set(baseItems.map((i) => i.key));
  const {
    itemSentenceIdx,
    proposedEdges: rawProposedEdges,
    confirmedPairs,
    activeSentenceIdx,
  } = computeProgressiveDraftMap(baseItems);

  // Compositional recursive subnodes on the Live Map:
  // Confirming a connection combines its two endpoints into a clickable compound node
  // (e.g. "home belongs to Alice" -> "Alice's home"). Clicking it recursively expands
  // the underlying subnodes & connection without losing them.
  const workingItems = new Map(baseItems.map((i) => [i.key, i]));
  const redirectMap = new Map();
  const resolveKey = (k) => {
    let cur = k;
    const seen = new Set();
    while (redirectMap.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = redirectMap.get(cur);
    }
    return cur;
  };
  compoundNodesMeta.clear();
  const solidifiedEdgeIndices = new Set();

  for (let idx = 0; idx < pendingEdges.length; idx += 1) {
    const e = pendingEdges[idx];
    if (e.kind === 'alias_of') continue;
    const fromKey = resolveKey(e.from);
    const toKey = resolveKey(e.to);
    if (fromKey === toKey || !workingItems.has(fromKey) || !workingItems.has(toKey)) continue;

    const fromItem = workingItems.get(fromKey);
    const toItem = workingItems.get(toKey);
    let compoundLabel;
    let compoundKind = 'event';
    let connectorLabel = e.note ? e.note.trim() : formatEdgeKindLabel(e.kind);
    if (e.modality && e.modality !== 'fact') {
      connectorLabel = `${e.modality} ${connectorLabel}`;
    }
    if (e.kind === 'belongs_to') {
      const isOwnerFirst = /^(owns?|possess(?:es)?|has|'s|’s)$/i.test(
        String(e.note || '').trim()
      );
      const ownerItem = isOwnerFirst ? fromItem : toItem;
      const thingItem = isOwnerFirst ? toItem : fromItem;
      compoundLabel = `${ownerItem.label}'s ${thingItem.label}`;
      compoundKind = 'possessive';
    } else if (e.note && /^(with|and|&)$/i.test(e.note.trim())) {
      compoundLabel = `${fromItem.label} ${e.note.trim()} ${toItem.label}`;
      compoundKind = 'group';
    } else {
      const connText = e.note ? e.note.trim() : e.kind.replace(/_/g, ' ');
      const modPrefix = e.modality && e.modality !== 'fact' ? `${e.modality} ` : '';
      compoundLabel = `${fromItem.label} ${modPrefix}${connText} ${toItem.label}`;
      compoundKind = 'event';
    }

    const compoundKey = `compound:${idx}:${fromKey}::${toKey}`;
    const parts = [
      ...(fromItem.parts || [fromItem.key]),
      ...(toItem.parts || [toItem.key]),
    ];
    const compoundEdges = [
      ...(fromItem.compoundEdges || []),
      ...(toItem.compoundEdges || []),
      {
        from: fromItem.key,
        to: toItem.key,
        kind: e.kind,
        modality: e.modality || 'fact',
        note: e.note || null,
        citation: null,
      },
    ];

    if (compoundNodesMeta.has(fromKey)) compoundNodesMeta.get(fromKey).isTopLevel = false;
    if (compoundNodesMeta.has(toKey)) compoundNodesMeta.get(toKey).isTopLevel = false;

    compoundNodeLabels.set(compoundKey, compoundLabel);
    compoundNodesMeta.set(compoundKey, {
      label: compoundLabel,
      parts,
      edges: compoundEdges,
      kind: compoundKind,
      lastEdgeIdx: idx,
      isTopLevel: true,
    });
    redirectMap.set(fromKey, compoundKey);
    redirectMap.set(toKey, compoundKey);
    solidifiedEdgeIndices.add(idx);

    const sIdxA = itemSentenceIdx.has(fromKey) ? itemSentenceIdx.get(fromKey) : 0;
    const sIdxB = itemSentenceIdx.has(toKey) ? itemSentenceIdx.get(toKey) : 0;
    itemSentenceIdx.set(compoundKey, Math.min(sIdxA, sIdxB));

    workingItems.delete(fromKey);
    workingItems.delete(toKey);
    workingItems.set(compoundKey, {
      key: compoundKey,
      id: compoundKey,
      label: compoundLabel,
      source: compoundKind,
      isHashtag: false,
      isCompound: true,
      parts,
      compoundEdges,
      lastEdgeIdx: idx,
      leftChild: fromItem,
      rightChild: toItem,
      connectorLabel,
    });
  }

  renderCompoundTagsInAttached();

  const items = [...workingItems.values()];
  const activeKeys = new Set(items.map((i) => i.key));

  // Rewrite proposed edges to point to combined compound nodes and drop internal self-loops
  const proposedEdges = [];
  const seenRewritten = new Set();
  for (const raw of rawProposedEdges) {
    const pkRaw = raw.pairKey || edgePairKey(raw.from, raw.to);
    const edit = proposedEdgeEdits.get(pkRaw);
    const e = edit
      ? {
          ...raw,
          from: edit.flipped ? raw.to : raw.from,
          to: edit.flipped ? raw.from : raw.to,
          kind: edit.kind ?? raw.kind,
          modality: edit.modality ?? raw.modality,
          note: edit.note !== undefined ? edit.note : raw.note,
        }
      : raw;
    const nextFrom = resolveKey(e.from);
    const nextTo = resolveKey(e.to);
    if (nextFrom === nextTo) continue;
    if (!activeKeys.has(nextFrom) || !activeKeys.has(nextTo)) continue;
    const pk = edgePairKey(nextFrom, nextTo);
    if (seenRewritten.has(pk) || dismissedProposedEdges.has(pk)) continue;
    seenRewritten.add(pk);
    proposedEdges.push({ ...e, from: nextFrom, to: nextTo, pairKey: pk });
  }

  const labelByKey = new Map(items.map((i) => [i.key, i.label]));
  const connectedConfirmedNodes = new Set();
  for (const item of items) {
    if (item.isCompound) connectedConfirmedNodes.add(item.key);
  }
  for (let idx = 0; idx < pendingEdges.length; idx += 1) {
    if (solidifiedEdgeIndices.has(idx)) continue;
    const e = pendingEdges[idx];
    connectedConfirmedNodes.add(resolveKey(e.from));
    connectedConfirmedNodes.add(resolveKey(e.to));
  }

  let hiddenNodeCount = 0;
  composerMapNodesEl.innerHTML = '';
  for (const item of items) {
    const sIdx = itemSentenceIdx.has(item.key) ? itemSentenceIdx.get(item.key) : 0;
    const isDimmed =
      item.source !== 'tagged' &&
      !connectedConfirmedNodes.has(item.key) &&
      sIdx > activeSentenceIdx;

    if (isDimmed) {
      hiddenNodeCount += 1;
      continue;
    }

    const el = document.createElement('div');
    const classes = ['map-node'];
    if (item.isHashtag) classes.push('is-hashtag');
    el.className = classes.join(' ');
    el.draggable = true;
    el.dataset.mapKey = item.key;

    const title = document.createElement('span');
    title.textContent = item.label;
    el.appendChild(title);

    const sub = document.createElement('span');
    sub.className = 'map-node-sub';
    const pinned = pinnedNodeDates[item.key];
    const relHint = resolveRelativeTimeHint(item.label, memoryDateEl.value || todayIsoDate());
    const isCustomTimeNode = nodeById(item.key)?.category === 'time';
    if (pinned) {
      sub.textContent = `📅 ${pinned}`;
      el.title = `Pinned to ${pinned} · Right-click to change Day/Week/Month/Year`;
    } else if (relHint) {
      sub.textContent = relHint;
      el.title = `${relHint} · Right-click to pin Day/Week/Month/Year`;
    } else if (isCustomTimeNode) {
      sub.textContent = '📅 time';
      el.title = 'Right-click to pin Day/Week/Month/Year';
    } else if (item.isCompound) {
      sub.textContent = 'compound';
      el.title = `Joined via belongs_to · Drag to connect "${item.label}" to other nodes`;
    } else {
      sub.textContent = item.isHashtag ? 'new node' : item.source;
    }
    el.appendChild(sub);

    if (item.isCompound) {
      const isExpanded = expandedCompoundKeys.has(item.key);
      el.style.borderColor = '#fabd2f';
      el.style.cursor = 'pointer';
      title.textContent = `${isExpanded ? '▾' : '▸'} ${item.label}`;
      el.title = `Click to ${isExpanded ? 'collapse' : 'expand'} subnodes & connection`;

      el.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        if (expandedCompoundKeys.has(item.key)) {
          expandedCompoundKeys.delete(item.key);
        } else {
          expandedCompoundKeys.add(item.key);
        }
        renderComposerMap();
      });

      const splitBtn = document.createElement('button');
      splitBtn.type = 'button';
      splitBtn.className = 'pill-remove';
      splitBtn.textContent = '×';
      splitBtn.title = `Un-solidify "${item.label}" back into separate nodes`;
      splitBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        expandedCompoundKeys.delete(item.key);
        if (typeof item.lastEdgeIdx === 'number' && item.lastEdgeIdx >= 0) {
          pendingEdges.splice(item.lastEdgeIdx, 1);
        }
        renderComposerMap();
      });
      el.appendChild(splitBtn);

      if (isExpanded && item.leftChild && item.rightChild) {
        const buildSubnodeView = (nodeItem) => {
          const box = document.createElement('div');
          box.style.display = 'inline-flex';
          box.style.flexDirection = 'column';
          box.style.alignItems = 'center';
          box.style.gap = '0.2rem';
          box.style.padding = '0.2rem 0.45rem';
          box.style.border = '1px solid rgba(250, 189, 47, 0.45)';
          box.style.borderRadius = '6px';
          box.style.background = 'rgba(40, 40, 40, 0.75)';
          box.style.fontSize = '0.78rem';

          const lbl = document.createElement('span');
          if (nodeItem.isCompound) {
            const subOpen = expandedCompoundKeys.has(nodeItem.key);
            lbl.textContent = `${subOpen ? '▾' : '▸'} ${nodeItem.label}`;
            lbl.style.color = '#fabd2f';
            lbl.style.cursor = 'pointer';
            lbl.addEventListener('click', (ev) => {
              ev.stopPropagation();
              if (expandedCompoundKeys.has(nodeItem.key)) {
                expandedCompoundKeys.delete(nodeItem.key);
              } else {
                expandedCompoundKeys.add(nodeItem.key);
              }
              renderComposerMap();
            });
            box.appendChild(lbl);
            if (subOpen && nodeItem.leftChild && nodeItem.rightChild) {
              const innerRow = document.createElement('div');
              innerRow.style.display = 'flex';
              innerRow.style.alignItems = 'center';
              innerRow.style.gap = '0.3rem';
              innerRow.style.marginTop = '0.2rem';
              const innerConn = document.createElement('span');
              innerConn.className = 'muted';
              innerConn.textContent = `— ${nodeItem.connectorLabel} →`;
              innerRow.append(
                buildSubnodeView(nodeItem.leftChild),
                innerConn,
                buildSubnodeView(nodeItem.rightChild)
              );
              box.appendChild(innerRow);
            }
          } else {
            lbl.textContent = nodeItem.label;
            box.appendChild(lbl);
          }
          return box;
        };

        const detailRow = document.createElement('div');
        detailRow.style.display = 'flex';
        detailRow.style.alignItems = 'center';
        detailRow.style.gap = '0.35rem';
        detailRow.style.marginTop = '0.35rem';
        detailRow.style.paddingTop = '0.3rem';
        detailRow.style.borderTop = '1px dashed rgba(250, 189, 47, 0.35)';
        detailRow.style.width = '100%';
        detailRow.style.justifyContent = 'center';

        const connSpan = document.createElement('span');
        connSpan.className = 'muted';
        connSpan.style.fontSize = '0.75rem';
        connSpan.textContent = `— ${item.connectorLabel} →`;

        detailRow.append(
          buildSubnodeView(item.leftChild),
          connSpan,
          buildSubnodeView(item.rightChild)
        );
        el.appendChild(detailRow);
      }
    }

    // Show any #hashtags merged into this node as pending aliases (local vs global)
    const merges = pendingAliasMerges.filter((m) => m.targetNodeId === item.key);
    for (const merge of merges) {
      const badge = document.createElement('span');
      badge.className = 'map-node-merged';

      const scopeBtn = document.createElement('button');
      scopeBtn.type = 'button';
      scopeBtn.className = 'map-edge-custom-btn';
      scopeBtn.title = 'Click to toggle: local (this post only) vs global (Glossary)';
      scopeBtn.textContent = merge.local ? 'local' : 'global';
      scopeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        merge.local = !merge.local;
        renderComposerMap();
      });

      const txt = document.createElement('span');
      txt.textContent = `"${merge.tag}"`;

      const unmergeBtn = document.createElement('button');
      unmergeBtn.type = 'button';
      unmergeBtn.className = 'pill-remove';
      unmergeBtn.textContent = '×';
      unmergeBtn.title = `Unmerge #${merge.tag}`;
      unmergeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        pendingAliasMerges = pendingAliasMerges.filter(
          (m) => !(m.tag === merge.tag && m.targetNodeId === merge.targetNodeId)
        );
        renderComposerMap();
      });
      badge.append(scopeBtn, txt, unmergeBtn);
      el.appendChild(badge);
    }

    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openAliasContextMenu(e.clientX, e.clientY, item);
    });

    el.addEventListener('dragstart', (e) => {
      draggedMapKey = item.key;
      e.dataTransfer?.setData('text/plain', item.key);
    });

    el.addEventListener('dragover', (e) => {
      if (draggedMapKey && draggedMapKey !== item.key) {
        e.preventDefault();
        el.classList.add('is-drop-target');
      }
    });

    el.addEventListener('dragleave', () => {
      el.classList.remove('is-drop-target');
    });

    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('is-drop-target');
      const sourceKey = draggedMapKey || e.dataTransfer?.getData('text/plain');
      draggedMapKey = null;
      if (!sourceKey || sourceKey === item.key) return;

      const sourceItem = items.find((i) => i.key === sourceKey);
      if (!sourceItem) return;

      // Dragging a new #hashtag onto an existing node merges it as an alias!
      // Default to local (this post only) if it's a common word, otherwise global.
      if (sourceItem.isHashtag && !item.isHashtag && sourceItem.rawTag) {
        const isCommon = commonWordsCache.some(
          (w) => w.toLowerCase() === sourceItem.rawTag.toLowerCase()
        );
        pendingAliasMerges.push({
          tag: sourceItem.rawTag,
          targetNodeId: item.key,
          local: isCommon,
        });
        renderComposerMap();
        showToast(
          isCommon
            ? `Added local alias "${sourceItem.rawTag}" → ${item.label} (this post only)`
            : `Will add "${sourceItem.rawTag}" as alias for ${item.label} on Save`
        );
        return;
      }

      // Otherwise, create/confirm a pending edge between the two nodes
      const pairKey = edgePairKey(sourceKey, item.key);
      dismissedProposedEdges.delete(pairKey);
      const exists = pendingEdges.some((edge) => edgePairKey(edge.from, edge.to) === pairKey);
      if (!exists) {
        pendingEdges.push({ from: sourceKey, to: item.key, kind: EDGE_KINDS[0] });
        renderComposerMap();
      }
    });

    composerMapNodesEl.appendChild(el);
  }

  // Combine confirmed edges + active (non-dimmed) auto-proposed edges for rendering
  const allEdges = [];
  for (let idx = 0; idx < pendingEdges.length; idx += 1) {
    if (solidifiedEdgeIndices.has(idx)) continue;
    allEdges.push({ ...pendingEdges[idx], confirmed: true, dimmed: false, confirmedIdx: idx });
  }
  // Show at most 3 unconfirmed suggested connections at a time;
  // as you confirm (✓) or dismiss (×) one, the next suggestion appears instantly.
  let proposedShown = 0;
  for (const prop of proposedEdges) {
    if (confirmedPairs.has(prop.pairKey)) continue;
    if (proposedShown >= 3) break;
    allEdges.push({
      ...prop,
      confirmed: false,
      dimmed: false,
    });
    proposedShown += 1;
  }

  if (hiddenNodeCount > 0) {
    const moreHint = document.createElement('span');
    moreHint.className = 'muted';
    moreHint.style.fontSize = '0.76rem';
    moreHint.textContent = `+${hiddenNodeCount} more queued — confirm above to reveal`;
    composerMapNodesEl.appendChild(moreHint);
  }

  composerMapEdgesEl.innerHTML = '';
  for (const edge of allEdges) {
    const pill = document.createElement('span');
    const pillClasses = ['map-edge-pill'];
    if (edge.confirmed) pillClasses.push('is-confirmed');
    if (edge.dimmed) pillClasses.push('is-dimmed');
    pill.className = pillClasses.join(' ');

    const fromSpan = document.createElement('span');
    fromSpan.textContent = labelByKey.get(edge.from) || edge.from;

    const select = document.createElement('select');
    select.className = 'map-edge-select';
    select.title = 'Choose relation or custom connector';
    select.setAttribute('aria-label', 'Relation connector');

    for (const kind of EDGE_KINDS) {
      const opt = document.createElement('option');
      opt.value = `kind:${kind}`;
      opt.textContent = formatEdgeKindLabel(kind);
      select.appendChild(opt);
    }

    if (customConnectorsCache.length > 0) {
      const sep = document.createElement('option');
      sep.disabled = true;
      sep.textContent = '──────────';
      select.appendChild(sep);

      for (const c of customConnectorsCache) {
        const opt = document.createElement('option');
        opt.value = `custom:${c.kind}:${c.phrase}`;
        opt.textContent = c.phrase;
        select.appendChild(opt);
      }
    }

    // If this edge already has a custom note not yet in cache, include it
    if (
      edge.note &&
      !customConnectorsCache.some((c) => c.phrase.toLowerCase() === edge.note.toLowerCase())
    ) {
      const opt = document.createElement('option');
      opt.value = `custom:${edge.kind}:${edge.note}`;
      opt.textContent = edge.note;
      select.appendChild(opt);
    }

    const addOpt = document.createElement('option');
    addOpt.value = '__new_custom__';
    addOpt.textContent = '+ Custom connector...';
    select.appendChild(addOpt);

    if (edge.note) {
      const matchVal = Array.from(select.options).find(
        (o) => o.value.startsWith('custom:') && o.textContent.toLowerCase() === edge.note.toLowerCase()
      )?.value;
      select.value = matchVal || `kind:${edge.kind}`;
    } else {
      select.value = `kind:${edge.kind}`;
    }

    select.addEventListener('change', () => {
      const val = select.value;
      if (val === '__new_custom__') {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'map-edge-custom-input';
        input.placeholder = 'e.g. met at';
        input.value = edge.note || '';
        const commit = async () => {
          const phrase = input.value.trim();
          if (phrase) {
            if (edge.confirmed) {
              pendingEdges[edge.confirmedIdx].note = phrase;
            } else {
              pendingEdges.push({
                from: edge.from,
                to: edge.to,
                kind: edge.kind,
                note: phrase,
              });
            }
            await apiAddCustomConnector(phrase, edge.kind);
            showToast(`Saved connector "${phrase}" to predicates_en.toml`);
          }
          renderComposerMap();
        };
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            renderComposerMap();
          }
        });
        input.addEventListener('blur', commit);
        select.replaceWith(input);
        input.focus();
        input.select();
        return;
      }

      if (val.startsWith('kind:')) {
        const nextKind = val.slice(5);
        if (edge.confirmed) {
          pendingEdges[edge.confirmedIdx].kind = nextKind;
          pendingEdges[edge.confirmedIdx].note = null;
        } else {
          pendingEdges.push({ from: edge.from, to: edge.to, kind: nextKind, note: null });
        }
      } else if (val.startsWith('custom:')) {
        const rest = val.slice(7);
        const colon = rest.indexOf(':');
        const nextKind = rest.slice(0, colon);
        const phrase = rest.slice(colon + 1);
        if (edge.confirmed) {
          pendingEdges[edge.confirmedIdx].kind = nextKind;
          pendingEdges[edge.confirmedIdx].note = phrase;
        } else {
          pendingEdges.push({ from: edge.from, to: edge.to, kind: nextKind, note: phrase });
        }
      }
      renderComposerMap();
    });

    const currentModality = edge.modality || 'fact';
    const modSelect = document.createElement('select');
    modSelect.className = `map-edge-modality is-${currentModality}`;
    modSelect.title = 'Choose modality (fact / want / not / past / maybe)';
    modSelect.setAttribute('aria-label', 'Relation modality');
    for (const m of MODALITIES) {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = modalityLabel(m);
      modSelect.appendChild(opt);
    }
    modSelect.value = currentModality;
    modSelect.addEventListener('change', () => {
      const nextMod = modSelect.value || 'fact';
      if (edge.confirmed) {
        pendingEdges[edge.confirmedIdx].modality = nextMod;
      } else {
        pendingEdges.push({
          from: edge.from,
          to: edge.to,
          kind: edge.kind,
          modality: nextMod,
          note: edge.note || null,
        });
      }
      renderComposerMap();
    });

    const flipBtn = document.createElement('button');
    flipBtn.type = 'button';
    flipBtn.className = 'map-edge-custom-btn';
    flipBtn.textContent = '⇄';
    flipBtn.title = 'Flip direction (forward ↔ backward)';
    flipBtn.addEventListener('click', () => {
      if (edge.confirmed) {
        const target = pendingEdges[edge.confirmedIdx];
        const tmp = target.from;
        target.from = target.to;
        target.to = tmp;
      } else {
        const pk = edge.pairKey || edgePairKey(edge.from, edge.to);
        const cur = proposedEdgeEdits.get(pk) || {};
        proposedEdgeEdits.set(pk, { ...cur, flipped: !cur.flipped });
      }
      renderComposerMap();
    });

    const toSpan = document.createElement('span');
    toSpan.textContent = labelByKey.get(edge.to) || edge.to;

    pill.append(fromSpan, modSelect, select, toSpan, flipBtn);

    if (!edge.confirmed) {
      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'map-edge-confirm';
      confirmBtn.title = 'Confirm this connection';
      confirmBtn.textContent = '✓';
      confirmBtn.addEventListener('click', () => {
        const pk = edge.pairKey || edgePairKey(edge.from, edge.to);
        proposedEdgeEdits.delete(pk);
        pendingEdges.push({
          from: edge.from,
          to: edge.to,
          kind: edge.kind,
          modality: edge.modality || 'fact',
          note: edge.note || null,
          bridge: edge.bridge || '',
        });
        renderComposerMap();
      });
      pill.appendChild(confirmBtn);
    }

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'pill-remove';
    removeBtn.textContent = '×';
    removeBtn.title = 'Remove connection';
    removeBtn.addEventListener('click', () => {
      if (edge.confirmed) {
        pendingEdges.splice(edge.confirmedIdx, 1);
      }
      dismissedProposedEdges.add(edgePairKey(edge.from, edge.to));
      renderComposerMap();
    });

    pill.appendChild(removeBtn);
    composerMapEdgesEl.appendChild(pill);
  }

  requestAnimationFrame(() => drawComposerMapEdges(allEdges));
}

async function refreshTomlPreviewIfOpen() {
  if (tomlPreviewEl.hidden) return;
  try {
    tomlPreviewEl.textContent = await apiExportToml();
  } catch (err) {
    tomlPreviewEl.textContent = `Export failed: ${err}`;
  }
}

const STORAGE_PROFILE_PHOTOS_KEY = 'lovemap_profile_photos_v1';

function loadProfilePhotos() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_PROFILE_PHOTOS_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveProfilePhoto(profileId, dataUrl) {
  const photos = loadProfilePhotos();
  if (dataUrl) {
    photos[profileId] = dataUrl;
  } else {
    delete photos[profileId];
  }
  try {
    localStorage.setItem(STORAGE_PROFILE_PHOTOS_KEY, JSON.stringify(photos));
  } catch {}
  if (invoke) {
    invoke('save_personal_photo', { key: `profile:${profileId}`, dataUrl: dataUrl || null }).catch(() => {});
  }
}

function readImageFileAsDataUrl(file, onDone) {
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = () => onDone(String(reader.result || ''));
  reader.readAsDataURL(file);
}

const LOVER_PROFILES = [
  { id: 'love:us', role: 'Us', defaultTitle: 'Us', placeholder: 'Our couple name (e.g. Us)...', fullWidth: true },
  { id: 'love:guy', role: 'The Guy', defaultTitle: 'The Guy', placeholder: 'His name...' },
  { id: 'love:girl', role: 'The Girl', defaultTitle: 'The Girl', placeholder: 'Her name...' },
];

async function ensureLoverNode(spec) {
  let node = nodeById(spec.id);
  if (!node) {
    const created = {
      id: spec.id,
      title: spec.defaultTitle,
      aliases: [],
      summary: '',
    };
    await apiAddNode(created);
    node = nodeById(spec.id) || created;
  }
  return node;
}

function renderProfileView() {
  if (!profileGridEl) return;
  profileGridEl.innerHTML = '';

  for (const spec of LOVER_PROFILES) {
    const existing = nodeById(spec.id);
    const node = existing || {
      id: spec.id,
      title: spec.defaultTitle,
      aliases: [],
      summary: '',
    };

    const card = document.createElement('article');
    card.className = spec.fullWidth ? 'card profile-card profile-card-us' : 'card profile-card';

    const badge = document.createElement('span');
    badge.className = 'profile-role-badge';
    badge.textContent = spec.role;

    const photoZone = document.createElement('div');
    photoZone.className = 'profile-photo-zone';
    photoZone.title = 'Drag & drop a photo here, or click to pick one';

    const savedPhoto = loadProfilePhotos()[spec.id];
    if (savedPhoto) {
      const img = document.createElement('img');
      img.className = 'profile-photo-img';
      img.src = savedPhoto;
      img.alt = `${node.title} photo`;
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'profile-photo-clear';
      clearBtn.textContent = '×';
      clearBtn.title = 'Remove photo';
      clearBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        saveProfilePhoto(spec.id, null);
        renderProfileView();
      });
      photoZone.append(img, clearBtn);
    } else {
      photoZone.textContent = 'Drop photo here or click to upload';
    }

    const photoInput = document.createElement('input');
    photoInput.type = 'file';
    photoInput.accept = 'image/*';
    photoInput.hidden = true;
    photoInput.addEventListener('change', () => {
      const file = photoInput.files?.[0];
      photoInput.value = '';
      readImageFileAsDataUrl(file, (dataUrl) => {
        saveProfilePhoto(spec.id, dataUrl);
        renderProfileView();
        showToast(`Updated ${spec.role} photo`);
      });
    });

    photoZone.addEventListener('click', () => photoInput.click());
    photoZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      photoZone.classList.add('is-drop-target');
    });
    photoZone.addEventListener('dragleave', () => {
      photoZone.classList.remove('is-drop-target');
    });
    photoZone.addEventListener('drop', (e) => {
      e.preventDefault();
      photoZone.classList.remove('is-drop-target');
      const file = e.dataTransfer?.files?.[0];
      readImageFileAsDataUrl(file, (dataUrl) => {
        saveProfilePhoto(spec.id, dataUrl);
        renderProfileView();
        showToast(`Updated ${spec.role} photo`);
      });
    });

    const nameLabel = document.createElement('label');
    nameLabel.className = 'profile-field-label';
    nameLabel.textContent = 'Name';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = node.title;
    nameInput.placeholder = spec.placeholder;
    nameLabel.appendChild(nameInput);

    const aboutLabel = document.createElement('label');
    aboutLabel.className = 'profile-field-label';
    aboutLabel.textContent = 'About / Love Map Notes';
    const aboutInput = document.createElement('textarea');
    aboutInput.rows = 3;
    aboutInput.value = node.summary || '';
    aboutInput.placeholder = 'Favorites, love languages, quirks, important notes...';
    aboutLabel.appendChild(aboutInput);

    const saveProfileBtn = document.createElement('button');
    saveProfileBtn.type = 'button';
    saveProfileBtn.className = 'primary-btn small-btn';
    saveProfileBtn.style.alignSelf = 'flex-start';
    saveProfileBtn.textContent = 'Save';
    saveProfileBtn.addEventListener('click', async () => {
      await ensureLoverNode(spec);
      const nextTitle = nameInput.value.trim() || spec.defaultTitle;
      const ok = await apiUpdateNode(spec.id, nextTitle, aboutInput.value);
      if (ok) {
        showToast(`Saved ${spec.role} profile (${nextTitle})`);
      }
    });

    const aliasHeading = document.createElement('div');
    aliasHeading.className = 'profile-field-label';
    aliasHeading.textContent = 'Nicknames / Also known as';

    const chips = document.createElement('div');
    chips.className = 'alias-chips';
    if (!node.aliases || node.aliases.length === 0) {
      const none = document.createElement('span');
      none.className = 'muted';
      none.textContent = 'This is the same as…';
      chips.appendChild(none);
    } else {
      for (const alias of node.aliases) {
        const chip = document.createElement('span');
        chip.className = 'alias-chip';
        const txt = document.createElement('span');
        txt.textContent = alias;
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'alias-remove-btn';
        rm.textContent = '×';
        rm.title = `Remove nickname "${alias}" and return to Glossary`;
        rm.addEventListener('click', async () => {
          await apiRemoveAlias(spec.id, alias);
          const restored = buildNodeFromHashtag(alias);
          restored.title = alias;
          restored.aliases = [];
          await apiAddNode(restored);
          showToast(`Removed "${alias}" from ${node.title} and returned it to Glossary`);
        });
        chip.append(txt, rm);
        chips.appendChild(chip);
      }
    }

    const addAliasForm = document.createElement('form');
    addAliasForm.className = 'add-alias-form';
    const aliasInput = document.createElement('input');
    aliasInput.type = 'text';
    aliasInput.className = 'add-alias-input';
    aliasInput.setAttribute('list', 'glossary-alias-suggestions');
    aliasInput.placeholder = `Fuzzy find or add nickname for ${node.title}...`;
    const addAliasBtn = document.createElement('button');
    addAliasBtn.type = 'submit';
    addAliasBtn.className = 'secondary-btn';
    addAliasBtn.textContent = 'Add';
    addAliasForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = aliasInput.value.trim();
      if (!val) return;
      await ensureLoverNode(spec);

      const owner = findAliasOwner(val, spec.id);
      if (owner && !LOVER_PROFILES.some((p) => p.id === owner.node.id)) {
        const extra =
          owner.node.aliases && owner.node.aliases.length > 0
            ? ` (and its ${owner.node.aliases.length} alias${owner.node.aliases.length === 1 ? '' : 'es'})`
            : '';
        const proceed = window.confirm(
          `Merge "${owner.node.title}"${extra} from Glossary into ${node.title}?\n\nWarning: Bringing nicknames in from the Glossary deletes the glossary node and can't be undone easily.`
        );
        if (!proceed) return;
        await mergeNodeIntoProfile(owner.node, spec.id);
        aliasInput.value = '';
        showToast(`Merged "${owner.node.title}" into ${node.title} (removed from Glossary)`);
        return;
      }

      const ok = await apiAddAlias(spec.id, val);
      aliasInput.value = '';
      if (ok) showToast(`Added nickname "${val}" → ${node.title}`);
    });
    addAliasForm.append(aliasInput, addAliasBtn);

    card.append(badge, photoZone, photoInput, nameLabel, aboutLabel, saveProfileBtn, aliasHeading, chips, addAliasForm);
    profileGridEl.appendChild(card);
  }
}

async function syncAllViews() {
  renderRefineList();
  renderFoodList();
  renderProfileView();
  renderAttached();
  renderPostHighlights();
  renderComposerMap();
  await refreshSuggestions();
  await refreshTomlPreviewIfOpen();
  if (!invoke) {
    renderFeed(localPosts);
  }
}

function renderLovemapOverview() {
  if (!lovemapOverviewStatsEl) return;
  lovemapOverviewStatsEl.textContent = `${nodesCache.length} node${nodesCache.length === 1 ? '' : 's'} · ${standardEdgesCache.length} permanent connection${standardEdgesCache.length === 1 ? '' : 's'}`;
}

function setActiveTab(name) {
  viewCapture.hidden = name !== 'capture';
  if (viewLovemap) viewLovemap.hidden = name !== 'lovemap';
  if (viewProfile) viewProfile.hidden = name !== 'profile';
  if (viewPlaces) viewPlaces.hidden = name !== 'places';
  if (viewActivities) viewActivities.hidden = name !== 'activities';
  viewRefine.hidden = name !== 'refine';
  for (const btn of tabButtons) {
    const active = btn.dataset.tab === name;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  if (name === 'refine') {
    renderRefineList();
    refreshTomlPreviewIfOpen();
  } else if (name === 'lovemap') {
    renderLovemapOverview();
  } else if (name === 'profile') {
    renderProfileView();
  } else if (name === 'places') {
    renderPlacesList();
  } else if (name === 'activities') {
    renderActivitiesGrid();
  } else {
    refreshSuggestions();
  }
}

for (const btn of tabButtons) {
  btn.addEventListener('click', () => setActiveTab(btn.dataset.tab));
}

visibilityEl.addEventListener('change', () => {
  visibilityLabelEl.textContent = visibilityEl.checked
    ? 'Public (Wedding Site)'
    : 'Private (Encrypted)';
});

mediaInputEl.addEventListener('change', () => {
  const count = mediaInputEl.files?.length || 0;
  mediaCountEl.textContent = count === 0 ? 'No photos selected' : `${count} photo(s) selected`;
});

postTextEl.addEventListener('input', () => {
  renderPostHighlights();
  renderComposerMap();
  refreshSuggestions();
});
postTextEl.addEventListener('scroll', () => {
  postHighlightsEl.scrollTop = postTextEl.scrollTop;
});
linkSearchEl.addEventListener('input', refreshSuggestions);
refineFilterEl.addEventListener('input', () => {
  renderRefineList();
  renderFoodList();
  renderPlacesList();
  renderDictionaryLists();
  renderStandardEdgesList();
});

for (const cfg of NODE_CATEGORY_PANELS) {
  if (!cfg.formEl || !cfg.inputEl) continue;
  cfg.formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = cfg.inputEl.value.trim();
    if (!val) return;
    const existing = nodesCache.find((n) => n.title.toLowerCase() === val.toLowerCase());
    if (existing) {
      await apiSetNodeCategory(existing.id, cfg.key);
      showToast(`Moved "${existing.title}" to ${cfg.label}`);
    } else {
      const candidate = buildNodeFromHashtag(val);
      candidate.title = val;
      candidate.category = cfg.key;
      await apiAddNode(candidate);
      showToast(`Added "${val}" to ${cfg.label}`);
    }
    cfg.inputEl.value = '';
  });
}

if (promoteAllPlacesBtnEl) {
  promoteAllPlacesBtnEl.addEventListener('click', async () => {
    if (placesCache.length === 0) return;
    let added = 0;
    for (const entry of placesCache) {
      if (isPrivateItem(entry.name)) continue;
      const ok = await apiPromoteToStandard(
        'place',
        entry.name,
        `${PLACE_CATEGORY_LABELS[entry.category] || 'Place'}${entry.areas?.length ? ` (${entry.areas.join(', ')})` : ''}`
      );
      if (ok) added += 1;
    }
    renderPlacesList();
    showToast(
      added > 0
        ? `Saved ${added} place${added === 1 ? '' : 's'} to standard.toml`
        : 'All non-private places are already in standard.toml'
    );
  });
}

if (addPlaceFormEl) {
  addPlaceFormEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = glossaryPlaceInputEl.value.trim();
    const category = glossaryPlaceCategoryEl?.value || 'area';
    if (!val) return;
    if (!placesCache.some((p) => p.name.toLowerCase() === val.toLowerCase())) {
      placesCache.push({ name: val, category, areas: [] });
      savePlaces();
      updatePlaceSuggestions();
      renderPlacesList();
      renderRefineList();
      showToast(`Added ${PLACE_CATEGORY_LABELS[category] || 'Place'} "${val}"`);
    }
    glossaryPlaceInputEl.value = '';
  });
}

if (promoteAllActivitiesBtnEl) {
  promoteAllActivitiesBtnEl.addEventListener('click', async () => {
    const activityNodes = nodesCache.filter((n) => getNodeActivityCategories(n).length > 0);
    if (activityNodes.length === 0) return;
    let added = 0;
    for (const node of activityNodes) {
      if (isPrivateItem(node.title)) continue;
      const ok = await apiPromoteToStandard(
        node.category,
        node.title,
        ACTIVITY_CATEGORY_LABELS[node.category] || 'Activity'
      );
      if (ok) added += 1;
    }
    renderActivitiesGrid();
    renderAllCategoryLists();
    showToast(
      added > 0
        ? `Saved ${added} activit${added === 1 ? 'y' : 'ies'} to standard.toml`
        : 'All non-private activities are already in standard.toml'
    );
  });
}

if (addActivityFormEl) {
  addActivityFormEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = activityTitleInputEl.value.trim();
    const cat = activityCategorySelectEl?.value || 'hobby';
    if (!val) return;
    const existing = nodesCache.find((n) => n.title.toLowerCase() === val.toLowerCase());
    if (existing) {
      await apiSetNodeCategory(existing.id, cat);
      showToast(`Moved "${existing.title}" to ${ACTIVITY_CATEGORY_LABELS[cat] || 'Activities'}`);
    } else {
      const candidate = buildNodeFromHashtag(val);
      candidate.title = val;
      candidate.category = cat;
      await apiAddNode(candidate);
      showToast(`Added "${val}" to ${ACTIVITY_CATEGORY_LABELS[cat] || 'Activities'}`);
    }
    activityTitleInputEl.value = '';
  });
}

for (const btn of activityCatButtons) {
  const targetCat = btn.dataset.activityCat || 'all';
  btn.addEventListener('click', () => {
    activeActivityCategory = targetCat;
    if (targetCat !== 'all' && activityCategorySelectEl) {
      activityCategorySelectEl.value = targetCat;
    }
    for (const other of activityCatButtons) {
      other.classList.toggle('active', other === btn);
    }
    renderActivitiesGrid();
  });
  if (targetCat !== 'all') {
    btn.addEventListener('dragover', (e) => {
      if (draggedActivityNodeId) {
        e.preventDefault();
        btn.classList.add('active');
      }
    });
    btn.addEventListener('dragleave', () => {
      btn.classList.toggle('active', activeActivityCategory === targetCat);
    });
    btn.addEventListener('drop', (e) => {
      e.preventDefault();
      const nodeId = draggedActivityNodeId || e.dataTransfer?.getData('text/plain');
      draggedActivityNodeId = null;
      btn.classList.toggle('active', activeActivityCategory === targetCat);
      if (!nodeId) return;
      const node = nodeById(nodeId);
      if (!node) return;
      openActivityDropMenu(e.clientX, e.clientY, node, targetCat);
    });
  }
}

for (const btn of placeCatButtons) {
  btn.addEventListener('click', () => {
    activePlaceCategory = btn.dataset.placeCat || 'all';
    if (activePlaceCategory !== 'all' && glossaryPlaceCategoryEl) {
      glossaryPlaceCategoryEl.value = activePlaceCategory;
    }
    for (const other of placeCatButtons) {
      other.classList.toggle('active', other === btn);
    }
    renderPlacesList();
  });
}

for (const btn of glossaryTabButtons) {
  btn.addEventListener('click', () => setGlossaryTab(btn.dataset.glossaryTab || 'nodes'));
}

for (const btn of refineFilterButtons) {
  btn.addEventListener('click', () => {
    refineFilterMode = btn.dataset.filter || 'all';
    for (const other of refineFilterButtons) {
      other.classList.toggle('active', other === btn);
    }
    renderRefineList();
  });
}

toggleTomlPreviewBtn.addEventListener('click', async () => {
  const opening = tomlPreviewEl.hidden;
  tomlPreviewEl.hidden = !opening;
  toggleTomlPreviewBtn.textContent = opening ? 'Hide TOML' : 'Preview TOML';
  if (opening) {
    await refreshTomlPreviewIfOpen();
  }
});

copyTomlBtn.addEventListener('click', async () => {
  try {
    const toml = await apiExportToml();
    await navigator.clipboard.writeText(toml);
    showToast('Copied personal.toml to clipboard');
  } catch {
    tomlPreviewEl.hidden = false;
    toggleTomlPreviewBtn.textContent = 'Hide TOML';
    await refreshTomlPreviewIfOpen();
    showToast('Clipboard unavailable — copy from TOML preview');
  }
});

exportTomlBtn.addEventListener('click', async () => {
  try {
    const toml = await apiExportToml();
    const blob = new Blob([toml], { type: 'application/toml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'personal.toml';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Exported personal.toml');
  } catch (err) {
    showToast(`Export failed: ${err}`);
  }
});

importTomlInput.addEventListener('change', async () => {
  const file = importTomlInput.files?.[0];
  importTomlInput.value = '';
  if (!file) return;
  try {
    const raw = await file.text();
    const summary = await apiImportToml(raw);
    showToast(`Imported ${summary.nodes_added} node(s), ${summary.aliases_added} alias(es)`);
  } catch (err) {
    showToast(`Import failed: ${err}`);
  }
});

function autoSyncExportFolder() {
  if (!invoke) return;
  try {
    const destDir = localStorage.getItem('lovemap_export_folder_v1');
    if (destDir && destDir.trim()) {
      invoke('sync_export_folder', { destDir: destDir.trim() }).catch(() => {});
    }
  } catch {}
}

window.addEventListener('beforeunload', (e) => {
  let hasExportFolder = false;
  try {
    hasExportFolder = Boolean(localStorage.getItem('lovemap_export_folder_v1')?.trim());
  } catch {}
  if (!hasExportFolder) {
    const msg = 'No export folder is set. Exiting now may lose unsynced data. Are you sure?';
    e.preventDefault();
    e.returnValue = msg;
    return msg;
  }
});

exportFolderBtn.addEventListener('click', async () => {
  if (invoke) {
    try {
      let lastDir = null;
      try {
        lastDir = localStorage.getItem('lovemap_export_folder_v1') || null;
      } catch {}
      const res = await invoke('export_pack_folder', { lastDir });
      if (!res) return;
      const sep = res.indexOf('|');
      const chosenDir = sep !== -1 ? res.slice(0, sep) : null;
      const msg = sep !== -1 ? res.slice(sep + 1) : res;
      if (chosenDir) {
        try {
          localStorage.setItem('lovemap_export_folder_v1', chosenDir);
        } catch {}
      }
      showToast(msg);
    } catch (err) {
      showToast(`Export folder failed: ${err}`);
    }
    return;
  }
  // Web fallback: download personal.toml
  exportTomlBtn.click();
});

if (topbarExportFolderBtn) {
  topbarExportFolderBtn.addEventListener('click', () => exportFolderBtn.click());
}

if (topbarImportFolderInput) {
  topbarImportFolderInput.addEventListener('change', () => {
    const files = Array.from(topbarImportFolderInput.files || []);
    topbarImportFolderInput.value = '';
    if (files.length === 0) return;
    handleImportFolderFiles(files);
  });
}

importFolderInput.addEventListener('change', async () => {
  const files = Array.from(importFolderInput.files || []);
  importFolderInput.value = '';
  if (files.length === 0) return;
  await handleImportFolderFiles(files);
});

async function handleImportFolderFiles(files) {

  let nodesAdded = 0;
  let aliasesAdded = 0;
  let wordsAdded = 0;
  let connectorsAdded = 0;

  for (const file of files) {
    const name = file.name.toLowerCase();
    if (!name.endsWith('.toml')) continue;
    const raw = await file.text();
    if (name === 'common_words.toml') {
      const matches = raw.matchAll(/"([^"]+)"/g);
      for (const m of matches) {
        if (await apiAddCommonWord(m[1])) wordsAdded += 1;
      }
    } else if (name === 'predicates_en.toml') {
      const blocks = raw.split('[[predicates]]').slice(1);
      for (const block of blocks) {
        const p = block.match(/phrase\s*=\s*"([^"]+)"/)?.[1];
        const k = block.match(/kind\s*=\s*"([^"]+)"/)?.[1] || 'relates_to';
        if (p && (await apiAddCustomConnector(p, k))) connectorsAdded += 1;
      }
    } else {
      try {
        const summary = await apiImportToml(raw);
        nodesAdded += summary.nodes_added || 0;
        aliasesAdded += summary.aliases_added || 0;
      } catch {
        // Ignore non-node TOML files
      }
    }
  }

  await apiListStandardEdges();
  await apiListStandardNodeIds();
  renderStandardEdgesList();
  renderDictionaryLists();
  showToast(
    `Imported folder: +${nodesAdded} nodes, +${aliasesAdded} aliases, +${wordsAdded} common words, +${connectorsAdded} connectors`
  );
}

importZipInputEl.addEventListener('change', async () => {
  const file = importZipInputEl.files?.[0];
  importZipInputEl.value = '';
  if (!file) return;

  if (!invoke) {
    showToast(`Selected "${file.name}" — ZIP import requires the Tauri desktop app.`);
    return;
  }

  try {
    const buffer = await file.arrayBuffer();
    const bytes = Array.from(new Uint8Array(buffer));
    const imported = await invoke('import_zip_bytes', { bytes, source: 'auto' });
    const posts = await invoke('list_posts');
    renderFeed(posts);
    showToast(
      imported.length === 0
        ? `No memories found in ${file.name}`
        : `Imported ${imported.length} memor${imported.length === 1 ? 'y' : 'ies'} from ${file.name}`
    );
  } catch (err) {
    showToast(`ZIP import failed: ${err}`);
  }
});

if (!invoke) {
  resetDemoBtn.hidden = false;
  resetDemoBtn.addEventListener('click', async () => {
    nodesCache = cloneDefaults();
    saveLocalNodes(nodesCache);
    editingAlias = null;
    pendingLearn = null;
    renderLearnPrompt();
    await syncAllViews();
    showToast('Demo aliases reset');
  });
}

postBtnEl.addEventListener('click', async () => {
  try {
  const text = postTextEl.value.trim();
  if (!text) return;

  const createdTags = [];
  let mergedAliases = 0;
  let savedEdges = 0;

  // 1. Commit any #hashtags merged as global aliases; keep local aliases scoped to this post
  const localAliasesForPost = [];
  for (const merge of pendingAliasMerges) {
    if (merge.local) {
      localAliasesForPost.push({ tag: merge.tag, targetNodeId: merge.targetNodeId, local: true });
    } else {
      const ok = await apiAddAlias(merge.targetNodeId, merge.tag);
      if (ok) mergedAliases += 1;
    }
    if (!attachedNodes.includes(merge.targetNodeId)) {
      attachedNodes.push(merge.targetNodeId);
    }
  }

  // 2. Auto-link or create remaining #hashtags
  for (const tag of extractHashtags(text)) {
    const wasMerged = pendingAliasMerges.some(
      (m) => m.tag.toLowerCase() === tag.toLowerCase()
    );
    if (wasMerged) continue;

    let node = findNodeForHashtag(tag);
    if (!node) {
      const candidate = buildNodeFromHashtag(tag);
      const ok = await apiAddNode(candidate);
      if (ok) {
        node = nodeById(candidate.id) || candidate;
        createdTags.push(`#${tag}`);
      }
    }
    if (node && !attachedNodes.includes(node.id)) {
      attachedNodes.push(node.id);
    }
  }

  // 3. Auto-attach nodes matched in prose + commit confirmed & proposed edges
  const draftItems = getDraftMapItems();
  const { proposedEdges, confirmedPairs } = computeProgressiveDraftMap(draftItems);
  for (const item of draftItems) {
    if (!item.isHashtag && !attachedNodes.includes(item.id)) {
      attachedNodes.push(item.id);
    }
  }

  // Only save connections the user explicitly confirmed (clicked ✓) or drew
  const edgesToSave = [...pendingEdges];

  const savedUserEdges = [];
  for (const edge of edgesToSave) {
    if (edge.kind === 'alias_of') {
      const existingFrom = nodeById(edge.from);
      if (existingFrom) {
        await mergeNodeAsAlias(existingFrom, edge.to);
        mergedAliases += 1;
      } else {
        const fromItem = draftItems.find((i) => i.key === edge.from);
        const aliasPhrase = fromItem
          ? fromItem.isHashtag && fromItem.rawTag
            ? fromItem.rawTag
            : fromItem.label
          : edge.from;
        const ok = await apiAddAlias(edge.to, aliasPhrase);
        if (ok) mergedAliases += 1;
      }
      continue;
    }
    // Materialize any compound node (e.g. "Alice's home", "I with Alice went movies") into a typed Compound node
    let resolvedFrom = edge.from;
    let resolvedTo = edge.to;
    for (const key of [resolvedFrom, resolvedTo]) {
      if (String(key).startsWith('compound:')) {
        const meta = compoundNodesMeta.get(key);
        const label = meta?.label || compoundNodeLabels.get(key) || key;
        const slug = String(label || '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '');
        if (slug && !nodeById(slug)) {
          try {
            await apiAddNode({
              id: slug,
              title: label,
              aliases: [],
              summary: 'Compound node',
              category: 'compound',
              compound: {
                parts: meta?.parts || [],
                edges: meta?.edges || [],
                kind: meta?.kind || 'event',
              },
            });
          } catch {
            // Fallback for older Tauri binaries without NodeCategory::Compound
            await apiAddNode({
              id: slug,
              title: label,
              aliases: [],
              summary: 'Compound node',
              category: 'unsorted',
            }).catch(() => {});
          }
        }
        if (resolvedFrom === key) resolvedFrom = slug || label;
        if (resolvedTo === key) resolvedTo = slug || label;
      }
    }
    const edgeObj = {
      from: resolvedFrom,
      to: resolvedTo,
      kind: edge.kind,
      modality: edge.modality || 'fact',
      note: edge.note || null,
      citations: [],
    };
    try {
      const ok = await apiAddEdge(edgeObj);
      if (ok) {
        savedEdges += 1;
      }
    } catch (edgeErr) {
      console.warn('apiAddEdge failed:', edgeErr);
    }
    savedUserEdges.push(edgeObj);
  }

  const isEditing = Boolean(editingPostId);
  const postId = isEditing ? editingPostId : `post-${Date.now()}`;
  const postCompoundEdges = pendingEdges.map((e) => ({
    from: e.from,
    to: e.to,
    kind: e.kind,
    modality: e.modality || 'fact',
    note: e.note || null,
    citation: null,
  }));
  if (savedUserEdges.length > 0 || isEditing) {
    postEdgesById[postId] = postCompoundEdges;
    savePostEdgesById();
  }
  proposedEdgeEdits.clear();
  if (localAliasesForPost.length > 0) {
    postLocalAliasesById[postId] = localAliasesForPost;
  }

  const trailingPlace = memoryPlaceEl.value.trim();
  if (trailingPlace) {
    addPlaceChip(trailingPlace);
  }
  const placeLabel = selectedPlaces.length > 0 ? selectedPlaces.join(', ') : null;
  for (const p of selectedPlaces) {
    if (!placesCache.some((x) => x.name.toLowerCase() === p.toLowerCase())) {
      placesCache.push({ name: p, category: 'area', areas: [] });
    }
  }
  savePlaces();
  renderPlacesList();

  addPostLinkFromInput();
  const post = {
    id: postId,
    text,
    media: Array.from(mediaInputEl.files || []).map((f) => f.name),
    date_label: formatPostDateLabel(memoryDateEl.value || todayIsoDate(), pinnedNodeDates, isEditing),
    place_label: placeLabel,
    visibility: visibilityEl.checked ? 'public' : 'private',
    linked_nodes: [...attachedNodes],
    links: selectedPostLinks.map((l) => ({ url: l.url, label: l.label || null })),
    edges: postCompoundEdges,
  };

  editingPostId = null;
  restoreComposerHome();
  composerHeadingEl.textContent = 'New Post';
  postBtnEl.textContent = 'Save Memory';
  cancelEditBtnEl.hidden = true;

  if (isEditing) {
    if (invoke) {
      await invoke('update_post', { postId, text, edges: postCompoundEdges });
      const posts = await invoke('list_posts');
      renderFeed(posts);
      autoSyncExportFolder();
    } else {
      const target = localPosts.find((p) => p.id === postId);
      if (target) {
        target.text = post.text;
        target.date_label = post.date_label;
        target.place_label = post.place_label;
        target.visibility = post.visibility;
        target.linked_nodes = post.linked_nodes;
        target.links = post.links;
        target.edges = post.edges;
      }
      saveLocalPosts(localPosts);
      renderFeed(localPosts);
    }
  } else if (invoke) {
    await invoke('create_post', { post });
    const posts = await invoke('list_posts');
    renderFeed(posts);
    autoSyncExportFolder();
  } else {
    localPosts.unshift(post);
    saveLocalPosts(localPosts);
    renderFeed(localPosts);
  }

  postTextEl.value = '';
  linkSearchEl.value = '';
  memoryDateEl.value = todayIsoDate();
  memoryPlaceEl.value = '';
  selectedPlaces = [];
  renderPlaceChips();
  mediaInputEl.value = '';
  mediaCountEl.textContent = 'No photos selected';
  attachedNodes = [];
  selectedPostLinks = [];
  renderPostLinkChips();
  pendingEdges = [];
  dismissedProposedEdges = new Set();
  pendingAliasMerges = [];
  pinnedNodeDates = {};
  pendingLearn = null;
  renderLearnPrompt();
  renderAttached();
  renderPostHighlights();
  renderComposerMap();
  renderRefineList();
  refreshSuggestions();

  const summaryParts = [];
  if (createdTags.length > 0) summaryParts.push(`created ${createdTags.join(', ')}`);
  if (mergedAliases > 0) summaryParts.push(`+${mergedAliases} alias${mergedAliases === 1 ? '' : 'es'}`);
  if (savedEdges > 0) summaryParts.push(`+${savedEdges} connection${savedEdges === 1 ? '' : 's'}`);
  if (summaryParts.length > 0) {
    showToast(`Saved memory · ${summaryParts.join(' · ')}`);
  }
  } catch (err) {
    console.error('Save/Update post failed:', err);
    showToast(`Save failed: ${err}`);
  }
});

addCommonWordFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  const word = commonWordInputEl.value.trim();
  if (!word) return;
  const ok = await apiAddCommonWord(word);
  commonWordInputEl.value = '';
  showToast(
    ok
      ? `Added "${word.toLowerCase()}" to common_words.toml`
      : `"${word.toLowerCase()}" is already in common_words.toml`
  );
});

addConnectorFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  const phrase = connectorPhraseInputEl.value.trim();
  const kind = connectorKindSelectEl.value || 'relates_to';
  if (!phrase) return;
  const ok = await apiAddCustomConnector(phrase, kind);
  connectorPhraseInputEl.value = '';
  showToast(
    ok
      ? `Added connector "${phrase.toLowerCase()}" to predicates_en.toml`
      : `"${phrase.toLowerCase()}" is already in predicates_en.toml`
  );
});

if (addModalityFormEl) {
  addModalityFormEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const phrase = modalityPhraseInputEl.value.trim().toLowerCase();
    const modality = modalityKindSelectEl?.value || 'want';
    if (!phrase) return;
    const exists = customModalitiesCache.some(
      (m) => m.phrase.toLowerCase() === phrase
    );
    if (!exists) {
      customModalitiesCache.push({ phrase, modality });
      saveCustomModalities();
      renderCustomModalitiesList();
      renderRefineList();
      renderComposerMap();
      showToast(`Added modality "${phrase}" (${modalityLabel(modality)})`);
    } else {
      showToast(`"${phrase}" is already in Modalities`);
    }
    modalityPhraseInputEl.value = '';
  });
}

document.addEventListener('click', (e) => {
  if (!invoke) return;
  const link = e.target?.closest?.('a[href]');
  if (!link) return;
  const href = link.getAttribute('href') || '';
  if (/^https?:\/\//i.test(href)) {
    e.preventDefault();
    invoke('open_external_url', { url: href }).catch((err) => {
      showToast(`Could not open link: ${err}`);
    });
  }
});

document.addEventListener('keydown', (e) => {
  if (!e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'w') return;
  const el = document.activeElement;
  if (
    !el ||
    (el.tagName !== 'TEXTAREA' &&
      !(el.tagName === 'INPUT' && (el.type === 'text' || el.type === 'search')))
  ) {
    return;
  }
  const start = el.selectionStart;
  const end = el.selectionEnd;
  if (typeof start !== 'number' || typeof end !== 'number') return;

  e.preventDefault();
  const val = el.value;
  let cutFrom = start;
  if (start === end) {
    // Delete trailing whitespace then previous word (Vim/readline Ctrl-W)
    while (cutFrom > 0 && /\s/.test(val[cutFrom - 1])) cutFrom -= 1;
    while (cutFrom > 0 && !/\s/.test(val[cutFrom - 1])) cutFrom -= 1;
  }
  el.value = val.slice(0, cutFrom) + val.slice(end);
  el.setSelectionRange(cutFrom, cutFrom);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});

cancelEditBtnEl.addEventListener('click', exitEditMode);

if (saveAllPermanentBtnEl) {
  saveAllPermanentBtnEl.addEventListener('click', async () => {
    const allEdges = getAllUnsavedUserEdges();
    if (allEdges.length === 0) return;
    if (invoke) {
      const count = await invoke('promote_edges_to_standard', { edges: allEdges });
      postEdgesById = {};
      await apiListStandardEdges();
  await apiListStandardNodeIds();
      renderStandardEdgesList();
      renderFeed(postsCache);
      showToast(
        count > 0
          ? `Saved ${count} connection${count === 1 ? '' : 's'} to standard.toml`
          : 'All connections already in standard.toml'
      );
    } else {
      postEdgesById = {};
      renderFeed(postsCache);
      showToast(`Promoted ${allEdges.length} connection(s) to standard pack (preview)`);
    }
  });
}

placeFieldEl.addEventListener('click', () => memoryPlaceEl.focus());

memoryPlaceEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
    const val = memoryPlaceEl.value.trim();
    if (val) {
      e.preventDefault();
      addPlaceChip(val);
      memoryPlaceEl.value = '';
    }
  } else if (e.key === 'Backspace' && !memoryPlaceEl.value && selectedPlaces.length > 0) {
    selectedPlaces.pop();
    renderPlaceChips();
  }
});

memoryPlaceEl.addEventListener('change', () => {
  const val = memoryPlaceEl.value.trim();
  if (val) {
    addPlaceChip(val);
    memoryPlaceEl.value = '';
  }
});

placeFieldEl.addEventListener('dragover', (e) => {
  if (draggedMapKey) {
    e.preventDefault();
    placeFieldEl.classList.add('is-drop-target');
  }
});

placeFieldEl.addEventListener('dragleave', () => {
  placeFieldEl.classList.remove('is-drop-target');
});

placeFieldEl.addEventListener('drop', (e) => {
  e.preventDefault();
  placeFieldEl.classList.remove('is-drop-target');
  const sourceKey = draggedMapKey || e.dataTransfer?.getData('text/plain');
  draggedMapKey = null;
  if (!sourceKey) return;
  const node = nodeById(sourceKey);
  const label = node
    ? node.title
    : getDraftMapItems().find((i) => i.key === sourceKey)?.label || sourceKey;
  addPlaceChip(label);
});

async function init() {
  memoryDateEl.value = todayIsoDate();
  await apiListNodes();
  await apiListCommonWords();
  await apiListCustomConnectors();
  await apiListStandardEdges();
  await apiListStandardNodeIds();
  if (invoke) {
    try {
      const diskPhotos = await invoke('load_personal_photos');
      if (diskPhotos && typeof diskPhotos === 'object') {
        const prof = loadProfilePhotos();
        const plc = loadPlacePhotos();
        for (const [k, v] of Object.entries(diskPhotos)) {
          if (k.startsWith('profile:')) prof[k.slice(8)] = v;
          else if (k.startsWith('place:')) plc[k.slice(6)] = v;
        }
        try {
          localStorage.setItem(STORAGE_PROFILE_PHOTOS_KEY, JSON.stringify(prof));
          localStorage.setItem(STORAGE_PLACE_PHOTOS_KEY, JSON.stringify(plc));
        } catch {}
      }
    } catch {}
    try {
      const diskPlaces = await invoke('load_personal_places');
      if (diskPlaces) {
        try {
          localStorage.setItem(STORAGE_PLACES_KEY, diskPlaces);
        } catch {}
      }
    } catch {}
  }
  loadPlaces();
  loadFood();
  renderPlacesList();
  renderFoodList();
  renderDictionaryLists();
  renderStandardEdgesList();
  if (invoke) {
    const posts = await invoke('list_posts');
    renderFeed(posts);
  } else {
    localPosts = loadLocalPosts();
    renderFeed(localPosts);
  }
  await syncAllViews();
}

init();
