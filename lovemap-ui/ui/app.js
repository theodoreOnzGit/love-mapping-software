// Minimal JS glue for Tauri WebView (falls back cleanly to localStorage in plain browser preview).
const invoke = window.__TAURI__?.core?.invoke;

const STORAGE_NODES_KEY = 'lovemap_demo_nodes_v1';
const STORAGE_POSTS_KEY = 'lovemap_demo_posts_v1';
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
const viewRefine = document.getElementById('view-refine');
const aliasCountBadge = document.getElementById('alias-count-badge');

// Composer elements
const postTextEl = document.getElementById('post-text');
const linkSearchEl = document.getElementById('link-search');
const suggestionsEl = document.getElementById('suggestions');
const attachedEl = document.getElementById('attached-links');
const learnPromptEl = document.getElementById('learn-alias-prompt');
const mediaInputEl = document.getElementById('media-input');
const mediaCountEl = document.getElementById('media-count');
const importZipInputEl = document.getElementById('import-zip-input');
const visibilityEl = document.getElementById('visibility-public');
const visibilityLabelEl = document.getElementById('visibility-label');
const postBtnEl = document.getElementById('post-btn');
const feedEl = document.getElementById('feed');

// Refine elements
const refineFilterEl = document.getElementById('refine-filter');
const refineStatsEl = document.getElementById('refine-stats');
const refineNodeListEl = document.getElementById('refine-node-list');
const copyTomlBtn = document.getElementById('copy-toml-btn');
const exportTomlBtn = document.getElementById('export-toml-btn');
const importTomlInput = document.getElementById('import-toml-input');
const toggleTomlPreviewBtn = document.getElementById('toggle-toml-preview-btn');
const tomlPreviewEl = document.getElementById('toml-preview');
const resetDemoBtn = document.getElementById('reset-demo-btn');

// Toast elements
const toastEl = document.getElementById('toast');
const toastMessageEl = document.getElementById('toast-message');
const toastActionEl = document.getElementById('toast-action');

let nodesCache = [];
let attachedNodes = [];
let localPosts = [];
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
    const titleHit = node.title.toLowerCase().includes(q);
    const aliasHit = node.aliases.some((a) => a.toLowerCase().includes(q));
    const summaryHit = node.summary.toLowerCase().includes(q);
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
  const hits = invoke
    ? await invoke('suggest_links', { postText, query })
    : suggestLocally(postText, query);

  suggestionsEl.innerHTML = '';
  if (hits.length === 0 && query.trim()) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.textContent = 'No matching nodes yet — try Refine Aliases to teach this phrase.';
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
}

function renderFeed(posts) {
  feedEl.innerHTML = '';
  for (const post of posts) {
    const card = document.createElement('article');
    card.className = 'card';

    const meta = document.createElement('div');
    meta.className = 'muted';
    const vis = post.visibility === 'public' ? 'Public' : 'Private';
    const mediaLabel =
      post.media && post.media.length > 0 ? `${post.media.length} photo(s)` : null;
    meta.textContent = [vis, post.date_label, post.place_label, mediaLabel]
      .filter(Boolean)
      .join(' · ');

    const body = document.createElement('p');
    body.className = 'post-text';
    body.textContent = post.text;

    const linksWrap = document.createElement('div');
    linksWrap.className = 'attached-links';
    for (const id of post.linked_nodes || []) {
      const span = document.createElement('span');
      span.className = 'pill';
      span.textContent = nodeById(id)?.title || id;
      linksWrap.appendChild(span);
    }

    card.append(meta, body, linksWrap);
    feedEl.appendChild(card);
  }
}

function totalAliasCount() {
  return nodesCache.reduce((sum, n) => sum + (n.aliases?.length || 0), 0);
}

