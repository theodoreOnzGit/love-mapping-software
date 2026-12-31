// Thematic Love Map Draft View (ADR-18 / ADR-19)
// Dedicated spatial canvas for dragging, grouping, and connecting memories & life-planning nodes.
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
  const edgesSvgEl = document.getElementById('lm-edges-svg');
  const nodesLayerEl = document.getElementById('lm-nodes-layer');
  const inspectorEl = document.getElementById('lm-inspector');
  const addFormEl = document.getElementById('lm-add-node-form');
  const titleInputEl = document.getElementById('lm-node-title');
  const linkInputEl = document.getElementById('lm-node-link');
  const connectToggleBtn = document.getElementById('lm-connect-toggle');
  const syncPostsBtn = document.getElementById('lm-sync-posts-btn');
  const tidyBtn = document.getElementById('lm-tidy-btn');
  const tabLovemapBtn = document.getElementById('tab-lovemap');

  if (!canvasEl || !edgesSvgEl || !nodesLayerEl) return;

  let activeTheme = 'All';
  let connectMode = false;
  let connectSourceId = null;
  let selectedNodeId = null;

  const DEFAULT_STATE = {
    nodes: [
      { id: 'lm:kovan', title: 'Kovan First Dinner', theme: 'Memories', x: 90, y: 80, link: '' },
      { id: 'lm:touch', title: 'TOUCH Marriage Prep', theme: 'Wedding & Events', x: 340, y: 70, link: '' },
      { id: 'lm:budget', title: 'Wedding & House Budget', theme: 'Finance & Budgeting', x: 220, y: 210, link: '' },
      { id: 'lm:home', title: 'Future Home & Floorplan', theme: 'House Planning', x: 460, y: 200, link: '' },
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

      const x1 = a.x + 80;
      const y1 = a.y + 24;
      const x2 = b.x + 80;
      const y2 = b.y + 24;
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

      g.addEventListener('click', () => {
        if (confirm(`Remove connection "${a.title} — ${edge.label} → ${b.title}"?`)) {
          state.edges = state.edges.filter((e) => e.id !== edge.id);
          saveState();
          renderEdges();
        }
      });

      g.append(line, text);
      edgesSvgEl.appendChild(g);
    }
  }

  function renderInspector() {
    inspectorEl.innerHTML = '';
    const node = state.nodes.find((n) => n.id === selectedNodeId);
    if (!node) {
      inspectorEl.textContent = connectMode
        ? connectSourceId
          ? 'Connect mode: click a target node to link.'
          : 'Connect mode: click a source node first.'
        : 'Drag nodes to arrange them spatially. Click a node to inspect or open embedded links.';
      return;
    }

    const title = document.createElement('strong');
    title.textContent = node.title;
    const theme = document.createElement('span');
    theme.className = 'pill';
    theme.textContent = node.theme;
    inspectorEl.append(title, ' ', theme);

    if (node.link) {
      const a = document.createElement('a');
      a.href = node.link;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'link-btn';
      a.style.marginLeft = '0.6rem';
      a.textContent = 'Open embedded link ↗';
      inspectorEl.append(a);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'link-btn';
    delBtn.style.marginLeft = '0.8rem';
    delBtn.textContent = 'Remove node';
    delBtn.addEventListener('click', () => {
      state.nodes = state.nodes.filter((n) => n.id !== node.id);
      state.edges = state.edges.filter((e) => e.from !== node.id && e.to !== node.id);
      selectedNodeId = null;
      saveState();
      renderAll();
    });
    inspectorEl.append(delBtn);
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
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      node.x = Math.max(8, Math.min(canvasEl.clientWidth - 170, origX + dx));
      node.y = Math.max(8, Math.min(canvasEl.clientHeight - 56, origY + dy));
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
        renderAll();
      }
    });
  }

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
    renderInspector();
  }

  addFormEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = titleInputEl.value.trim();
    if (!title) return;
    const link = linkInputEl.value.trim();
    const theme = activeTheme === 'All' ? 'Memories' : activeTheme;
    const idx = state.nodes.length;
    const node = {
      id: `lm:${Date.now()}`,
      title,
      theme,
      link,
      x: 40 + (idx % 3) * 190,
      y: 40 + Math.floor(idx / 3) * 95,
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

  tidyBtn.addEventListener('click', () => {
    const list = visibleNodes();
    list.forEach((n, idx) => {
      n.x = 32 + (idx % 3) * 200;
      n.y = 32 + Math.floor(idx / 3) * 96;
    });
    saveState();
    renderAll();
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
          x: 32 + (idx % 3) * 200,
          y: 32 + Math.floor(idx / 3) * 96,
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
    tabLovemapBtn.addEventListener('click', () => requestAnimationFrame(renderAll));
  }

  renderAll();
})();
