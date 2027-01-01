// Thematic Love Map Draft View (ADR-18 / ADR-19)
// Dedicated spatial canvas for dragging, panning, zooming, grouping, and connecting nodes.
(function initThematicLoveMap() {
  const STORAGE_KEY = 'lovemap_thematic_canvas_v1';
  const THEMES = [
    'All',
    'Memories',
    'Wedding & Events',
    'House Planning',
    'Pets',
    'Children',
    'Finance & Budgeting',
  ];

  const themeBarEl = document.getElementById('lm-theme-bar');
  const canvasEl = document.getElementById('lm-canvas');
  const viewportEl = document.getElementById('lm-viewport');
  const edgesSvgEl = document.getElementById('lm-edges-svg');
  const nodesLayerEl = document.getElementById('lm-nodes-layer');
  const inspectorEl = document.getElementById('lm-inspector');
  const addFormEl = document.getElementById('lm-add-node-form');
  const titleInputEl = document.getElementById('lm-node-title');
  const linkInputEl = document.getElementById('lm-node-link');
  const connectToggleBtn = document.getElementById('lm-connect-toggle');
  const syncPostsBtn = document.getElementById('lm-sync-posts-btn');
  const tidyBtn = document.getElementById('lm-tidy-btn');
  const zoomInBtn = document.getElementById('lm-zoom-in-btn');
  const zoomOutBtn = document.getElementById('lm-zoom-out-btn');
  const recentraliseBtn = document.getElementById('lm-recentralise-btn');
  const tabLovemapBtn = document.getElementById('tab-lovemap');
  const statsEl = document.getElementById('lovemap-overview-stats');

  if (!canvasEl || !viewportEl || !edgesSvgEl || !nodesLayerEl) return;

  let activeTheme = 'All';
  let connectMode = false;
  let connectSourceId = null;
  let selectedNodeId = null;
  let selectedEdgeId = null;
  let zoom = 1;
  let panX = 0;
  let panY = 0;

  const DEFAULT_STATE = {
    nodes: [
      { id: 'lm:kovan', title: 'Kovan First Dinner', theme: 'Memories', x: 40, y: 40, link: '' },
      { id: 'lm:touch', title: 'TOUCH Marriage Prep', theme: 'Wedding & Events', x: 260, y: 40, link: '' },
      { id: 'lm:budget', title: 'Wedding & House Budget', theme: 'Finance & Budgeting', x: 40, y: 185, link: '' },
      { id: 'lm:home', title: 'Future Home & Floorplan', theme: 'House Planning', x: 260, y: 185, link: '' },
    ],
    edges: [
      { id: 'e1', from: 'lm:kovan', to: 'lm:touch', label: 'led to' },
      { id: 'e2', from: 'lm:touch', to: 'lm:budget', label: 'planning' },
      { id: 'e3', from: 'lm:budget', to: 'lm:home', label: 'funds' },
    ],
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
        return structuredClone(DEFAULT_STATE);
      }
      return parsed;
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  let state = loadState();

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  function applyViewportTransform() {
    viewportEl.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    if (recentraliseBtn) {
      recentraliseBtn.textContent = `Recentralise (${Math.round(zoom * 100)}%)`;
    }
  }

  function setZoom(nextZoom) {
    zoom = Math.max(0.4, Math.min(2.0, Math.round(nextZoom * 100) / 100));
    applyViewportTransform();
  }

  function recentralise() {
    const list = visibleNodes();
    if (list.length === 0) {
      zoom = 1;
      panX = 0;
      panY = 0;
      applyViewportTransform();
      return;
    }
    const minX = Math.min(...list.map((n) => n.x));
    const maxX = Math.max(...list.map((n) => n.x + 164));
    const minY = Math.min(...list.map((n) => n.y));
    const maxY = Math.max(...list.map((n) => n.y + 56));
    const contentW = Math.max(1, maxX - minX);
    const contentH = Math.max(1, maxY - minY);
    const viewW = canvasEl.clientWidth || 320;
    const viewH = canvasEl.clientHeight || 440;
    const fitScale = Math.min(1, (viewW - 32) / contentW, (viewH - 32) / contentH);
    zoom = Math.max(0.4, Math.min(1, Math.round(fitScale * 100) / 100));
    panX = Math.round((viewW - contentW * zoom) / 2 - minX * zoom);
    panY = Math.round((viewH - contentH * zoom) / 2 - minY * zoom);
    applyViewportTransform();
  }

  function visibleNodes() {
    if (activeTheme === 'All') return state.nodes;
    return state.nodes.filter((n) => n.theme === activeTheme);
  }

  function renderThemeBar() {
    themeBarEl.innerHTML = '';
    for (const theme of THEMES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lovemap-theme-pill' + (theme === activeTheme ? ' active' : '');
      btn.textContent = theme;
      btn.addEventListener('click', () => {
        activeTheme = theme;
        connectSourceId = null;
        renderAll();
      });
      themeBarEl.appendChild(btn);
    }
  }

  function renderEdges() {
    const visibleIds = new Set(visibleNodes().map((n) => n.id));
    edgesSvgEl.innerHTML = '';

    for (const edge of state.edges) {
      if (!visibleIds.has(edge.from) || !visibleIds.has(edge.to)) continue;
      const a = state.nodes.find((n) => n.id === edge.from);
      const b = state.nodes.find((n) => n.id === edge.to);
      if (!a || !b) continue;

      const x1 = a.x + 82;
      const y1 = a.y + 26;
      const x2 = b.x + 82;
      const y2 = b.y + 26;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;

      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.style.cursor = 'pointer';

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      line.setAttribute('class', 'lovemap-edge-line');

      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', String(mx));
      text.setAttribute('y', String(my - 6));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('class', 'lovemap-edge-label');
      text.textContent = edge.label || 'relates to';

      g.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectedEdgeId = edge.id;
        selectedNodeId = null;
        renderAll();
      });

      g.append(line, text);
      edgesSvgEl.appendChild(g);
    }
  }

  function renderStats() {
    if (!statsEl) return;
    const n = state.nodes.length;
    const e = state.edges.length;
    statsEl.textContent = `${n} map node${n === 1 ? '' : 's'} · ${e} connection${e === 1 ? '' : 's'}`;
  }

  function renderInspector() {
    inspectorEl.innerHTML = '';

    // 1. Connection (Edge) CRUD menu
    if (selectedEdgeId) {
      const edge = state.edges.find((e) => e.id === selectedEdgeId);
      if (edge) {
        const fromNode = state.nodes.find((n) => n.id === edge.from);
        const toNode = state.nodes.find((n) => n.id === edge.to);
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.flexWrap = 'wrap';
        row.style.alignItems = 'center';
        row.style.gap = '0.45rem';

        const header = document.createElement('strong');
        header.textContent = `${fromNode ? fromNode.title : edge.from} → ${toNode ? toNode.title : edge.to}`;

        const labelInput = document.createElement('input');
        labelInput.type = 'text';
        labelInput.className = 'add-alias-input';
        labelInput.style.maxWidth = '180px';
        labelInput.value = edge.label || '';
        labelInput.placeholder = 'Connection label...';

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'primary-btn small-btn';
        saveBtn.textContent = 'Save';
        saveBtn.addEventListener('click', () => {
          edge.label = labelInput.value.trim() || 'relates to';
          saveState();
          renderAll();
        });

        const flipBtn = document.createElement('button');
        flipBtn.type = 'button';
        flipBtn.className = 'secondary-btn small-btn';
        flipBtn.textContent = '⇄ Flip';
        flipBtn.addEventListener('click', () => {
          const tmp = edge.from;
          edge.from = edge.to;
          edge.to = tmp;
          saveState();
          renderAll();
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'secondary-btn small-btn danger-btn';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', () => {
          state.edges = state.edges.filter((e) => e.id !== edge.id);
          selectedEdgeId = null;
          saveState();
          renderAll();
        });

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'link-btn';
        closeBtn.textContent = 'Close';
        closeBtn.addEventListener('click', () => {
          selectedEdgeId = null;
          renderAll();
        });

        row.append(header, labelInput, saveBtn, flipBtn, delBtn, closeBtn);
        inspectorEl.appendChild(row);
        return;
      }
      selectedEdgeId = null;
    }

    // 2. Node CRUD menu
    const node = state.nodes.find((n) => n.id === selectedNodeId);
    if (!node) {
      inspectorEl.textContent = connectMode
        ? connectSourceId
          ? 'Connect mode: click a target node to link.'
          : 'Connect mode: click a source node first.'
        : 'Drag nodes to arrange them spatially, or drag empty canvas to pan. Click any node or connection for its CRUD menu.';
      return;
    }

    const form = document.createElement('form');
    form.style.display = 'flex';
    form.style.flexWrap = 'wrap';
    form.style.alignItems = 'center';
    form.style.gap = '0.45rem';

    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'add-alias-input';
    titleInput.style.minWidth = '150px';
    titleInput.style.flex = '1 1 160px';
    titleInput.value = node.title;
    titleInput.placeholder = 'Node title...';

    const themeSelect = document.createElement('select');
    themeSelect.className = 'connector-select';
    for (const t of THEMES.filter((x) => x !== 'All')) {
      const opt = document.createElement('option');
      opt.value = t;
      opt.textContent = t;
      themeSelect.appendChild(opt);
    }
    themeSelect.value = node.theme || 'Memories';

    const linkInput = document.createElement('input');
    linkInput.type = 'url';
    linkInput.className = 'add-alias-input';
    linkInput.style.minWidth = '150px';
    linkInput.style.flex = '1 1 160px';
    linkInput.value = node.link || '';
    linkInput.placeholder = 'Optional URL (https://...)';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'primary-btn small-btn';
    saveBtn.textContent = 'Save';

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const nextTitle = titleInput.value.trim();
      if (nextTitle) node.title = nextTitle;
      node.theme = themeSelect.value || 'Memories';
      node.link = linkInput.value.trim();
      saveState();
      renderAll();
    });

    const connectBtn = document.createElement('button');
    connectBtn.type = 'button';
    connectBtn.className = 'secondary-btn small-btn';
    connectBtn.textContent = '+ Connect';
    connectBtn.addEventListener('click', () => {
      connectMode = true;
      connectSourceId = node.id;
      if (connectToggleBtn) {
        connectToggleBtn.classList.add('active');
        connectToggleBtn.textContent = 'Connecting… (Done)';
      }
      renderAll();
    });

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'secondary-btn small-btn';
    dupBtn.textContent = 'Duplicate';
    dupBtn.addEventListener('click', () => {
      const copy = {
        ...node,
        id: `lm:${Date.now()}`,
        title: `${node.title} (copy)`,
        x: node.x + 28,
        y: node.y + 28,
      };
      state.nodes.push(copy);
      selectedNodeId = copy.id;
      saveState();
      renderAll();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'secondary-btn small-btn danger-btn';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', () => {
      state.nodes = state.nodes.filter((n) => n.id !== node.id);
      state.edges = state.edges.filter((e) => e.from !== node.id && e.to !== node.id);
      selectedNodeId = null;
      saveState();
      renderAll();
    });

    const googleLink = document.createElement('a');
    googleLink.href = `https://www.google.com/search?q=${encodeURIComponent(node.title)}`;
    googleLink.target = '_blank';
    googleLink.rel = 'noopener noreferrer';
    googleLink.className = 'link-btn';
    googleLink.title = `Search "${node.title}" on Google`;
    googleLink.textContent = 'Google ↗';

    form.append(titleInput, themeSelect, linkInput, saveBtn, connectBtn, dupBtn, delBtn, googleLink);

    if (node.link) {
      const a = document.createElement('a');
      a.href = node.link;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'link-btn';
      a.textContent = node.link.includes('drive.google.com') || node.link.includes('docs.google.com')
        ? 'Open Drive ↗'
        : 'Open ↗';
      form.append(a);
    }

    inspectorEl.appendChild(form);
  }

  function attachDrag(el, node) {
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origX = 0;
    let origY = 0;

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      origX = node.x;
      origY = node.y;
      el.setPointerCapture(e.pointerId);
    });

    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = (e.clientX - startX) / zoom;
      const dy = (e.clientY - startY) / zoom;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      node.x = origX + dx;
      node.y = origY + dy;
      el.style.left = `${node.x}px`;
      el.style.top = `${node.y}px`;
      renderEdges();
    });

    el.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      el.releasePointerCapture(e.pointerId);
      if (moved) {
        saveState();
        return;
      }

      if (connectMode) {
        if (!connectSourceId) {
          connectSourceId = node.id;
          selectedNodeId = node.id;
          renderAll();
        } else if (connectSourceId !== node.id) {
          const label = prompt('Connection label (e.g., led to, funds, at, part of):', 'relates to');
          if (label !== null) {
            state.edges.push({
              id: `e-${Date.now()}`,
              from: connectSourceId,
              to: node.id,
              label: label.trim() || 'relates to',
            });
            saveState();
          }
          connectSourceId = null;
          renderAll();
        }
      } else {
        selectedNodeId = node.id;
        selectedEdgeId = null;
        renderAll();
      }
    });
  }

  // Background drag-to-pan
  let panning = false;
  let panStartX = 0;
  let panStartY = 0;
  let origPanX = 0;
  let origPanY = 0;

  canvasEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.lovemap-node')) return;
    panning = true;
    panStartX = e.clientX;
    panStartY = e.clientY;
    origPanX = panX;
    origPanY = panY;
    viewportEl.classList.add('panning');
    canvasEl.setPointerCapture(e.pointerId);
  });

  canvasEl.addEventListener('pointermove', (e) => {
    if (!panning) return;
    panX = origPanX + (e.clientX - panStartX);
    panY = origPanY + (e.clientY - panStartY);
    applyViewportTransform();
  });

  canvasEl.addEventListener('pointerup', (e) => {
    if (!panning) return;
    panning = false;
    viewportEl.classList.remove('panning');
    canvasEl.releasePointerCapture(e.pointerId);
  });

  canvasEl.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoom(zoom + delta);
    },
    { passive: false }
  );

  function renderNodes() {
    nodesLayerEl.innerHTML = '';
    for (const node of visibleNodes()) {
      const el = document.createElement('div');
      el.className = 'lovemap-node';
      if (node.id === selectedNodeId) el.classList.add('selected');
      if (node.id === connectSourceId) el.classList.add('connect-source');
      el.style.left = `${node.x}px`;
      el.style.top = `${node.y}px`;

      const title = document.createElement('div');
      title.className = 'lovemap-node-title';
      title.textContent = node.title;

      const meta = document.createElement('div');
      meta.className = 'lovemap-node-meta';
      meta.textContent = node.link ? `${node.theme} · 🔗` : node.theme;

      el.append(title, meta);
      attachDrag(el, node);
      nodesLayerEl.appendChild(el);
    }
  }

  function renderAll() {
    renderThemeBar();
    renderNodes();
    renderEdges();
    renderStats();
    renderInspector();
    applyViewportTransform();
  }

  addFormEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = titleInputEl.value.trim();
    if (!title) return;
    const link = linkInputEl.value.trim();
    const theme = activeTheme === 'All' ? 'Memories' : activeTheme;
    const idx = state.nodes.length;
    const cols = canvasEl.clientWidth < 420 ? 1 : 2;
    const node = {
      id: `lm:${Date.now()}`,
      title,
      theme,
      link,
      x: 32 + (idx % cols) * 210,
      y: 32 + Math.floor(idx / cols) * 120,
    };
    state.nodes.push(node);
    selectedNodeId = node.id;
    saveState();
    titleInputEl.value = '';
    linkInputEl.value = '';
    renderAll();
  });

  connectToggleBtn.addEventListener('click', () => {
    connectMode = !connectMode;
    connectSourceId = null;
    connectToggleBtn.classList.toggle('active', connectMode);
    connectToggleBtn.textContent = connectMode ? 'Connecting… (Done)' : 'Connect Nodes';
    renderAll();
  });

  if (zoomInBtn) zoomInBtn.addEventListener('click', () => setZoom(zoom + 0.15));
  if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => setZoom(zoom - 0.15));
  if (recentraliseBtn) recentraliseBtn.addEventListener('click', recentralise);

  tidyBtn.addEventListener('click', () => {
    const list = visibleNodes();
    const w = canvasEl.clientWidth || 320;
    const cols = w < 420 ? 1 : w < 640 ? 2 : 3;
    list.forEach((n, idx) => {
      n.x = 28 + (idx % cols) * 210;
      n.y = 28 + Math.floor(idx / cols) * 125;
    });
    saveState();
    renderAll();
    recentralise();
  });

  syncPostsBtn.addEventListener('click', () => {
    try {
      const raw = localStorage.getItem('lovemap_demo_posts_v1');
      const posts = raw ? JSON.parse(raw) : [];
      let added = 0;
      for (const p of posts) {
        const id = `post:${p.id}`;
        if (state.nodes.some((n) => n.id === id)) continue;
        const snippet = String(p.text || '').trim().slice(0, 36) || 'Memory';
        const idx = state.nodes.length;
        state.nodes.push({
          id,
          title: snippet,
          theme: (p.themes && p.themes[0]) || 'Memories',
          link: (p.links && p.links[0] && p.links[0].url) || '',
          x: 28 + (idx % 2) * 210,
          y: 28 + Math.floor(idx / 2) * 125,
        });
        added += 1;
      }
      saveState();
      renderAll();
      inspectorEl.textContent = added > 0
        ? `Synced ${added} post(s) onto the Thematic Love Map.`
        : 'All saved posts are already on the Love Map.';
    } catch {
      inspectorEl.textContent = 'No local posts found to sync yet.';
    }
  });

  if (tabLovemapBtn) {
    tabLovemapBtn.addEventListener('click', () => {
      requestAnimationFrame(() => {
        renderAll();
        recentralise();
      });
    });
  }

  renderAll();
})();