function renderRefineList() {
  const filter = refineFilterEl.value.trim().toLowerCase();
  const aliasCount = totalAliasCount();
  aliasCountBadge.textContent = String(aliasCount);
  refineStatsEl.textContent = `${nodesCache.length} node${nodesCache.length === 1 ? '' : 's'} · ${aliasCount} alias${aliasCount === 1 ? '' : 'es'}`;

  const filtered = nodesCache.filter((node) => {
    if (!filter) return true;
    return (
      node.title.toLowerCase().includes(filter) ||
      node.id.toLowerCase().includes(filter) ||
      (node.summary || '').toLowerCase().includes(filter) ||
      (node.aliases || []).some((a) => a.toLowerCase().includes(filter))
    );
  });

  refineNodeListEl.innerHTML = '';
  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'card empty-state';
    empty.textContent = nodesCache.length === 0
      ? 'No nodes loaded yet. Import a personal.toml pack above to refine aliases.'
      : 'No nodes or aliases match your filter.';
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
    title.textContent = node.title;
    const idBadge = document.createElement('span');
    idBadge.className = 'node-id';
    idBadge.textContent = node.id;
    header.append(title, idBadge);

    const summary = document.createElement('p');
    summary.className = 'node-summary';
    summary.textContent = node.summary || 'No summary yet.';

    const chips = document.createElement('div');
    chips.className = 'alias-chips';
    const feedback = document.createElement('p');
    feedback.className = 'node-feedback';

    if (!node.aliases || node.aliases.length === 0) {
      const none = document.createElement('span');
      none.className = 'muted';
      none.textContent = 'No aliases yet — add one below.';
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
              feedback.textContent = 'Alias cannot be empty.';
              return;
            }
            if (next === alias) {
              editingAlias = null;
              renderRefineList();
              return;
            }
            const ok = await apiRenameAlias(node.id, alias, next);
            if (!ok) {
              feedback.textContent = `"${next}" duplicates the title or another alias.`;
              return;
            }
            editingAlias = null;
            showToast(`Refined "${alias}" → "${next}"`);
          });

          form.append(input, saveBtn, cancelBtn);
          chips.appendChild(form);
          requestAnimationFrame(() => {
            input.focus();
            input.select();
          });
          continue;
        }

        const chip = document.createElement('span');
        chip.className = 'alias-chip';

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

        chip.append(labelBtn, removeBtn);
        chips.appendChild(chip);
      }
    }

    const addForm = document.createElement('form');
    addForm.className = 'add-alias-form';
    const addInput = document.createElement('input');
    addInput.type = 'text';
    addInput.className = 'add-alias-input';
    addInput.placeholder = `+ Add alias for ${node.title}...`;
    addInput.setAttribute('aria-label', `Add alias for ${node.title}`);
    const addBtn = document.createElement('button');
    addBtn.type = 'submit';
    addBtn.className = 'secondary-btn';
    addBtn.textContent = 'Add';

    addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = addInput.value.trim();
      if (!val) {
        feedback.textContent = 'Enter an alias phrase first.';
        return;
      }
      const ok = await apiAddAlias(node.id, val);
      if (!ok) {
        feedback.textContent = `"${val}" already matches this node's title or aliases.`;
        return;
      }
      feedback.textContent = '';
      showToast(`Added alias "${val}" → ${node.title}`);
    });

    addForm.append(addInput, addBtn);
    card.append(header, summary, chips, addForm, feedback);
    refineNodeListEl.appendChild(card);
  }
}

async function refreshTomlPreviewIfOpen() {
  if (tomlPreviewEl.hidden) return;
  try {
    tomlPreviewEl.textContent = await apiExportToml();
  } catch (err) {
    tomlPreviewEl.textContent = `Export failed: ${err}`;
  }
}

async function syncAllViews() {
  renderRefineList();
  renderAttached();
  await refreshSuggestions();
  await refreshTomlPreviewIfOpen();
  if (!invoke) {
    renderFeed(localPosts);
  }
}

function setActiveTab(name) {
  const showRefine = name === 'refine';
  viewCapture.hidden = showRefine;
  viewRefine.hidden = !showRefine;
  for (const btn of tabButtons) {
    const active = btn.dataset.tab === name;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  if (showRefine) {
    renderRefineList();
    refreshTomlPreviewIfOpen();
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

postTextEl.addEventListener('input', refreshSuggestions);
linkSearchEl.addEventListener('input', refreshSuggestions);
refineFilterEl.addEventListener('input', renderRefineList);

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
  const text = postTextEl.value.trim();
  if (!text) return;

  const post = {
    id: `post-${Date.now()}`,
    text,
    media: Array.from(mediaInputEl.files || []).map((f) => f.name),
    date_label: null,
    place_label: null,
    visibility: visibilityEl.checked ? 'public' : 'private',
    linked_nodes: [...attachedNodes],
  };

  if (invoke) {
    await invoke('create_post', { post });
    const posts = await invoke('list_posts');
    renderFeed(posts);
  } else {
    localPosts.unshift(post);
    saveLocalPosts(localPosts);
    renderFeed(localPosts);
  }

  postTextEl.value = '';
  linkSearchEl.value = '';
  mediaInputEl.value = '';
  mediaCountEl.textContent = 'No photos selected';
  attachedNodes = [];
  pendingLearn = null;
  renderLearnPrompt();
  renderAttached();
  refreshSuggestions();
});

async function init() {
  await apiListNodes();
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
