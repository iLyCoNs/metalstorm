/* ==========================================================================
   Metalstorm — Hangar Pro & Builds Óptimas por Modo (OP / CME / SA)
   ========================================================================== */
(function () {
  'use strict';

  const TIER_ORDER = ['S+', 'S', 'A', 'B', 'C'];
  const TIER_META = {
    'S+': { cls: 'tier-Sp', label: 'Meta Absoluto', sub: 'Los más fuertes y consistentes del modo' },
    'S':  { cls: 'tier-S',  label: 'Top Tier',      sub: 'Opciones élite muy competitivas en Ranked' },
    'A':  { cls: 'tier-A',  label: 'Muy Fuerte',    sub: 'Rinden excelente con la build adecuada' },
    'B':  { cls: 'tier-B',  label: 'Situacional',   sub: 'Dependientes de mapa o estilo de juego' },
    'C':  { cls: 'tier-C',  label: 'Especializado', sub: 'No recomendado salvo rol muy concreto (ej. ancla Punto B)' },
  };
  const STYLE_ICON_IDS = {
    optimo: 'star',
    agresivo: 'burst',
    velocidad: 'bolt',
    agilidad: 'turn',
    defensivo: 'shield',
    alcance: 'crosshair',
  };
  const STYLE_NAMES = {
    agresivo: 'Agresivo',
    velocidad: 'Rapidez',
    agilidad: 'Agilidad',
    defensivo: 'Defensivo',
    alcance: 'Alcance',
  };
  const SA_ROLE_BADGE = {
    rotator: { cls: 'rotator', ico: 'bolt',    text: 'Rotador veloz' },
    flex:    { cls: 'flex',    ico: 'balance', text: 'Mixto · Punto B' },
    anchor:  { cls: 'anchor',  ico: 'anchor',  text: 'Ancla B (No vel.)' },
  };
  const MODE_LABEL_SHORT = { OP: 'OP', CME: 'CME', SA: 'SA' };

  function ico(name, size = '') {
    const cls = size ? `ui-ico ${size}` : 'ui-ico';
    return `<svg class="${cls}" aria-hidden="true"><use href="#ico-${name}"/></svg>`;
  }

  let DATA = null;
  let loading = false;
  let initialized = false;

  const STORAGE_OWNED_KEY = 'ms_hangar_owned_v1';
  const STORAGE_SAVED_KEY = 'ms_hangar_saved_builds_v1';

  function loadOwnedSet() {
    try {
      const arr = JSON.parse(localStorage.getItem(STORAGE_OWNED_KEY) || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch (e) { return new Set(); }
  }
  function saveOwnedSet(set) {
    try { localStorage.setItem(STORAGE_OWNED_KEY, JSON.stringify(Array.from(set))); } catch (e) {}
  }
  function loadSavedBuilds() {
    try {
      const obj = JSON.parse(localStorage.getItem(STORAGE_SAVED_KEY) || '{}');
      return (obj && typeof obj === 'object') ? obj : {};
    } catch (e) { return {}; }
  }
  function saveSavedBuilds(obj) {
    try { localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(obj)); } catch (e) {}
  }

  let ownedJets = loadOwnedSet();
  let savedBuilds = loadSavedBuilds();

  const state = {
    mode: 'CME',           // 'OP' | 'CME' | 'SA'
    filterStyle: 'all',    // 'all' | 'agresivo' | 'velocidad' | 'agilidad' | 'defensivo' | 'alcance'
    filterRole: 'all',     // 'all' | 'LGT' | 'MED' | 'HVY' | 'INT' | 'ATK'
    onlyOwned: false,
    search: '',
    view: 'tier',          // 'tier' | 'catalog'
    sort: 'tier',          // 'tier' | 'hangar' | 'speed' | 'hp' | 'turn' | 'acc'
    selectedJetId: null,
    wbTab: 'mejoras',      // 'general' | 'mejoras' | 'equipamiento'
    wbStyle: 'optimo',     // 'optimo' | 'agresivo' | ...
    wbTrack: null,         // track type currently focused
    wbFocusLv: 5,          // 1..8 node inspected in HUD
    wbFocusOpt: 0,         // 0=arriba, 1=abajo
    wbWireframe: false,
    wbShowAllTracks: false,
    wbShowAllChips: false,
    briefOpen: false,
    briefLv20: true,
    customChoices: null,   // deep copy of choices if customized
    isCustom: false,
  };

  function savedKey(jetId, mode) {
    return `${jetId}::${mode}`;
  }

  function toggleOwnedJet(jetId) {
    if (ownedJets.has(jetId)) ownedJets.delete(jetId);
    else ownedJets.add(jetId);
    saveOwnedSet(ownedJets);
    updateHangarPillCount();
    renderRoster();
    if (state.selectedJetId === jetId) renderWorkbench();
  }

  function updateHangarPillCount() {
    const el = document.getElementById('bOnlyOwnedBtn');
    if (!el) return;
    el.classList.toggle('active', state.onlyOwned);
    el.innerHTML = `${ico('bookmark', 'sm')} Mi Hangar (${ownedJets.size})`;
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function tierVal(t) {
    return { 'S+': 5, S: 4, A: 3, B: 2, C: 1 }[t] || 0;
  }

  function showToast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._bt);
    t._bt = setTimeout(() => t.classList.remove('show'), 2400);
  }

  async function ensureData() {
    if (DATA) return DATA;
    if (loading) return null;
    loading = true;
    const root = document.getElementById('buildsRoot');
    if (root) root.innerHTML = '<div class="b-empty">Cargando hangar, 46 aviones y ramas de habilidades…</div>';
    try {
      const res = await fetch('aviones.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      DATA = await res.json();
      const metaEl = document.getElementById('tabBuildsMeta');
      if (metaEl) metaEl.textContent = DATA.aircraft.length + ' aviones · Meta';
      buildShell();
      parseHashDeepLink();
      renderAll();
      return DATA;
    } catch (e) {
      if (root) root.innerHTML = '<div class="b-empty">No se pudo cargar <code>aviones.json</code> (' + esc(e.message) + ').</div>';
      return null;
    } finally {
      loading = false;
    }
  }

  function parseHashDeepLink() {
    const raw = (location.hash || '').replace(/^#/, '');
    const parts = raw.split('/');
    if (parts[0] && ['builds', 'hangar', 'aviones'].includes(parts[0].toLowerCase())) {
      if (parts[2] && ['OP', 'CME', 'SA'].includes(parts[2].toUpperCase())) {
        state.mode = parts[2].toUpperCase();
      }
      if (parts[1] && DATA) {
        const found = DATA.aircraft.find(a => a.id.toLowerCase() === parts[1].toLowerCase());
        if (found) selectJet(found.id, false);
      }
    }
  }

  function syncUrlHash() {
    if (!document.body.classList.contains('mode-builds')) return;
    try {
      const h = state.selectedJetId
        ? `#builds/${state.selectedJetId}/${state.mode}`
        : '#builds';
      history.replaceState(null, '', h);
    } catch (e) {}
  }

  function getActiveBuildObj(jet) {
    if (state.wbStyle === 'optimo') return jet.builds[state.mode];
    return jet.styleBuilds[state.wbStyle] || jet.builds[state.mode];
  }

  function getCurrentChoices(jet) {
    if (state.customChoices) return state.customChoices;
    return getActiveBuildObj(jet).choices;
  }

  function loadSavedIntoState(jet) {
    const saved = savedBuilds[savedKey(jet.id, state.mode)];
    if (saved) {
      state.customChoices = JSON.parse(JSON.stringify(saved));
      state.isCustom = true;
    } else {
      state.customChoices = null;
      state.isCustom = false;
    }
  }

  function selectJet(jetId, scroll = true) {
    const jet = DATA.aircraft.find(a => a.id === jetId);
    if (!jet) return;
    state.selectedJetId = jet.id;
    state.wbTab = 'mejoras';
    state.wbStyle = 'optimo';
    loadSavedIntoState(jet);
    // Abrir directamente en Motores (turbina 3D icónica) si existe, o primera rama
    const pref = jet.tracks.find(t => t.type === 'engines') || jet.tracks[0];
    state.wbTrack = pref ? pref.type : null;
    const ch = getCurrentChoices(jet);
    state.wbFocusLv = 5;
    state.wbFocusOpt = (state.wbTrack && ch[state.wbTrack]) ? ch[state.wbTrack][0] : 0;
    syncUrlHash();
    renderWorkbench(true);
    renderRoster();
    if (scroll) {
      const wb = document.getElementById('jetWorkbench');
      if (wb) wb.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function closeWorkbench() {
    if (window.Metalstorm3D) window.Metalstorm3D.unmount();
    state.selectedJetId = null;
    state.customChoices = null;
    state.isCustom = false;
    syncUrlHash();
    renderWorkbench(true);
    renderRoster();
  }

  /* ---------- Construcción de estructura base (una sola vez) ---------- */
  function buildShell() {
    if (initialized) return;
    initialized = true;
    const root = document.getElementById('buildsRoot');
    if (!root) return;

    root.innerHTML = `
      <div class="b-wrap">
        <!-- 1) Selector de Modo de Juego -->
        <section class="b-mode-bar">
          <div class="b-mode-head">
            <div>
              <div class="b-kicker">Herramienta táctica · Hangar completo (${DATA.aircraft.length} aviones)</div>
              <h2 class="b-h2">Configuraciones Óptimas y Tier List por Modo</h2>
            </div>
            <button type="button" class="b-sync-btn" id="bSyncRanked">${ico('crosshair', 'sm')} Sincronizar con Ranked en vivo</button>
          </div>

          <div class="b-mode-grid" id="bModeGrid">
            ${['OP', 'CME', 'SA'].map(mid => {
              const m = DATA.modes[mid];
              const shortSub = mid === 'OP'
                ? 'Supervivencia · Caza VIP · Bengalas'
                : mid === 'CME'
                  ? 'TTK rápido · Cañones · Dogfight'
                  : 'Velocidad rotadores · Combustible · Ancla B';
              return `
                <button type="button" class="b-mode-card" data-mode="${mid}">
                  <img class="bm-icon" src="${esc(m.icon)}" alt="">
                  <div>
                    <div class="bm-name">${esc(m.name)}</div>
                    <div class="bm-sub">${esc(shortSub)}</div>
                  </div>
                </button>`;
            }).join('')}
          </div>

          <div class="b-mode-brief" id="bModeBrief"></div>
        </section>

        <!-- 2) Workbench del Avión Seleccionado -->
        <section class="b-workbench" id="jetWorkbench" hidden></section>

        <!-- 3) Filtros de Estilo de Combate, Clase y Vista -->
        <section class="b-filters">
          <div class="b-filter-row" id="bStyleFilters">
            <span class="b-flabel">Tu estilo de combate:</span>
            <button type="button" class="b-pill active" data-style="all">Todos</button>
            ${['agresivo', 'velocidad', 'agilidad', 'defensivo', 'alcance'].map(sid => {
              const st = DATA.combatStyles.find(x => x.id === sid);
              return `<button type="button" class="b-pill" data-style="${sid}">${ico(STYLE_ICON_IDS[sid], 'sm')} ${esc(st.name)}</button>`;
            }).join('')}
          </div>

          <div class="b-filter-row" id="bRoleFilters">
            <span class="b-flabel">Clase:</span>
            <button type="button" class="b-pill active" data-role="all">Todas</button>
            ${['LGT', 'MED', 'HVY', 'INT', 'ATK'].map(rc => {
              const r = DATA.roles[rc];
              return `<button type="button" class="b-pill" data-role="${rc}">${esc(r.short)} (${rc})</button>`;
            }).join('')}
            <button type="button" class="b-pill hangar-pill" id="bOnlyOwnedBtn" style="margin-left:auto">${ico('bookmark', 'sm')} Mi Hangar (${ownedJets.size})</button>
          </div>

          <div class="b-filter-bottom">
            <div class="b-search-wrap">
              <span class="b-search-ico">${ico('search', 'sm')}</span>
              <input type="search" class="b-search" id="bSearchInput" placeholder="Buscar avión, hangar (H14), sigilo, delta…">
            </div>
            <div class="b-view-controls">
              <button type="button" class="b-pill active" id="bViewTier">${ico('tiers', 'sm')} Tier List</button>
              <button type="button" class="b-pill" id="bViewCatalog">${ico('grid', 'sm')} Catálogo</button>
              <select class="b-select" id="bSortSelect" aria-label="Ordenar aviones">
                <option value="tier">Orden: Tier del modo</option>
                <option value="hangar">Orden: Hangar (H20 → H1)</option>
                <option value="speed">Orden: Velocidad punta</option>
                <option value="hp">Orden: Vida base</option>
                <option value="turn">Orden: Índice de giro</option>
                <option value="acc">Orden: Aceleración</option>
              </select>
              <span class="b-count-badge" id="bCountBadge">46 aviones</span>
            </div>
          </div>
        </section>

        <!-- 4) Listado / Tier List de Aviones -->
        <section id="bRoster"></section>
      </div>
    `;

    // Listeners de Modo
    root.querySelectorAll('.b-mode-card').forEach(btn => {
      btn.addEventListener('click', () => {
        state.mode = btn.dataset.mode;
        state.wbStyle = 'optimo';
        if (state.selectedJetId) {
          const j = DATA.aircraft.find(a => a.id === state.selectedJetId);
          if (j) loadSavedIntoState(j);
        } else {
          state.customChoices = null;
          state.isCustom = false;
        }
        syncUrlHash();
        renderAll();
      });
    });

    // Botón sincronizar con Ranked en vivo
    const syncBtn = document.getElementById('bSyncRanked');
    if (syncBtn) {
      syncBtn.addEventListener('click', () => {
        const live = typeof window.getCurrentRankedModeKey === 'function'
          ? window.getCurrentRankedModeKey()
          : 'CME';
        state.mode = ['OP', 'CME', 'SA'].includes(live) ? live : 'CME';
        state.wbStyle = 'optimo';
        state.customChoices = null;
        state.isCustom = false;
        syncUrlHash();
        renderAll();
        showToast('Sincronizado con el modo Ranked actual: ' + DATA.modes[state.mode].name);
      });
    }

    // Filtros de Estilo de Combate
    root.querySelectorAll('#bStyleFilters .b-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        state.filterStyle = btn.dataset.style;
        root.querySelectorAll('#bStyleFilters .b-pill').forEach(b => b.classList.toggle('active', b === btn));
        renderRoster();
      });
    });

    // Filtros de Clase
    root.querySelectorAll('#bRoleFilters .b-pill[data-role]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.filterRole = btn.dataset.role;
        root.querySelectorAll('#bRoleFilters .b-pill[data-role]').forEach(b => b.classList.toggle('active', b === btn));
        renderRoster();
      });
    });

    // Filtro Mi Hangar
    const ownedBtn = document.getElementById('bOnlyOwnedBtn');
    if (ownedBtn) {
      ownedBtn.addEventListener('click', () => {
        state.onlyOwned = !state.onlyOwned;
        updateHangarPillCount();
        renderRoster();
      });
    }

    // Búsqueda
    const searchEl = document.getElementById('bSearchInput');
    if (searchEl) {
      searchEl.addEventListener('input', () => {
        state.search = searchEl.value.trim().toLowerCase();
        renderRoster();
      });
    }

    // Vista Tier vs Catálogo
    document.getElementById('bViewTier').addEventListener('click', () => {
      state.view = 'tier';
      document.getElementById('bViewTier').classList.add('active');
      document.getElementById('bViewCatalog').classList.remove('active');
      renderRoster();
    });
    document.getElementById('bViewCatalog').addEventListener('click', () => {
      state.view = 'catalog';
      document.getElementById('bViewCatalog').classList.add('active');
      document.getElementById('bViewTier').classList.remove('active');
      renderRoster();
    });

    // Ordenamiento
    document.getElementById('bSortSelect').addEventListener('change', e => {
      state.sort = e.target.value;
      renderRoster();
    });
  }

  function renderAll() {
    renderModeBar();
    renderWorkbench();
    renderRoster();
  }

  function renderModeBar() {
    const m = DATA.modes[state.mode];
    document.querySelectorAll('.b-mode-card').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === state.mode);
    });
    const brief = document.getElementById('bModeBrief');
    if (brief && m) {
      brief.innerHTML = `
        <p>${esc(m.summary)}</p>
        <div class="b-key-pills">
          ${m.keyStats.map(k => `<span class="b-key-pill">${esc(k)}</span>`).join('')}
        </div>
      `;
    }
  }

  /* ---------- Filtrado y ordenamiento del Roster ---------- */
  function getFilteredAircraft() {
    let list = DATA.aircraft.slice();
    if (state.onlyOwned) {
      list = list.filter(a => ownedJets.has(a.id));
    }
    if (state.filterStyle !== 'all') {
      list = list.filter(a => a.styles.includes(state.filterStyle));
    }
    if (state.filterRole !== 'all') {
      list = list.filter(a => a.role === state.filterRole);
    }
    if (state.search) {
      const q = state.search;
      list = list.filter(a => {
        const hay = [
          a.id, a.name, a.desig, a.display, a.archetype,
          'h' + a.hangar, 'hangar ' + a.hangar,
          DATA.roles[a.role].name,
          ...a.traitInfo.map(t => t.name),
          a.active ? a.active.name : '',
          a.passive ? a.passive.name : '',
        ].join(' ').toLowerCase();
        return hay.includes(q);
      });
    }

    list.sort((a, b) => {
      if (state.sort === 'hangar') return (b.hangar - a.hangar) || (tierVal(b.tiers[state.mode]) - tierVal(a.tiers[state.mode]));
      if (state.sort === 'speed') return (b.abKmh - a.abKmh) || (b.abAcc - a.abAcc);
      if (state.sort === 'hp') return (b.hp - a.hp) || (b.abKmh - a.abKmh);
      if (state.sort === 'turn') return (b.turn - a.turn) || (b.abKmh - a.abKmh);
      if (state.sort === 'acc') return (b.abAcc - a.abAcc) || (b.abKmh - a.abKmh);
      // Default 'tier'
      const td = tierVal(b.tiers[state.mode]) - tierVal(a.tiers[state.mode]);
      if (td !== 0) return td;
      return (b.hangar - a.hangar) || a.display.localeCompare(b.display);
    });
    return list;
  }

  function renderJetCard(a) {
    const role = DATA.roles[a.role];
    const t = a.tiers[state.mode];
    const tmeta = TIER_META[t] || TIER_META.B;
    const isSel = state.selectedJetId === a.id;
    const saBadge = state.mode === 'SA' && SA_ROLE_BADGE[a.saRole]
      ? `<span class="jc-sa-tag ${SA_ROLE_BADGE[a.saRole].cls}">${ico(SA_ROLE_BADGE[a.saRole].ico, 'xs')} ${esc(SA_ROLE_BADGE[a.saRole].text)}</span>`
      : '';
    const bestLabel = a.bestModes.includes(state.mode)
      ? `<span class="jc-best">${ico('star', 'xs')} Ideal en ${MODE_LABEL_SHORT[state.mode]}</span>`
      : `<span class="jc-hangar">Top en ${a.bestModes.join('/')}</span>`;

    const isOwned = ownedJets.has(a.id);
    const hasSaved = !!savedBuilds[savedKey(a.id, state.mode)];
    const modeBuild = a.builds[state.mode];
    const m1 = modeBuild && DATA.mods[modeBuild.mods[0]];
    const m2 = modeBuild && DATA.mods[modeBuild.mods[1]];
    const modsTip = (m1 && m2) ? `Equipamiento ${state.mode}: ${m1.name} + ${m2.name}` : '';

    return `
      <div class="jet-card${isSel ? ' selected' : ''}" role="button" tabindex="0" data-jet="${esc(a.id)}">
        <div class="jc-top">
          <div class="jc-badges">
            <span class="jc-role" style="color:${role.color}">${esc(role.short)}</span>
            <span class="jc-hangar">H${a.hangar}</span>
          </div>
          <span class="b-tier-badge ${tmeta.cls}">${esc(t)}</span>
        </div>
        <div class="jc-img-box">
          ${hasSaved ? `<span class="jc-saved-dot">${ico('save', 'xs')} Guardada</span>` : ''}
          <button type="button" class="jc-own-btn${isOwned ? ' owned' : ''}" data-own-jet="${esc(a.id)}" title="${isOwned ? 'Quitar de Mi Hangar' : 'Añadir a Mi Hangar'}" aria-label="${isOwned ? 'Quitar de Mi Hangar' : 'Añadir a Mi Hangar'}">
            ${ico('bookmark', 'sm')}
          </button>
          <img src="${esc(a.img)}" alt="${esc(a.display)}" loading="lazy">
          ${saBadge}
        </div>
        <div>
          <div class="jc-name">${esc(a.display)}</div>
          <div class="jc-arch">${esc(a.archetype)}</div>
        </div>
        <div class="jc-stats">
          <div class="jc-stat"><b>${a.hp}</b><span>Vida</span></div>
          <div class="jc-stat"><b>${a.abKmh}</b><span>km/h</span></div>
          <div class="jc-stat"><b>${a.turn}°</b><span>Giro</span></div>
          <div class="jc-stat"><b>${a.fuel}s</b><span>Comb.</span></div>
        </div>
        <div class="jc-foot">
          <div class="jc-mods-mini" title="${esc(modsTip)}">
            ${m1 ? `<img src="${esc(m1.img)}" alt="${esc(m1.name)}">` : ''}
            ${m2 ? `<img src="${esc(m2.img)}" alt="${esc(m2.name)}">` : ''}
          </div>
          <div class="jc-styles" title="Estilos recomendados: ${a.styles.map(s => STYLE_NAMES[s]).join(', ')}">
            ${a.styles.slice(0, 3).map(s => ico(STYLE_ICON_IDS[s] || 'star', 'sm')).join('')}
          </div>
          ${bestLabel}
        </div>
      </div>
    `;
  }

  function renderRoster() {
    const container = document.getElementById('bRoster');
    const countEl = document.getElementById('bCountBadge');
    if (!container) return;
    const list = getFilteredAircraft();
    if (countEl) countEl.textContent = list.length + (list.length === 1 ? ' avión' : ' aviones');

    if (!list.length) {
      container.innerHTML = state.onlyOwned && ownedJets.size === 0
        ? '<div class="b-empty">Tu Hangar personal está vacío. Toca el marcador en la esquina superior derecha de cualquier avión para añadirlo a <b>Mi Hangar</b>.</div>'
        : '<div class="b-empty">No hay aviones que coincidan con esos filtros. Prueba limpiar la búsqueda o cambiar la clase.</div>';
      return;
    }

    if (state.view === 'catalog') {
      container.innerHTML = `<div class="b-tier-group"><div class="b-jet-grid">${list.map(renderJetCard).join('')}</div></div>`;
    } else {
      const groups = TIER_ORDER.map(tier => {
        const items = list.filter(a => a.tiers[state.mode] === tier);
        if (!items.length) return '';
        const tm = TIER_META[tier];
        return `
          <div class="b-tier-group">
            <div class="b-tier-header">
              <div class="b-tier-title">
                <span class="b-tier-badge ${tm.cls}">${esc(tier)}</span>
                <div>
                  <div class="b-tier-desc">${esc(tm.label)} · ${esc(DATA.modes[state.mode].name)}</div>
                  <div class="b-tier-sub">${esc(tm.sub)}</div>
                </div>
              </div>
              <span class="b-count-badge">${items.length} ${items.length === 1 ? 'avión' : 'aviones'}</span>
            </div>
            <div class="b-jet-grid">
              ${items.map(renderJetCard).join('')}
            </div>
          </div>
        `;
      }).join('');
      container.innerHTML = `<div class="b-tier-list">${groups}</div>`;
    }

    container.querySelectorAll('.jc-own-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        toggleOwnedJet(btn.dataset.ownJet);
      });
    });

    container.querySelectorAll('.jet-card').forEach(card => {
      card.addEventListener('click', () => selectJet(card.dataset.jet, true));
      card.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectJet(card.dataset.jet, true);
        }
      });
    });
  }

  /* ---------- Cálculo de estadísticas en vivo desde las elecciones NVL 5-8 ---------- */
  function computeLiveDeltas(jet, choicesMap) {
    const totals = {}; // statLocKey -> sum of percentValue (e.g. +18.0)
    const extraChips = [];
    const byTrackStat = {}; // "trackType|label" -> { pct, goodPos, trackLabel }

    const MAIN_KEYS = new Set([
      'stat_max_hp',
      'stat_max_speed',
      'upgrade_stat_vehicle_spd',
      'stat_acceleration_ab',
      'stat_acceleration',
      'stat_simple_turn_rate',
      'stat_afterburner_fuel',
      'upgrade_stat_vehicle_fuel-regen',
    ]);

    for (const tr of jet.tracks) {
      const tpl = DATA.trackTemplates[tr.type];
      if (!tpl) continue;
      const picks = choicesMap[tr.type] || [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        const lv = String(5 + i);
        const opt = picks[i] ? 1 : 0;
        const node = tpl.levels[lv] && tpl.levels[lv][opt];
        if (!node) continue;
        for (const st of node.stats) {
          if (typeof st.pct !== 'number') continue;
          totals[st.key] = (totals[st.key] || 0) + st.pct;
          // Guardar chips de armas, aviónica y stats secundarios de fuselaje/motor
          const isSecondaryVehicle = (tr.type === 'fuselage' || tr.type === 'engines') && !MAIN_KEYS.has(st.key);
          if ((tr.type !== 'fuselage' && tr.type !== 'engines') || isSecondaryVehicle) {
            const k = tr.type + '|' + st.key;
            if (!byTrackStat[k]) {
              const prefix = tr.type === 'fuselage' ? 'Fuselaje'
                : tr.type === 'engines' ? 'Motor'
                : tr.type.startsWith('cannons') ? 'Cañón'
                : tr.type === 'missile-ar' ? 'AR'
                : tr.type === 'missile-sar' ? 'SAR'
                : tr.type === 'missile-ir' ? 'IR'
                : tr.type === 'missile-br' ? 'BR'
                : tr.type === 'rockets' ? 'Cohetes'
                : 'Aviónica';
              const goodPos = (st.pct >= 0) ? st.good : !st.good;
              byTrackStat[k] = { prefix, label: st.label, pct: 0, goodPos };
            }
            byTrackStat[k].pct += st.pct;
          }
        }
      }
    }

    // Construir chips resumidos para armas, aviónica y secundarios (positivos clave primero)
    Object.values(byTrackStat).forEach(item => {
      const p = Math.round(item.pct * 10) / 10;
      if (Math.abs(p) < 0.1) return;
      const isGood = item.goodPos ? p > 0 : p < 0;
      extraChips.push({
        text: `${item.prefix} · ${item.label}: ${p > 0 ? '+' : ''}${p}%`,
        good: isGood,
        mag: Math.abs(p),
      });
    });
    extraChips.sort((a, b) => (b.good - a.good) || (b.mag - a.mag));

    // Estadísticas principales del fuselaje + motores (claves exactas de upgrade-track.config)
    const hpPct = totals['stat_max_hp'] || 0;
    const totalSpdPct = totals['upgrade_stat_vehicle_spd'] || 0;
    const abSpdPct = (totals['stat_max_speed'] || 0) + totalSpdPct;
    const totalAccPct = totals['stat_acceleration'] || 0;
    const abAccPct = (totals['stat_acceleration_ab'] || 0) + totalAccPct;
    const turnPct = totals['stat_simple_turn_rate'] || 0;
    const fuelPct = totals['stat_afterburner_fuel'] || 0;
    const fuelRegPct = totals['upgrade_stat_vehicle_fuel-regen'] || 0;

    return {
      hp: { base: jet.hp, val: Math.round(jet.hp * (1 + hpPct / 100)), pct: hpPct, unit: 'HP', invert: false },
      abKmh: { base: jet.abKmh, val: Math.round(jet.abKmh * (1 + abSpdPct / 100)), pct: abSpdPct, unit: 'km/h', invert: false },
      abAcc: { base: jet.abAcc, val: +(jet.abAcc * (1 + abAccPct / 100)).toFixed(1), pct: abAccPct, unit: 'm/s²', invert: false },
      turn: { base: jet.turn, val: +(jet.turn * (1 + turnPct / 100)).toFixed(1), pct: turnPct, unit: '°/s', invert: false },
      fuel: { base: jet.fuel, val: +(jet.fuel * (1 + fuelPct / 100)).toFixed(1), pct: fuelPct, unit: 's', invert: false },
      fuelReg: { base: jet.fuelReg, val: +(jet.fuelReg * (1 + fuelRegPct / 100)).toFixed(1), pct: fuelRegPct, unit: 's', invert: true },
      chips: extraChips,
    };
  }

  function fmtDeltaBadge(pct, invert) {
    const r = Math.round(pct * 10) / 10;
    if (Math.abs(r) < 0.1) return '<span class="wb-delta neu">0%</span>';
    const good = invert ? r < 0 : r > 0;
    return `<span class="wb-delta ${good ? 'pos' : 'neg'}">${r > 0 ? '+' : ''}${r}%</span>`;
  }

  /* ---------- Dibuja líneas conectoras SVG entre los nodos NVL 1-8 ---------- */
  function drawTreeWires(gridEl, accentColor) {
    if (!gridEl) return;
    const svg = gridEl.querySelector('#msTreeWires');
    if (!svg) return;
    const rect = gridEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    svg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);

    const centerOf = (lv, opt) => {
      const el = gridEl.querySelector(`.ms-node[data-lv="${lv}"][data-opt="${opt}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left - rect.left + r.width / 2, y: r.top - rect.top + r.height / 2, picked: el.classList.contains('picked') };
    };

    const lines = [];
    const seg = (a, b, lit) => {
      if (!a || !b) return;
      lines.push(`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="${lit ? accentColor : 'rgba(148,163,184,.26)'}" stroke-width="${lit ? 2.4 : 1.5}" stroke-linecap="round" opacity="${lit ? 0.92 : 0.7}"/>`);
    };

    // Línea base NVL 1 -> 2 -> 3 -> 4
    for (let lv = 1; lv < 4; lv++) {
      seg(centerOf(lv, 0), centerOf(lv + 1, 0), true);
    }

    // Ramificación desde NVL 4 hacia NVL 5 Arriba (0) y Abajo (1)
    const n4 = centerOf(4, 0);
    const n5u = centerOf(5, 0);
    const n5d = centerOf(5, 1);
    if (n4 && n5u && n5d) {
      const midX = (n4.x + n5u.x) / 2;
      const drawFork = (target) => {
        const lit = target.picked;
        lines.push(`<path d="M ${n4.x.toFixed(1)} ${n4.y.toFixed(1)} L ${midX.toFixed(1)} ${n4.y.toFixed(1)} L ${midX.toFixed(1)} ${target.y.toFixed(1)} L ${target.x.toFixed(1)} ${target.y.toFixed(1)}" fill="none" stroke="${lit ? accentColor : 'rgba(148,163,184,.26)'}" stroke-width="${lit ? 2.4 : 1.5}" stroke-linejoin="round" opacity="${lit ? 0.92 : 0.7}"/>`);
      };
      drawFork(n5d);
      drawFork(n5u);
    }

    // Conexiones horizontales y diagonales suaves NVL 5 -> 6 -> 7 -> 8
    for (let lv = 5; lv < 8; lv++) {
      const u1 = centerOf(lv, 0), d1 = centerOf(lv, 1);
      const u2 = centerOf(lv + 1, 0), d2 = centerOf(lv + 1, 1);
      // Líneas base tenues en ambas filas
      seg(u1, u2, false);
      seg(d1, d2, false);
      // Trazo brillante conectando el nodo elegido de lv con el elegido de lv+1
      const from = (u1 && u1.picked) ? u1 : d1;
      const to = (u2 && u2.picked) ? u2 : d2;
      if (from && to) {
        if (Math.abs(from.y - to.y) < 2) {
          seg(from, to, true);
        } else {
          const mx = (from.x + to.x) / 2;
          lines.push(`<path d="M ${from.x.toFixed(1)} ${from.y.toFixed(1)} L ${mx.toFixed(1)} ${from.y.toFixed(1)} L ${mx.toFixed(1)} ${to.y.toFixed(1)} L ${to.x.toFixed(1)} ${to.y.toFixed(1)}" fill="none" stroke="${accentColor}" stroke-width="2.4" stroke-linejoin="round" opacity="0.92"/>`);
        }
      }
    }

    svg.innerHTML = lines.join('');
  }

  function copyBuildSummary(jet) {
    const buildObj = getActiveBuildObj(jet);
    const choicesMap = getCurrentChoices(jet);
    const mod1 = DATA.mods[buildObj.mods[0]];
    const mod2 = DATA.mods[buildObj.mods[1]];
    const modAlt = DATA.mods[buildObj.altMod];
    const styleTitle = state.isCustom
      ? 'Personalizada'
      : (DATA.combatStyles.find(x => x.id === state.wbStyle)?.name || 'Óptima');
    const lines = [
      `[BUILD] ${jet.display} — ${DATA.modes[state.mode].name} (Tier ${jet.tiers[state.mode]}) · ${styleTitle}`,
      '',
    ];
    for (const tr of jet.tracks) {
      const tpl = DATA.trackTemplates[tr.type];
      const picks = choicesMap[tr.type] || [0, 0, 0, 0];
      const seq = picks.map((p, idx) => `NVL${5 + idx}: ${p === 0 ? 'Arriba' : 'Abajo'}`).join(' | ');
      lines.push(`- ${tpl.label}: ${seq}`);
    }
    lines.push('');
    lines.push(`[MODS NV.5] ${mod1 ? mod1.name : ''} + ${mod2 ? mod2.name : ''}${modAlt ? ' (Alt: ' + modAlt.name + ')' : ''}`);
    lines.push(`[ENLACE] ${location.origin + location.pathname}#builds/${jet.id}/${state.mode}`);
    navigator.clipboard?.writeText(lines.join('\n'))
      .then(() => showToast('Build de ' + jet.display + ' copiada al portapapeles'))
      .catch(() => showToast('No se pudo copiar automáticamente'));
  }

  /* ---------- Actualizadores rápidos dentro de la pestaña MEJORAS 3D ---------- */
  function updateMejorasInspector(jet) {
    const tr = jet.tracks.find(t => t.type === state.wbTrack) || jet.tracks[0];
    if (!tr) return;
    const tpl = DATA.trackTemplates[tr.type];
    const choicesMap = getCurrentChoices(jet);
    const picks = choicesMap[tr.type] || [0, 0, 0, 0];
    const lv = Math.max(1, Math.min(8, state.wbFocusLv || 5));
    const opt = lv <= 4 ? 0 : (state.wbFocusOpt ? 1 : 0);
    const node = tpl.levels[String(lv)] && tpl.levels[String(lv)][opt];
    if (!node) return;

    const hudTr = document.getElementById('ms3dHudTr');
    if (hudTr) {
      const pathTag = lv <= 4
        ? `NVL. ${lv} · MEJORA BASE`
        : `NVL. ${lv} · ${opt === 0 ? tpl.pathA.toUpperCase() + ' (ARRIBA)' : tpl.pathB.toUpperCase() + ' (ABAJO)'}`;
      const isPicked = lv <= 4 || picks[lv - 5] === opt;
      const statsHtml = node.stats.map(st => {
        const valStr = typeof st.pct === 'number'
          ? `${st.pct > 0 ? '+' : ''}${st.pct}%`
          : `${st.flat > 0 ? '+' : ''}${st.flat}`;
        const iconHtml = st.icon ? `<img src="${esc(st.icon)}" alt="">` : '';
        return `
          <div class="ms3d-stat-line">
            <span>${esc(st.label)}</span>
            <b class="${st.good ? 'good' : 'bad'}">${valStr}</b>
            ${iconHtml}
          </div>`;
      }).join('');

      const actionHtml = lv <= 4
        ? `<span class="ms3d-status-pill base">${ico('check', 'xs')} Incluida en nivel base</span>`
        : (isPicked
            ? `<span class="ms3d-status-pill on">${ico('check', 'xs')} Activa en esta build</span>`
            : `<button type="button" class="ms3d-pick-btn" id="ms3dPickBtn">Activar esta mejora</button>`);

      hudTr.innerHTML = `
        <div class="ms3d-node-kicker">${esc(pathTag)}</div>
        <div class="ms3d-node-title">${esc(node.name)}</div>
        <div class="ms3d-node-stats">${statsHtml}</div>
        <div class="ms3d-node-action">${actionHtml}</div>
      `;

      const pickBtn = document.getElementById('ms3dPickBtn');
      if (pickBtn) {
        pickBtn.addEventListener('click', () => {
          applyNodeChoice(jet, tr.type, lv - 5, opt);
        });
      }
    }

    // Marcar borde blanco enfocado en el árbol
    const treeEl = document.getElementById('msTreeGrid');
    if (treeEl) {
      treeEl.querySelectorAll('.ms-node').forEach(btn => {
        const match = Number(btn.dataset.lv) === lv && Number(btn.dataset.opt) === opt;
        btn.classList.toggle('focused', match);
      });
    }

    // Enfocar cámara 3D + pin HUD al componente
    if (window.Metalstorm3D) {
      window.Metalstorm3D.focusLocator(node.locator, node.locatorLabel);
    }
  }

  function applyNodeChoice(jet, trType, lvIdx, opt) {
    if (!state.customChoices) {
      state.customChoices = JSON.parse(JSON.stringify(getActiveBuildObj(jet).choices));
    }
    state.customChoices[trType][lvIdx] = opt;
    state.isCustom = true;
    state.wbFocusLv = 5 + lvIdx;
    state.wbFocusOpt = opt;
    updateMejorasTrackUI(jet, false);
  }

  function updateMejorasTrackUI(jet, reload3d = true) {
    const tr = jet.tracks.find(t => t.type === state.wbTrack) || jet.tracks[0];
    if (!tr) return;
    const tpl = DATA.trackTemplates[tr.type];
    const buildObj = getActiveBuildObj(jet);
    const recChoices = buildObj.choices[tr.type] || [0, 0, 0, 0];
    const choicesMap = getCurrentChoices(jet);
    const picks = choicesMap[tr.type] || [0, 0, 0, 0];
    const live = computeLiveDeltas(jet, choicesMap);

    // Actualizar color accent del escenario y del dock
    const shell = document.getElementById('ms3dShell');
    if (shell) shell.style.setProperty('--tc', tpl.color);

    // Top-left track title & subtitle
    const tlTag = document.getElementById('ms3dTrackTag');
    const tlSub = document.getElementById('ms3dTrackSub');
    if (tlTag) tlTag.textContent = tpl.label;
    if (tlSub) tlSub.textContent = tr.subName || jet.display;

    // Motivo táctico de esta rama
    const reasonEl = document.getElementById('ms3dReason');
    if (reasonEl) {
      const rTxt = (buildObj.reasons && buildObj.reasons[tr.type]) || '';
      reasonEl.textContent = rTxt;
      reasonEl.hidden = !rTxt;
    }

    // Mostrar/ocultar botones Guardar y Restaurar
    const saveEl = document.getElementById('ms3dSaveBtn');
    const rstEl = document.getElementById('ms3dResetBtn');
    if (saveEl) saveEl.hidden = !state.isCustom;
    if (rstEl) rstEl.hidden = !state.isCustom;

    // Sincronizar selector de estilo
    const stySel = document.getElementById('ms3dStyleSel');
    if (stySel) stySel.value = state.wbStyle;

    // Resaltar pestaña de sistema activa
    document.querySelectorAll('.ms-sys-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.sysTrack === tr.type);
    });

    // Construir árbol horizontal de iconos NVL. 1 -> NVL. 8
    const treeEl = document.getElementById('msTreeGrid');
    if (treeEl) {
      const nodeBtn = (lv, opt, gridCol, gridRow) => {
        const node = tpl.levels[String(lv)] && tpl.levels[String(lv)][opt];
        if (!node) return '';
        const isBase = lv <= 4;
        const isPicked = isBase || picks[lv - 5] === opt;
        const isFocused = state.wbFocusLv === lv && state.wbFocusOpt === opt;
        const isRec = !isBase && recChoices[lv - 5] === opt;
        const rowStyle = isBase ? 'grid-row: 2 / span 2' : `grid-row: ${gridRow}`;
        const pip = (isRec && !isPicked) ? '<span class="rec-pip" title="Opción recomendada para este modo"></span>' : '';
        return `
          <button type="button" class="ms-node${isPicked ? ' picked' : ''}${isFocused ? ' focused' : ''}"
            style="grid-column:${gridCol};${rowStyle}"
            data-lv="${lv}" data-opt="${opt}"
            title="NVL ${lv}: ${esc(node.name)}">
            ${node.icon ? `<img src="${esc(node.icon)}" alt="${esc(node.name)}">` : ''}
            ${pip}
          </button>`;
      };

      treeEl.innerHTML = `
        <svg class="ms-tree-wires" id="msTreeWires" aria-hidden="true"></svg>
        <div style="grid-column:1;grid-row:1"></div>
        ${[1, 2, 3, 4, 5, 6, 7, 8].map((lv, i) => `<div class="ms-lv-hdr" style="grid-column:${i + 2};grid-row:1">NVL. ${lv}</div>`).join('')}

        <div class="ms-path-box up" style="grid-column:1;grid-row:2">${esc(tpl.pathA)}</div>
        <div class="ms-path-box dn" style="grid-column:1;grid-row:3">${esc(tpl.pathB)}</div>

        ${[1, 2, 3, 4].map(lv => nodeBtn(lv, 0, lv + 1, 2)).join('')}
        ${[5, 6, 7, 8].map(lv => nodeBtn(lv, 0, lv + 1, 2) + nodeBtn(lv, 1, lv + 1, 3)).join('')}
      `;

      // Bind hover (preview en HUD) + click (selecciona y enfoca)
      treeEl.querySelectorAll('.ms-node').forEach(btn => {
        const lv = Number(btn.dataset.lv);
        const opt = Number(btn.dataset.opt);
        btn.addEventListener('mouseenter', () => {
          state.wbFocusLv = lv;
          state.wbFocusOpt = opt;
          updateMejorasInspector(jet);
        });
        btn.addEventListener('click', () => {
          state.wbFocusLv = lv;
          state.wbFocusOpt = opt;
          if (lv >= 5) {
            applyNodeChoice(jet, tr.type, lv - 5, opt);
          } else {
            updateMejorasInspector(jet);
          }
        });
      });

      requestAnimationFrame(() => drawTreeWires(treeEl, tpl.color));
    }

    // Mini barra compacta de estadísticas clave debajo del árbol
    const miniEl = document.getElementById('msMiniStats');
    if (miniEl) {
      miniEl.innerHTML = `
        <div class="ms-mini-stat-list">
          <span class="ms-mini-stat"><span>Vida</span> ${live.hp.val} ${fmtDeltaBadge(live.hp.pct, false)}</span>
          <span class="ms-mini-stat"><span>Vel.</span> ${live.abKmh.val} ${fmtDeltaBadge(live.abKmh.pct, false)}</span>
          <span class="ms-mini-stat"><span>Acel.</span> ${live.abAcc.val} ${fmtDeltaBadge(live.abAcc.pct, false)}</span>
          <span class="ms-mini-stat"><span>Giro</span> ${live.turn.val}° ${fmtDeltaBadge(live.turn.pct, false)}</span>
          <span class="ms-mini-stat"><span>Comb.</span> ${live.fuel.val}s ${fmtDeltaBadge(live.fuel.pct, false)}</span>
        </div>
        <span class="wb-tree-hint">Pasa el cursor o haz clic en cada icono · Punto dorado = recomendada</span>
      `;
    }

    // Actualizar modo pills en cabecera
    document.querySelectorAll('.wb-mpill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.wbMode === state.mode);
    });

    // Actualizar inspector HUD y escena Three.js
    const focusLv = Math.max(1, Math.min(8, state.wbFocusLv || 5));
    const focusOpt = focusLv <= 4 ? 0 : (state.wbFocusOpt ? 1 : 0);
    const focusNode = tpl.levels[String(focusLv)] && tpl.levels[String(focusLv)][focusOpt];

    updateMejorasInspector(jet);
    if (reload3d && window.Metalstorm3D && tpl.model) {
      window.Metalstorm3D.setTrack(
        tpl.model,
        tpl.color,
        focusNode ? focusNode.locator : 'default',
        focusNode ? focusNode.locatorLabel : tpl.label.toUpperCase()
      );
    }
  }

  /* ---------- Renderizado del Workbench en 3 subpestañas limpias ---------- */
  function renderWorkbench(forceRebuild = false) {
    const wb = document.getElementById('jetWorkbench');
    if (!wb) return;
    if (!state.selectedJetId) {
      if (window.Metalstorm3D) window.Metalstorm3D.unmount();
      wb.hidden = true;
      wb.innerHTML = '';
      return;
    }
    const jet = DATA.aircraft.find(a => a.id === state.selectedJetId);
    if (!jet) {
      wb.hidden = true;
      return;
    }
    wb.hidden = false;

    const activeTrackType = state.wbTrack && jet.tracks.some(t => t.type === state.wbTrack)
      ? state.wbTrack
      : (jet.tracks[0] ? jet.tracks[0].type : null);
    state.wbTrack = activeTrackType;

    // Fast-path sin destruir el canvas Three.js cuando ya estamos en MEJORAS del mismo avión
    if (!forceRebuild && state.wbTab === 'mejoras' && wb.dataset.renderedJet === jet.id && wb.dataset.renderedTab === 'mejoras' && document.getElementById('ms3dCanvas')) {
      updateMejorasTrackUI(jet, true);
      return;
    }

    if (state.wbTab !== 'mejoras' && window.Metalstorm3D) {
      window.Metalstorm3D.unmount();
    }

    wb.dataset.renderedJet = jet.id;
    wb.dataset.renderedTab = state.wbTab;

    const role = DATA.roles[jet.role];
    const buildObj = getActiveBuildObj(jet);
    const choicesMap = getCurrentChoices(jet);
    const live = computeLiveDeltas(jet, choicesMap);

    // Cabecera común ultra-limpia estilo Metalstorm (Volver + Nombre + 3 subpestañas + Modos + Acciones)
    const navHtml = `
      <div class="wb-nav-row">
        <div class="wb-jet-crumb">
          <button type="button" class="wb-back" id="wbCloseBtn">${ico('back', 'sm')} Tier List</button>
          <span class="wb-crumb-title">${esc(jet.display)}</span>
          <span class="jc-role" style="color:${role.color}">${esc(role.short)}</span>
          <span class="jc-hangar">H${jet.hangar}</span>
        </div>

        <div class="wb-subtabs" role="tablist" aria-label="Vistas del avión">
          <button type="button" class="wb-subtab${state.wbTab === 'general' ? ' active' : ''}" data-wb-tab="general">Vista General</button>
          <button type="button" class="wb-subtab${state.wbTab === 'mejoras' ? ' active' : ''}" data-wb-tab="mejoras">Mejoras 3D</button>
          <button type="button" class="wb-subtab${state.wbTab === 'equipamiento' ? ' active' : ''}" data-wb-tab="equipamiento">Equipamiento</button>
        </div>

        <div class="wb-actions">
          <div class="wb-mode-strip">
            ${['OP', 'CME', 'SA'].map(mid => {
              const t = jet.tiers[mid];
              const tm = TIER_META[t] || TIER_META.B;
              return `<button type="button" class="wb-mpill${state.mode === mid ? ' active' : ''}" data-wb-mode="${mid}">${mid} <span class="b-tier-badge ${tm.cls}">${esc(t)}</span></button>`;
            }).join('')}
          </div>
          <button type="button" class="wb-btn brief-cta" id="wbBriefBtn" title="Ver informe táctico detallado de esta build">${ico('doc', 'sm')} Informe Táctico</button>
          <button type="button" class="wb-btn${ownedJets.has(jet.id) ? ' owned' : ''}" id="wbOwnBtn" title="Gestionar en Mi Hangar">${ico('bookmark', 'sm')}</button>
          <button type="button" class="wb-btn" id="wbCopyLinkBtn" title="Copiar enlace directo">${ico('link', 'sm')}</button>
          <button type="button" class="wb-btn primary" id="wbCopyTextBtn">${ico('copy', 'sm')} Copiar</button>
        </div>
      </div>
    `;

    let bodyHtml = '';

    if (state.wbTab === 'mejoras') {
      const tr = jet.tracks.find(t => t.type === activeTrackType) || jet.tracks[0];
      const tpl = DATA.trackTemplates[tr.type];
      bodyHtml = `
        <div class="ms3d-shell" id="ms3dShell" style="--tc:${tpl.color}">
          <div class="ms3d-stage">
            <div class="ms3d-canvas" id="ms3dCanvas"></div>

            <!-- Línea y punto guía proyectados desde el componente 3D -->
            <svg class="ms3d-svg-overlay" aria-hidden="true">
              <line id="ms3dLeaderLine" x1="0" y1="0" x2="0" y2="0" stroke="rgba(255,255,255,.55)" stroke-width="1.2"/>
              <circle id="ms3dPinDot" cx="-20" cy="-20" r="4" fill="#fff" stroke="rgba(8,14,22,.85)" stroke-width="2"/>
            </svg>
            <div class="ms3d-pin" id="ms3dPin" hidden><span></span></div>

            <!-- HUD Superior Izquierdo -->
            <div class="ms3d-hud-tl">
              <div class="ms3d-track-tag" id="ms3dTrackTag">${esc(tpl.label)}</div>
              <div class="ms3d-track-sub" id="ms3dTrackSub">${esc(tr.subName || jet.display)}</div>
              <div class="ms3d-controls-row">
                <select class="ms3d-mini-sel" id="ms3dStyleSel" aria-label="Perfil de combate">
                  ${DATA.combatStyles.map(cs => `<option value="${cs.id}"${state.wbStyle === cs.id ? ' selected' : ''}>Perfil: ${esc(cs.name)}</option>`).join('')}
                </select>
                <button type="button" class="ms3d-mini-btn${state.wbWireframe ? ' active' : ''}" id="ms3dWireBtn" title="Alternar vista de malla CAD">CAD</button>
                <button type="button" class="ms3d-mini-btn" id="ms3dBriefBtn" style="border-color:rgba(255,191,41,.5);color:#fde68a">${ico('doc', 'xs')} ¿Por qué esta build?</button>
                <button type="button" class="ms3d-mini-btn" id="ms3dSaveBtn" ${state.isCustom ? '' : 'hidden'}>${ico('save', 'xs')} Guardar</button>
                <button type="button" class="ms3d-mini-btn" id="ms3dResetBtn" ${state.isCustom ? '' : 'hidden'}>${ico('reset', 'xs')} Óptima</button>
              </div>
            </div>

            <!-- HUD Superior Derecho: Inspector de 1 solo nodo -->
            <div class="ms3d-hud-tr" id="ms3dHudTr"></div>

            <!-- HUD Inferior: Nota corta de esta rama + pista 3D -->
            <div class="ms3d-hud-bl">
              <div class="ms3d-reason-bar" id="ms3dReason"></div>
              <span class="ms3d-drag-hint">Arrastra para rotar 3D · Rueda zoom</span>
            </div>
          </div>

          <!-- Dock Inferior estilo Metalstorm: Pestañas + Árbol Horizontal NVL. 1 -> 8 -->
          <div class="ms3d-dock">
            <div class="ms-sys-tabs" role="tablist" aria-label="Sistemas de mejora">
              ${jet.tracks.map(t => {
                const tt = DATA.trackTemplates[t.type];
                const shortName = t.type.startsWith('cannons') ? 'Cañones'
                  : t.type === 'missile-ar' ? 'Misil AR'
                  : t.type === 'missile-sar' ? 'Misil SAR'
                  : t.type === 'missile-ir' ? 'Misil IR'
                  : t.type === 'missile-br' ? 'Misil BR'
                  : tt.label;
                return `
                  <button type="button" class="ms-sys-tab${t.type === activeTrackType ? ' active' : ''}" data-sys-track="${esc(t.type)}" style="--tc:${tt.color}">
                    <span class="sys-dot"></span>
                    <span>${esc(shortName)}</span>
                  </button>`;
              }).join('')}
            </div>

            <div class="ms-tree-scroll">
              <div class="ms-tree-grid" id="msTreeGrid"></div>
            </div>

            <div class="ms-mini-stats" id="msMiniStats"></div>
          </div>
        </div>
      `;
    } else if (state.wbTab === 'general') {
      const saNote = state.mode === 'SA' && SA_ROLE_BADGE[jet.saRole]
        ? ` <span class="jc-sa-tag ${SA_ROLE_BADGE[jet.saRole].cls}" style="position:static;margin-left:6px;vertical-align:middle">${ico(SA_ROLE_BADGE[jet.saRole].ico, 'xs')} ${esc(SA_ROLE_BADGE[jet.saRole].text)}</span>`
        : '';

      const pb = buildObj.playbook || null;
      const playbookHtml = pb ? `
        <div class="wb-playbook">
          <div class="wb-pb-card" style="--pbc:#a78bfa">
            <div class="wb-pb-head">${ico('turn', 'sm')} Dogfight y espalda</div>
            <p>${esc(pb.dogfight)}</p>
          </div>
          <div class="wb-pb-card" style="--pbc:#f87171">
            <div class="wb-pb-head">${ico('burst', 'sm')} Choque frontal</div>
            <p>${esc(pb.headon)}</p>
          </div>
          <div class="wb-pb-card" style="--pbc:#38bdf8">
            <div class="wb-pb-head">${ico('crosshair', 'sm')} Mapas cerrados vs abiertos</div>
            <p>${esc(pb.maps)}</p>
          </div>
        </div>
      ` : '';

      bodyHtml = `
        <div class="wb-hero">
          <div class="wb-visual">
            <div class="wb-visual-top">
              <span class="jc-role" style="color:${role.color}">${esc(role.name)}</span>
              <span class="jc-hangar">Hangar ${jet.hangar}</span>
            </div>
            <img src="${esc(jet.img)}" alt="${esc(jet.display)}">
            <div class="wb-traits">
              ${jet.traitInfo.length
                ? jet.traitInfo.map(t => `<span class="wb-trait" title="${esc(t.desc)}">${ico('diamond', 'xs')} ${esc(t.name)}</span>`).join('')
                : '<span class="jc-hangar">Sin rasgos especiales</span>'}
            </div>
          </div>

          <div class="wb-info">
            <div class="wb-title-row">
              <h3>${esc(jet.display)}</h3>
              <span class="wb-arch">${esc(jet.archetype)}${saNote}</span>
            </div>

            <div class="wb-tier-matrix">
              ${['OP', 'CME', 'SA'].map(mid => {
                const t = jet.tiers[mid];
                const tm = TIER_META[t] || TIER_META.B;
                const isBest = jet.bestModes.includes(mid);
                return `
                  <button type="button" class="wb-tm-btn${state.mode === mid ? ' active' : ''}" data-wb-mode="${mid}">
                    <div class="wb-tm-left">
                      <img src="${esc(DATA.modes[mid].icon)}" alt="">
                      <div>
                        <div class="wb-tm-label">${esc(DATA.modes[mid].short)}</div>
                        <div class="wb-tm-best">${isBest ? ico('star', 'xs') + ' Mejor modo' : DATA.modes[mid].name.split(' ')[0]}</div>
                      </div>
                    </div>
                    <span class="b-tier-badge ${tm.cls}">${esc(t)}</span>
                  </button>`;
              }).join('')}
            </div>

            <div class="wb-note-box">
              <strong>Análisis en ${esc(DATA.modes[state.mode].name)} (Tier ${esc(jet.tiers[state.mode])}):</strong>
              ${esc(jet.notes[state.mode])}
            </div>

            <div class="wb-quick-routes">
              ${jet.tracks.map(tr => {
                const tpl = DATA.trackTemplates[tr.type];
                const picks = choicesMap[tr.type] || [0, 0, 0, 0];
                return `
                  <button type="button" class="wb-qr-btn" data-jump-track="${esc(tr.type)}" style="--tc:${tpl.color}">
                    <strong style="font-size:12px">${esc(tpl.label)}</strong>
                    <div class="wtt-arrows">
                      ${picks.map(p => `<span class="wtt-dot ${p === 0 ? 'up' : 'dn'}">${ico(p === 0 ? 'up' : 'down', 'xs')}</span>`).join('')}
                    </div>
                    <small>Abrir en 3D</small>
                  </button>`;
              }).join('')}
            </div>
          </div>
        </div>

        ${playbookHtml}

        <div class="wb-stats-panel">
          <div class="wb-stat-card">
            <span class="wb-stat-label">Vida base → Build</span>
            <div class="wb-stat-val">${live.hp.val} ${fmtDeltaBadge(live.hp.pct, false)}</div>
            <span class="wb-stat-base">Base: ${live.hp.base} HP</span>
          </div>
          <div class="wb-stat-card">
            <span class="wb-stat-label">Vel. Punta Quemador</span>
            <div class="wb-stat-val">${live.abKmh.val} ${fmtDeltaBadge(live.abKmh.pct, false)}</div>
            <span class="wb-stat-base">Base: ${live.abKmh.base} km/h</span>
          </div>
          <div class="wb-stat-card">
            <span class="wb-stat-label">Acel. Quemador</span>
            <div class="wb-stat-val">${live.abAcc.val} ${fmtDeltaBadge(live.abAcc.pct, false)}</div>
            <span class="wb-stat-base">Base: ${live.abAcc.base} m/s²</span>
          </div>
          <div class="wb-stat-card">
            <span class="wb-stat-label">Índice de Giro</span>
            <div class="wb-stat-val">${live.turn.val}° ${fmtDeltaBadge(live.turn.pct, false)}</div>
            <span class="wb-stat-base">Base: ${live.turn.base}°/s</span>
          </div>
          <div class="wb-stat-card">
            <span class="wb-stat-label">Combustible</span>
            <div class="wb-stat-val">${live.fuel.val}s ${fmtDeltaBadge(live.fuel.pct, false)}</div>
            <span class="wb-stat-base">Base: ${live.fuel.base} s</span>
          </div>
          <div class="wb-stat-card">
            <span class="wb-stat-label">Reg. Combustible</span>
            <div class="wb-stat-val">${live.fuelReg.val}s ${fmtDeltaBadge(live.fuelReg.pct, true)}</div>
            <span class="wb-stat-base">Base: ${live.fuelReg.base} s</span>
          </div>
        </div>
      `;
    } else {
      // EQUIPAMIENTO (Mods Nv. 5 con fundamentación específica + Estrategia Pro + Habilidades)
      const mod1 = DATA.mods[buildObj.mods[0]];
      const mod2 = DATA.mods[buildObj.mods[1]];
      const modAlt = DATA.mods[buildObj.altMod];
      const modReasons = buildObj.modReasons || [];
      const pb = buildObj.playbook || null;
      const renderModCard = (mod, slotLabel, whyText, isAlt = false) => {
        if (!mod) return '';
        return `
          <div class="wb-mod-card${isAlt ? ' alt' : ''}">
            <img src="${esc(mod.img)}" alt="${esc(mod.name)}">
            <div class="wb-mod-meta">
              <div class="wb-mod-title">
                <span class="wb-mod-slot">${esc(slotLabel)}</span>
                <span>${esc(mod.name)}</span>
              </div>
              <div class="wb-mod-short">${esc(mod.short)}</div>
              <div class="wb-mod-desc">${esc(whyText || mod.desc)}</div>
            </div>
          </div>`;
      };
      const weaponsHtml = jet.weapons.map(w => {
        if (w.kind === 'gun') {
          return `<div class="wb-weapon-row"><strong>${w.count > 1 ? w.count + '× ' : ''}${esc(w.name)} <span style="color:var(--muted);font-weight:600">(${esc(w.cat)})</span></strong><span class="wb-weapon-stats">${w.dps} DPS base · Retícula ${w.rangeM} m</span></div>`;
        }
        if (w.kind === 'rocket') {
          return `<div class="wb-weapon-row"><strong>${w.count}× ${esc(w.name)}</strong><span class="wb-weapon-stats">Daño ${w.dmg} · Cohetes</span></div>`;
        }
        return `<div class="wb-weapon-row"><strong>${w.count}× ${esc(w.name)}</strong><span class="wb-weapon-stats">Daño ${w.dmg} · ${w.rangeKm} km · Fij. ${w.lock}s · Giro ${w.turn}°/s</span></div>`;
      }).join('');

      bodyHtml = `
        <div class="wb-bottom-grid">
          <div class="wb-panel">
            <h4>Equipamiento Pro · ${esc(DATA.modes[state.mode].name)} (Mods Nv. 5)</h4>
            ${renderModCard(mod1, 'Ranura 1', modReasons[0])}
            ${renderModCard(mod2, 'Ranura 2', modReasons[1])}
            ${renderModCard(modAlt, 'Alt. según mapa', modReasons[2], true)}
          </div>
          <div class="wb-panel">
            <h4>Habilidades y Armamento</h4>
            ${jet.active ? `<div class="wb-ab-card"><div class="wb-ab-head"><span class="wb-ab-tag act">Activa</span><span class="wb-ab-name">${esc(jet.active.name)}</span></div><p class="wb-ab-desc">${esc(jet.active.desc)}</p></div>` : ''}
            ${jet.passive ? `<div class="wb-ab-card"><div class="wb-ab-head"><span class="wb-ab-tag pas">Pasiva</span><span class="wb-ab-name">${esc(jet.passive.name)}</span></div><p class="wb-ab-desc">${esc(jet.passive.desc)}</p></div>` : ''}
            <div class="wb-weapons">${weaponsHtml}</div>
          </div>
        </div>
        ${pb ? `
          <div class="wb-playbook">
            <div class="wb-pb-card" style="--pbc:#a78bfa">
              <div class="wb-pb-head">${ico('turn', 'sm')} Dogfight y espalda</div>
              <p>${esc(pb.dogfight)}</p>
            </div>
            <div class="wb-pb-card" style="--pbc:#f87171">
              <div class="wb-pb-head">${ico('burst', 'sm')} Choque frontal</div>
              <p>${esc(pb.headon)}</p>
            </div>
            <div class="wb-pb-card" style="--pbc:#38bdf8">
              <div class="wb-pb-head">${ico('crosshair', 'sm')} Mapas cerrados vs abiertos</div>
              <p>${esc(pb.maps)}</p>
            </div>
          </div>
        ` : ''}
      `;
    }

    wb.innerHTML = navHtml + bodyHtml;

    // Eventos comunes de cabecera
    document.getElementById('wbCloseBtn').addEventListener('click', closeWorkbench);

    wb.querySelectorAll('.wb-subtab').forEach(btn => {
      btn.addEventListener('click', () => {
        state.wbTab = btn.dataset.wbTab;
        renderWorkbench(true);
      });
    });

    wb.querySelectorAll('[data-wb-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.mode = btn.dataset.wbMode;
        state.wbStyle = 'optimo';
        loadSavedIntoState(jet);
        syncUrlHash();
        renderAll();
      });
    });

    document.getElementById('wbBriefBtn')?.addEventListener('click', () => openBriefModal());

    document.getElementById('wbOwnBtn').addEventListener('click', () => {
      toggleOwnedJet(jet.id);
      showToast(ownedJets.has(jet.id) ? jet.display + ' añadido a Mi Hangar' : jet.display + ' quitado de Mi Hangar');
    });

    document.getElementById('wbCopyLinkBtn').addEventListener('click', () => {
      const url = location.origin + location.pathname + `#builds/${jet.id}/${state.mode}`;
      navigator.clipboard?.writeText(url)
        .then(() => showToast('Enlace de ' + jet.display + ' copiado'))
        .catch(() => showToast(url));
    });

    document.getElementById('wbCopyTextBtn').addEventListener('click', () => copyBuildSummary(jet));

    // Eventos específicos según subpestaña
    if (state.wbTab === 'mejoras') {
      const canvasHost = document.getElementById('ms3dCanvas');
      if (canvasHost && window.Metalstorm3D) {
        window.Metalstorm3D.mount(canvasHost);
        window.Metalstorm3D.setWireframe(state.wbWireframe);
      }

      wb.querySelectorAll('.ms-sys-tab').forEach(btn => {
        btn.addEventListener('click', () => {
          state.wbTrack = btn.dataset.sysTrack;
          const ch = getCurrentChoices(jet);
          state.wbFocusLv = 5;
          state.wbFocusOpt = (ch[state.wbTrack] && ch[state.wbTrack][0]) ? 1 : 0;
          updateMejorasTrackUI(jet, true);
        });
      });

      const stySel = document.getElementById('ms3dStyleSel');
      if (stySel) {
        stySel.addEventListener('change', () => {
          state.wbStyle = stySel.value;
          state.customChoices = null;
          state.isCustom = false;
          const ch = getCurrentChoices(jet);
          state.wbFocusLv = 5;
          state.wbFocusOpt = (ch[state.wbTrack] && ch[state.wbTrack][0]) ? 1 : 0;
          updateMejorasTrackUI(jet, false);
        });
      }

      const wireBtn = document.getElementById('ms3dWireBtn');
      if (wireBtn) {
        wireBtn.addEventListener('click', () => {
          state.wbWireframe = !state.wbWireframe;
          wireBtn.classList.toggle('active', state.wbWireframe);
          if (window.Metalstorm3D) window.Metalstorm3D.setWireframe(state.wbWireframe);
        });
      }

      const briefHudBtn = document.getElementById('ms3dBriefBtn');
      if (briefHudBtn) {
        briefHudBtn.addEventListener('click', () => openBriefModal());
      }

      const saveBtn = document.getElementById('ms3dSaveBtn');
      if (saveBtn) {
        saveBtn.addEventListener('click', () => {
          savedBuilds[savedKey(jet.id, state.mode)] = JSON.parse(JSON.stringify(getCurrentChoices(jet)));
          saveSavedBuilds(savedBuilds);
          if (!ownedJets.has(jet.id)) {
            ownedJets.add(jet.id);
            saveOwnedSet(ownedJets);
            updateHangarPillCount();
          }
          renderRoster();
          showToast('Build guardada para ' + jet.display + ' (' + DATA.modes[state.mode].short + ')');
        });
      }

      const rstBtn = document.getElementById('ms3dResetBtn');
      if (rstBtn) {
        rstBtn.addEventListener('click', () => {
          delete savedBuilds[savedKey(jet.id, state.mode)];
          saveSavedBuilds(savedBuilds);
          state.customChoices = null;
          state.isCustom = false;
          renderRoster();
          updateMejorasTrackUI(jet, false);
          showToast('Build recomendada restaurada');
        });
      }

      updateMejorasTrackUI(jet, true);
    } else if (state.wbTab === 'general') {
      wb.querySelectorAll('[data-jump-track]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.wbTrack = btn.dataset.jumpTrack;
          state.wbTab = 'mejoras';
          const ch = getCurrentChoices(jet);
          state.wbFocusLv = 5;
          state.wbFocusOpt = (ch[state.wbTrack] && ch[state.wbTrack][0]) ? 1 : 0;
          renderWorkbench(true);
        });
      });
    }
  }

  /* ==========================================================================
     POP-UP ELEGANTE: INFORME TÁCTICO DE BUILD Y COMPARATIVA VS RIVALES RANKED
     ========================================================================== */
  const RIVAL_CAUTIONS = {
    f22: 'Cuidado con su sigilo, Enmascaramiento IR y Recarga de bengalas: no gastes tus IR hasta forzar primero su bengala.',
    su57: 'Su DIRCM bloquea misiles IR y tiene Refrigeración de armas: evita regalarle un frente a frente recto largo.',
    rafale: 'Pulso ARC te deja sin radar durante 10 s a corta distancia: rompe el cruce en tonel y no dependas del círculo.',
    'typhoon-v2': 'Con Reabastecimiento rápido de combustible nunca se queda seco: corta sus rotaciones antes de que capture.',
    'mirage-2000': 'Sus GIAT-30 borran en <0,6 s y recargan bengala por baja: usa Bengalas disruptivas en el choque frontal.',
    mig19: 'Sus misiles guiados por haz no dan alerta radar y acelera a 60 m/s²: mantén distancia o fuerza un cruce off-axis.',
    jas39: 'Gira a 41°/s con Disfraz y Puñalada por la espalda: no lo persigas en círculos cerrados si activa Disfraz.',
    kf21: 'Sus drones absorben misiles y Atraer fuego desvía fijaciones: dispara cuando el dron ya esté lejos o destruido.',
    'f16-v2': 'Gira a 39,9°/s con Recarga de bengalas: exige forzar doble bengala o cazarlo saliendo de su viraje.',
    tornado: 'El Señuelo remolcado absorbe misiles y sus 170 HP aguantan mucho: remátalo con cañón tras romper el señuelo.',
    su35s: 'Tiene 160 HP y Contramedidas automáticas: presiona con misiles escalonados antes de comprometer tu ataque.',
    f23: 'Sigilo + 1.451 km/h + Redirección de misiles: vuela bajo entre cobertura para que no te cace desde altura.',
  };

  function computeFullMetrics(jet, choicesMap, modsList, isLv20 = true) {
    const totals = {};
    const byTrack = {};
    for (const tr of jet.tracks) {
      const tpl = DATA.trackTemplates[tr.type];
      if (!tpl) continue;
      const picks = (choicesMap && choicesMap[tr.type]) || [0, 0, 0, 0];
      const tMap = {};
      for (let i = 0; i < 4; i++) {
        const node = tpl.levels[String(5 + i)] && tpl.levels[String(5 + i)][picks[i] ? 1 : 0];
        if (!node) continue;
        for (const st of node.stats) {
          if (typeof st.pct !== 'number') continue;
          totals[st.key] = (totals[st.key] || 0) + st.pct;
          tMap[st.key] = (tMap[st.key] || 0) + st.pct;
        }
      }
      byTrack[tr.type] = tMap;
    }

    const lv = (isLv20 && jet.lv20) ? jet.lv20 : { hpPct: 0, spdPct: 0, accPct: 0, fuelPct: 0, fuelRegPct: 0, gunDmgPct: 0, mslDmgPct: 0 };
    const hpAdd = totals['stat_max_hp'] || 0;
    const spdAdd = (totals['stat_max_speed'] || 0) + (totals['upgrade_stat_vehicle_spd'] || 0);
    const accAdd = (totals['stat_acceleration_ab'] || 0) + (totals['stat_acceleration'] || 0);
    const turnAdd = totals['stat_simple_turn_rate'] || 0;
    const fuelAdd = totals['stat_afterburner_fuel'] || 0;
    const fuelRegAdd = totals['upgrade_stat_vehicle_fuel-regen'] || 0;

    const baseHpLv = Math.round(jet.hp * (1 + lv.hpPct / 100));
    const finalHp = Math.round(jet.hp * (1 + (lv.hpPct + hpAdd) / 100));
    const baseSpdLv = Math.round(jet.abKmh * (1 + lv.spdPct / 100));
    const finalSpd = Math.round(jet.abKmh * (1 + (lv.spdPct + spdAdd) / 100));
    const hasThrustMod = (modsList || []).includes('thrust-booster');
    const finalSpdThrust = hasThrustMod ? Math.round(finalSpd * 1.10) : null;

    const baseAccLv = +(jet.abAcc * (1 + lv.accPct / 100)).toFixed(1);
    const finalAcc = +(jet.abAcc * (1 + (lv.accPct + accAdd) / 100)).toFixed(1);
    const finalTurn = +(jet.turn * (1 + turnAdd / 100)).toFixed(1);
    const hasDaredevil = (modsList || []).includes('daredevil-agility');
    const finalTurnTerrain = hasDaredevil ? +(finalTurn * 1.20).toFixed(1) : null;
    const finalFuel = +(jet.fuel * (1 + (lv.fuelPct + fuelAdd) / 100)).toFixed(1);
    const finalFuelReg = +(jet.fuelReg * (1 + (lv.fuelRegPct + fuelRegAdd) / 100)).toFixed(1);

    // Cañón principal
    const gunTrack = jet.tracks.find(t => t.type.startsWith('cannons'));
    const gunStats = gunTrack ? (byTrack[gunTrack.type] || {}) : {};
    const gunWeapon = jet.weapons.find(w => w.kind === 'gun');
    const gunDmgAdd = gunStats['stat_damage'] || 0;
    const gunRangeAdd = gunStats['stat_lock_range_cannons'] || gunStats['stat_lead_reticle_range'] ||
      Object.entries(gunStats).filter(([k]) => k.includes('reticle') || k.includes('lock_range')).reduce((a, [, v]) => a + v, 0);
    const gunDpsBaseLv = gunWeapon ? Math.round(gunWeapon.dps * (1 + lv.gunDmgPct / 100)) : 0;
    const gunDpsFinal = gunWeapon ? Math.round(gunWeapon.dps * (1 + (lv.gunDmgPct + gunDmgAdd) / 100)) : 0;
    const gunRangeFinal = gunWeapon ? Math.round(gunWeapon.rangeM * (1 + gunRangeAdd / 100)) : 0;

    // Misil principal (mayor alcance para emparejar con AR/SAR/BR antes que IR)
    const mslTrack = jet.tracks.find(t => t.type === 'missile-ar') ||
      jet.tracks.find(t => t.type === 'missile-sar') ||
      jet.tracks.find(t => t.type === 'missile-br') ||
      jet.tracks.find(t => t.type === 'missile-ir');
    const mslStats = mslTrack ? (byTrack[mslTrack.type] || {}) : {};
    const mslWeapons = jet.weapons.filter(w => w.kind === 'missile');
    const mslWeapon = mslWeapons.length
      ? mslWeapons.reduce((best, w) => ((w.rangeKm || 0) > (best.rangeKm || 0) ? w : best), mslWeapons[0])
      : null;
    const mslDmgAdd = mslStats['stat_damage'] || 0;
    const mslSpdAdd = mslStats['stat_velocity'] || mslStats['stat_missile_speed'] || mslStats['stat_speed'] || 0;
    const mslLockAdd = mslStats['stat_lock_time'] || 0;
    const hasAdvTgt = (modsList || []).includes('advanced-targeting');
    const mslDmgFinal = mslWeapon ? Math.round(mslWeapon.dmg * (1 + (lv.mslDmgPct + mslDmgAdd) / 100)) : 0;
    const mslLockFinal = mslWeapon && mslWeapon.lock
      ? +(mslWeapon.lock * (1 + mslLockAdd / 100) * (hasAdvTgt ? 0.80 : 1)).toFixed(2)
      : 0;

    const avStats = byTrack['avionics'] || {};
    const fuStats = byTrack['fuselage'] || {};
    const enStats = byTrack['engines'] || {};

    return {
      isLv20,
      baseHpLv, finalHp, hpAdd,
      baseSpdLv, finalSpd, spdAdd, finalSpdThrust,
      baseAccLv, finalAcc, accAdd,
      finalTurn, turnAdd, finalTurnTerrain, hasDaredevil,
      finalFuel, fuelAdd, finalFuelReg, fuelRegAdd,
      turnRespAdd: totals['upgrade_stat_vehicle_turn-response'] || 0,
      rollAdd: fuStats['upgrade_stat_vehicle_rollrate'] || 0,
      optManAdd: fuStats['upgrade_stat_vehicle_cornersize'] || 0,
      climbAdd: enStats['stat_climb_rate'] || 0,
      gunWeapon, gunDpsBaseLv, gunDpsFinal, gunDmgAdd, gunRangeFinal, gunRangeAdd,
      mslWeapon, mslTrackType: mslTrack ? mslTrack.type : null, mslDmgFinal, mslDmgAdd, mslSpdAdd, mslLockFinal,
      flareCdAdd: avStats['upgrade_stat_vehicle_flareCooldown'] || avStats['stat_flare_cooldown'] || 0,
      detectAdd: avStats['upgrade_stat_vehicle_vision-rng'] || Object.entries(avStats).filter(([k]) => k.includes('vision') || k.includes('detect')).reduce((a, [, v]) => a + v, 0),
      byTrack,
    };
  }

  function buildProfileExplanation(jet, mode, style, isCustom, m, modsList) {
    const modeName = DATA.modes[mode].name;
    const m1 = DATA.mods[modsList[0]];
    const m2 = DATA.mods[modsList[1]];
    const actName = jet.active ? jet.active.name : '';
    const pasName = jet.passive ? jet.passive.name : '';

    if (isCustom) {
      return {
        why: `Estás analizando tu configuración personalizada sobre ${jet.display} en ${modeName}. Combina ${m.finalHp} HP (${m.isLv20 ? 'Nv. 20' : 'base'}), ${m.finalSpd} km/h punta y ${m.finalTurn}°/s de giro${m.finalTurnTerrain ? ` (${m.finalTurnTerrain}°/s junto al terreno)` : ''}, adaptando las ramas NVL 5–8 a tu estilo exacto de vuelo.`,
        when: `Guarda esta configuración en Mi Hangar si te resulta más cómoda que la recomendada; si notas falta de respuesta en dogfight o poca velocidad en mapas abiertos, compara en un clic los perfiles de arriba para ver el impacto real en estadísticas.`,
      };
    }

    const mapCopy = {
      optimo: {
        why: `Es el equilibrio ganador en Ranked ${modeName} para ${jet.display}: potencia sus puntos fuertes naturales${actName ? ` (${actName}${pasName ? ' + ' + pasName : ''})` : ''} y corrige sus debilidades reales. Logras ${m.finalHp} HP, ${m.finalSpd} km/h${m.finalTurnTerrain ? `, ${m.finalTurnTerrain}°/s de giro pegado a cobertura` : `, ${m.finalTurn}°/s de giro`}${m.gunDpsFinal ? ` y ${m.gunDpsFinal} DPS de cañón` : ''} con ${m1 ? m1.name : ''} + ${m2 ? m2.name : ''}.`,
        when: mode === 'SA'
          ? `Úsalo como estándar en Superioridad Aérea para dominar rotaciones y puntos. Si te toca Cañón Carmesí y vas a pelear solo en Punto B, prueba el perfil Agilidad; si juegas un mapa muy abierto con BVR, prueba Largo Alcance.`
          : mode === 'OP'
            ? `Es el perfil más confiable en Objetivo Prioritario tanto si te marcan como Objetivo como si te toca cazar al rival. Cambia a Defensivo si tu equipo necesita un tanque puro o a Agresivo si vas de asesino en dúo.`
            : `Ideal para 4v4 Team Deathmatch en Cañón Carmesí y Bosque de Piedra: maximiza tu capacidad de ganar choques frontales y dogfights sin regalar muertes. En Rumbo al Hielo o Tormenta Desatada, compara con Rapidez o Largo Alcance.`,
      },
      agresivo: {
        why: `Concentra casi todo el presupuesto de mejoras en daño explosivo y respuesta inmediata: ${m.gunDpsFinal ? `${m.gunDpsFinal} DPS de cañón (+${m.gunDmgAdd} %)` : 'máximo golpe de misiles'}, ${m.optManAdd > 0 ? `+${m.optManAdd} % maniobra óptima` : 'aceleración explosiva'} y retícula extendida (${m.gunRangeFinal || '—'} m) para eliminar objetivos en una sola pasada antes de que giren.`,
        when: `Conviene cuando juegas en PC con buena puntería, llevas ventaja en el marcador o juegas mapas cerrados donde los duelos duran <2 segundos. Evítalo si te enfocan varios rivales en mapa abierto (ahí rinde más Defensivo u Óptimo).`,
      },
      velocidad: {
        why: `Exprime Motores en Full Explosividad (+11 % vel. punta quemador, +20 % aceleración, +10 % subida) y Fuselaje Acorazado (+2,5 % vel. total, +20 % combustible), llevando al ${jet.display} a ${m.finalSpd} km/h${m.finalSpdThrust ? ` (y ${m.finalSpdThrust} km/h con Máxima propulsión)` : ''} para dictar cuándo entras y cuándo te escapas.`,
        when: `Es el perfil rey para Superioridad Aérea (robar A/B/C antes que nadie), escapes cuando te marcan en OP y mapas gigantes como Rumbo al Hielo o Tormenta Desatada. No lo elijas en aviones lentos de ataque ni para pelear en círculos cerrados.`,
      },
      agilidad: {
        why: `Lleva Fuselaje por Acróbata (+${m.turnRespAdd} % respuesta de giro, +${m.rollAdd} % balanceo, +${m.optManAdd} % maniobra óptima) junto a Giro temerario (${m.finalTurnTerrain || m.finalTurn}°/s a <150 m) y misiles Dogfight (+40 % giro) para ganar cualquier espalda tras el primer cruce.`,
        when: `Conviene al 100 % en Bosque de Piedra y Cañón Carmesí si tu fuerte es el combate cercano 1v1 y revertir persecuciones traseras. En mapas abiertos sin pilares a <150 m perderás algo de vida y velocidad frente a interceptores.`,
      },
      defensivo: {
        why: `Blinda tu supervivencia al máximo: Fuselaje Full Acorazado (${m.finalHp} HP a ${m.isLv20 ? 'Nv. 20' : 'base'}, +20 % combustible), Aviónica Full Superviviente (-10 % espera bengalas, +35 % alertas, +50 % detección 360°) y equipamiento defensivo para absorber presión sin regalar puntos.`,
        when: `Perfecto cuando te toca jugar defensivo en Ranked 4v4 para proteger una ventaja en CME, aguantar marcado como Objetivo en OP o anclar el Punto B en SA. Sacrifica algo de respuesta de giro frente a Agilidad.`,
      },
      alcance: {
        why: `Prioriza Ojo de halcón en Aviónica (+57 % alcance radar, manteniendo -10 % espera de bengalas), misiles de máximo alcance/rapidez y Guiado mejorado (-20 % tiempo de fijación${m.mslLockFinal ? `, fijando en ${m.mslLockFinal} s` : ''}) para castigar antes de que el rival pueda acercarse.`,
        when: `Brilla en Rumbo al Hielo, Tormenta Desatada y partidas de OP donde quieres cazar al Objetivo desde altura sin exponerte a cañones enemigos. En Bosque de Piedra o Cañón Carmesí te conviene volver a Óptimo o Agilidad.`,
      },
    };
    return mapCopy[style] || mapCopy.optimo;
  }

  function computeRivalMatchups(jet, mode, myM, myMods) {
    // Seleccionar 4 rivales S+ / S representativos del modo activo
    const preferredOrder = mode === 'SA'
      ? ['f22', 'su57', 'typhoon-v2', 'f16-v2', 'kf21', 'jas39', 'mirage-2000']
      : mode === 'OP'
        ? ['f22', 'su57', 'rafale', 'tornado', 'su35s', 'f23', 'kf21']
        : ['f22', 'rafale', 'su57', 'jas39', 'mirage-2000', 'mig19', 'typhoon-v2'];

    const rivals = [];
    for (const rid of preferredOrder) {
      if (rid === jet.id) continue;
      const r = DATA.aircraft.find(a => a.id === rid);
      if (r) rivals.push(r);
      if (rivals.length >= 4) break;
    }

    return rivals.map(r => {
      const rBuild = r.builds[mode];
      const rM = computeFullMetrics(r, rBuild.choices, rBuild.mods, true);
      const wins = [];

      // 1) Velocidad punta
      const myTop = myM.finalSpdThrust || myM.finalSpd;
      const rTop = rM.finalSpdThrust || rM.finalSpd;
      if (myTop - rTop >= 45) {
        wins.push(`Velocidad: +${myTop - rTop} km/h más rápido (${myTop} vs ${rTop} km/h) para dictar entradas, rotar SA o escapar.`);
      }

      // 2) Giro efectivo (terreno si ambos/tú usas Giro temerario)
      const myEffTurn = myM.finalTurnTerrain || myM.finalTurn;
      const rEffTurn = rM.finalTurnTerrain || rM.finalTurn;
      if (myEffTurn - rEffTurn >= 1.2) {
        wins.push(`Dogfight cerrado: +${(myEffTurn - rEffTurn).toFixed(1)}°/s más de giro (${myEffTurn}°/s vs ${rEffTurn}°/s) para cerrarle la espalda.`);
      }

      // 3) Aceleración
      if (myM.finalAcc - rM.finalAcc >= 4.0) {
        wins.push(`Aceleración: +${(myM.finalAcc - rM.finalAcc).toFixed(1)} m/s² extra al salir del giro (${myM.finalAcc} vs ${rM.finalAcc} m/s²).`);
      }

      // 4) Alcance de retícula y TTK de cañón Nv. 20
      if (myM.gunRangeFinal && rM.gunRangeFinal && myM.gunRangeFinal - rM.gunRangeFinal >= 100) {
        wins.push(`Choque frontal: tu retícula engancha +${myM.gunRangeFinal - rM.gunRangeFinal} m antes (${myM.gunRangeFinal} m vs ${rM.gunRangeFinal} m).`);
      }
      if (myM.gunDpsFinal > 0) {
        const ttk = +(rM.finalHp / myM.gunDpsFinal).toFixed(2);
        if (myM.gunDpsFinal > rM.gunDpsFinal * 1.12 || ttk <= 0.48) {
          wins.push(`Letalidad de cañón (Nv. 20): ${myM.gunDpsFinal} DPS — lo derribas en ~${ttk} s de ráfaga conectada (${rM.finalHp} HP).`);
        }
      }

      // 5) Vida / Aguante Nv. 20
      if (myM.finalHp - rM.finalHp >= 25) {
        wins.push(`Aguante en intercambios: +${myM.finalHp - rM.finalHp} HP extra a Nv. 20 (${myM.finalHp} vs ${rM.finalHp} HP).`);
      }

      // 6) Misiles (fijación / daño)
      if (myM.mslLockFinal > 0 && rM.mslLockFinal > 0 && rM.mslLockFinal - myM.mslLockFinal >= 0.15) {
        wins.push(`Presión de misil: fijas más rápido (${myM.mslLockFinal} s vs ${rM.mslLockFinal} s) para quemarle la bengala antes del cruce.`);
      } else if (myM.mslDmgFinal > 0 && rM.finalHp > 0 && myM.mslDmgFinal * 2 >= rM.finalHp) {
        wins.push(`Umbral de baja: 2 impactos de tu misil principal (${myM.mslDmgFinal * 2} daño Nv. 20) bastan para tumbar sus ${rM.finalHp} HP.`);
      }

      // 7) Combustible
      if (myM.finalFuel - rM.finalFuel >= 2.5) {
        wins.push(`Energía sostenida: +${(myM.finalFuel - rM.finalFuel).toFixed(1)} s más de quemador (${myM.finalFuel} s vs ${rM.finalFuel} s).`);
      }

      // Garantizar siempre al menos 2 puntos tácticos reales incluso en matchups cerrados
      if (wins.length < 2) {
        if ((myMods || []).includes('disruptive-flares')) {
          wins.push(`Cruce frontal con Bengalas disruptivas: recortas -60 % su retícula para anular su daño en el intercambio.`);
        }
        if (jet.active) {
          wins.push(`Ventaja de habilidad (${jet.active.name}): úsala en el momento clave del duelo para romper su ritmo.`);
        }
      }

      return {
        rival: r,
        rivalTier: r.tiers[mode],
        wins: wins.slice(0, 3),
        caution: RIVAL_CAUTIONS[r.id] || `Respeta su habilidad ${r.active ? r.active.name : ''} y fuerza el duelo en tu rango favorable.`,
      };
    });
  }

  function ensureBriefBackdrop() {
    let el = document.getElementById('tbBackdrop');
    if (!el) {
      el = document.createElement('div');
      el.id = 'tbBackdrop';
      el.className = 'tb-backdrop';
      el.hidden = true;
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.addEventListener('click', e => {
        if (e.target === el) closeBriefModal();
      });
      document.body.appendChild(el);
    }
    return el;
  }

  function openBriefModal() {
    if (!DATA || !state.selectedJetId) return;
    state.briefOpen = true;
    renderBriefModal();
    document.body.style.overflow = 'hidden';
  }

  function closeBriefModal() {
    state.briefOpen = false;
    const el = document.getElementById('tbBackdrop');
    if (el) {
      el.hidden = true;
      el.innerHTML = '';
    }
    document.body.style.overflow = '';
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && state.briefOpen) closeBriefModal();
  });

  function renderBriefModal() {
    const backdrop = ensureBriefBackdrop();
    const jet = DATA.aircraft.find(a => a.id === state.selectedJetId);
    if (!jet || !state.briefOpen) {
      backdrop.hidden = true;
      return;
    }
    backdrop.hidden = false;

    const buildObj = getActiveBuildObj(jet);
    const choicesMap = getCurrentChoices(jet);
    const modsList = buildObj.mods || [];
    const m = computeFullMetrics(jet, choicesMap, modsList, state.briefLv20);
    const mLv20 = state.briefLv20 ? m : computeFullMetrics(jet, choicesMap, modsList, true);
    const exp = buildProfileExplanation(jet, state.mode, state.wbStyle, state.isCustom, m, modsList);
    const matchups = computeRivalMatchups(jet, state.mode, mLv20, modsList);

    const role = DATA.roles[jet.role];
    const tier = jet.tiers[state.mode];
    const tmeta = TIER_META[tier] || TIER_META.B;
    const mod1 = DATA.mods[modsList[0]];
    const mod2 = DATA.mods[modsList[1]];
    const modAlt = DATA.mods[buildObj.altMod];
    const modReasons = buildObj.modReasons || [];

    // Construir 3 badges resumen "Dónde dominas en Ranked"
    const topEdges = [];
    if (m.finalTurnTerrain) topEdges.push({ ico: 'turn', txt: `Dogfight <150 m: ${m.finalTurnTerrain}°/s` });
    else topEdges.push({ ico: 'turn', txt: `Giro base build: ${m.finalTurn}°/s` });
    if (m.gunDpsFinal) topEdges.push({ ico: 'burst', txt: `Cañón ${m.isLv20 ? 'Nv.20' : 'Nv.1'}: ${m.gunDpsFinal} DPS · ${m.gunRangeFinal} m` });
    topEdges.push({ ico: 'bolt', txt: `Vel. punta: ${m.finalSpdThrust || m.finalSpd} km/h` });
    if (modsList.includes('disruptive-flares')) topEdges.push({ ico: 'shield', txt: 'Frontal: -60 % mira rival' });

    const tracksNarrativeHtml = jet.tracks.map(tr => {
      const tpl = DATA.trackTemplates[tr.type];
      const picks = choicesMap[tr.type] || [0, 0, 0, 0];
      const reason = (buildObj.reasons && buildObj.reasons[tr.type]) || '';
      const chips = picks.map((opt, idx) => {
        const lv = 5 + idx;
        const node = tpl.levels[String(lv)] && tpl.levels[String(lv)][opt ? 1 : 0];
        const cls = opt === 0 ? 'up' : 'dn';
        return `<span class="tb-tr-chip ${cls}" title="NVL ${lv} (${opt === 0 ? tpl.pathA : tpl.pathB}): ${esc(node ? node.name : '')}">${node && node.icon ? `<img src="${esc(node.icon)}" alt="">` : ''}N${lv} ${ico(opt === 0 ? 'up' : 'down', 'xs')}</span>`;
      }).join('');
      return `
        <div class="tb-track-card" style="--tc:${tpl.color}">
          <div class="tb-tr-head">
            <span class="tb-tr-name">${esc(tpl.label)}${tr.subName ? ` <span style="color:var(--muted);font-weight:600">· ${esc(tr.subName)}</span>` : ''}</span>
            <div class="tb-tr-nodes">${chips}</div>
          </div>
          <p class="tb-tr-reason">${esc(reason)}</p>
        </div>`;
    }).join('');

    const modMiniHtml = (mod, slot, why, isAlt = false) => mod ? `
      <div class="tb-mod-mini${isAlt ? ' alt' : ''}">
        <img src="${esc(mod.img)}" alt="${esc(mod.name)}">
        <div>
          <span class="wb-mod-slot">${esc(slot)}</span>
          <strong>${esc(mod.name)}</strong>
          <p>${esc(why || mod.desc)}</p>
        </div>
      </div>` : '';

    backdrop.innerHTML = `
      <div class="tb-modal">
        <div class="tb-header">
          <div class="tb-head-left">
            <img class="tb-jet-thumb" src="${esc(jet.img)}" alt="${esc(jet.display)}">
            <div>
              <div class="tb-kicker">Informe Táctico Ranked · ${esc(DATA.modes[state.mode].name)}</div>
              <h3 class="tb-title">
                <span>${esc(jet.display)}</span>
                <span class="b-tier-badge ${tmeta.cls}">${esc(tier)}</span>
                <span class="jc-role" style="color:${role.color}">${esc(role.short)}</span>
              </h3>
            </div>
          </div>
          <div class="tb-head-right">
            <div class="tb-lv-toggle" role="group" aria-label="Nivel de cálculo">
              <button type="button" class="tb-lv-btn${state.briefLv20 ? ' active' : ''}" data-tb-lv="20">Nv. 20 (Ranked)</button>
              <button type="button" class="tb-lv-btn${!state.briefLv20 ? ' active' : ''}" data-tb-lv="1">Nv. 1 (Base)</button>
            </div>
            <button type="button" class="tb-close" id="tbCloseBtn" aria-label="Cerrar informe">${ico('close', 'sm')}</button>
          </div>
        </div>

        <div class="tb-profile-strip">
          <span class="b-flabel">Comparar perfil:</span>
          ${DATA.combatStyles.map(cs => `
            <button type="button" class="wb-style-pill${state.wbStyle === cs.id && !state.isCustom ? ' active' : ''}" data-tb-style="${cs.id}">
              ${ico(STYLE_ICON_IDS[cs.id] || 'star', 'sm')} ${esc(cs.name)}
            </button>
          `).join('')}
          ${state.isCustom ? `<span class="wb-custom-tag">${ico('edit', 'xs')} Personalizada</span>` : ''}
        </div>

        <div class="tb-body">
          <!-- 1) Por qué conviene elegir este perfil -->
          <section class="tb-section">
            <div class="tb-sec-head">
              <h4 class="tb-sec-title">${ico('star', 'sm')} Por qué conviene este perfil</h4>
              <span class="tb-sec-sub">Cambia de perfil arriba para comparar enfoques en tiempo real</span>
            </div>
            <div class="tb-why-grid">
              <div class="tb-why-card">
                <h5>Qué desbloquea esta configuración</h5>
                <p>${esc(exp.why)}</p>
              </div>
              <div class="tb-why-card alt-col">
                <h5>Cuándo elegirla y cuándo cambiar</h5>
                <p>${esc(exp.when)}</p>
              </div>
            </div>
          </section>

          <!-- 2) Cómo aumentan tus estadísticas reales -->
          <section class="tb-section">
            <div class="tb-sec-head">
              <h4 class="tb-sec-title">${ico('bolt', 'sm')} Impacto real en tus estadísticas (${state.briefLv20 ? 'Nivel 20 Ranked' : 'Base Nivel 1'})</h4>
              <span class="tb-sec-sub">Incluye NVL 1–20 + NVL 1–4 + elecciones NVL 5–8 + Mods</span>
            </div>
            <div class="tb-pillars">
              <div class="tb-pillar" style="--plc:#38bdf8">
                <h5>Chasis y Energía</h5>
                <div class="tb-stat-row"><span class="lbl">Vida real</span><span class="val">${m.finalHp} HP ${fmtDeltaBadge(m.hpAdd, false)}</span></div>
                <div class="tb-stat-row"><span class="lbl">Vel. punta quemador</span><span class="val">${m.finalSpd} km/h ${fmtDeltaBadge(m.spdAdd, false)}</span></div>
                ${m.finalSpdThrust ? `<div class="tb-stat-row"><span class="lbl">Con Máx. propulsión (&lt;50%)</span><span class="val" style="color:#6ee7b7">${m.finalSpdThrust} km/h</span></div>` : ''}
                <div class="tb-stat-row"><span class="lbl">Aceleración quemador</span><span class="val">${m.finalAcc} m/s² ${fmtDeltaBadge(m.accAdd, false)}</span></div>
                <div class="tb-stat-row"><span class="lbl">Combustible / Reg.</span><span class="val">${m.finalFuel}s / ${m.finalFuelReg}s</span></div>
              </div>

              <div class="tb-pillar" style="--plc:#a78bfa">
                <h5>Agilidad y Dogfight</h5>
                <div class="tb-stat-row"><span class="lbl">Giro estándar</span><span class="val">${m.finalTurn}°/s ${fmtDeltaBadge(m.turnAdd, false)}</span></div>
                ${m.finalTurnTerrain ? `<div class="tb-stat-row"><span class="lbl">Giro &lt;150 m (Temerario)</span><span class="val" style="color:#c4b5fd">${m.finalTurnTerrain}°/s <span class="wb-delta pos">+20%</span></span></div>` : ''}
                <div class="tb-stat-row"><span class="lbl">Respuesta de giro</span><span class="val">${fmtDeltaBadge(m.turnRespAdd, false)}</span></div>
                <div class="tb-stat-row"><span class="lbl">Índice de balanceo</span><span class="val">${fmtDeltaBadge(m.rollAdd, false)}</span></div>
                <div class="tb-stat-row"><span class="lbl">Maniobra óptima</span><span class="val">${fmtDeltaBadge(m.optManAdd, false)}</span></div>
              </div>

              <div class="tb-pillar" style="--plc:#f59e0b">
                <h5>Letalidad y Defensa</h5>
                ${m.gunWeapon
                  ? `<div class="tb-stat-row"><span class="lbl">Cañón (${esc(m.gunWeapon.name)})</span><span class="val">${m.gunDpsFinal} DPS ${fmtDeltaBadge(m.gunDmgAdd, false)}</span></div>
                     <div class="tb-stat-row"><span class="lbl">Alcance retícula</span><span class="val">${m.gunRangeFinal} m ${fmtDeltaBadge(m.gunRangeAdd, false)}</span></div>`
                  : `<div class="tb-stat-row"><span class="lbl">Armamento principal</span><span class="val">Plataforma misiles</span></div>`}
                ${m.mslWeapon
                  ? `<div class="tb-stat-row"><span class="lbl">Misil (${esc(m.mslWeapon.name)})</span><span class="val">${m.mslDmgFinal} daño ${fmtDeltaBadge(m.mslDmgAdd, false)}</span></div>
                     <div class="tb-stat-row"><span class="lbl">Fijación / Rapidez</span><span class="val">${m.mslLockFinal}s ${fmtDeltaBadge(m.mslSpdAdd, false)}</span></div>`
                  : ''}
                <div class="tb-stat-row"><span class="lbl">Espera bengalas</span><span class="val">${fmtDeltaBadge(m.flareCdAdd, true)}</span></div>
              </div>
            </div>
          </section>

          <!-- 3) En qué le ganas a rivales concretos en Ranked -->
          <section class="tb-section">
            <div class="tb-sec-head">
              <h4 class="tb-sec-title">${ico('swords', 'sm')} En qué le ganas a los rivales Meta de Ranked (${esc(DATA.modes[state.mode].short)} · Nv. 20)</h4>
              <span class="tb-sec-sub">Comparativa matemática directa contra sus builds óptimas</span>
            </div>
            <div class="tb-edge-badges">
              ${topEdges.map(e => `<span class="tb-edge-pill">${ico(e.ico, 'xs')} ${esc(e.txt)}</span>`).join('')}
            </div>
            <div class="tb-rivals-grid">
              ${matchups.map(mu => {
                const rtm = TIER_META[mu.rivalTier] || TIER_META.S;
                return `
                  <div class="tb-rival-card">
                    <div class="tb-rival-top">
                      <div class="tb-rival-id">
                        <img src="${esc(mu.rival.img)}" alt="${esc(mu.rival.display)}">
                        <div>
                          <div class="tb-rival-name">vs ${esc(mu.rival.display)}</div>
                          <div class="tb-rival-role">${esc(mu.rival.archetype)}</div>
                        </div>
                      </div>
                      <span class="b-tier-badge ${rtm.cls}">${esc(mu.rivalTier)}</span>
                    </div>
                    <ul class="tb-rival-wins">
                      ${mu.wins.map(w => `<li>${ico('check', 'xs')}<span>${esc(w)}</span></li>`).join('')}
                    </ul>
                    <div class="tb-rival-warn"><strong>Ojo:</strong> ${esc(mu.caution)}</div>
                  </div>`;
              }).join('')}
            </div>
          </section>

          <!-- 4) Relato ordenado rama por rama NVL 5-8 + Mods -->
          <section class="tb-section">
            <div class="tb-sec-head">
              <h4 class="tb-sec-title">${ico('tiers', 'sm')} Explicación rama por rama (NVL 5–8) y Equipamiento</h4>
              <span class="tb-sec-sub" style="display:inline-flex;align-items:center;gap:4px">${ico('up', 'xs')} Arriba (Ruta A) · ${ico('down', 'xs')} Abajo (Ruta B)</span>
            </div>
            <div class="tb-tracks-list">${tracksNarrativeHtml}</div>
            <div class="tb-mods-row">
              ${modMiniHtml(mod1, 'Ranura 1', modReasons[0])}
              ${modMiniHtml(mod2, 'Ranura 2', modReasons[1])}
              ${modMiniHtml(modAlt, 'Alt. según mapa', modReasons[2], true)}
            </div>
          </section>
        </div>

        <div class="tb-footer">
          <span class="tb-foot-note">Cálculos basados en los archivos oficiales de Metalstorm · Pulsa ESC para cerrar</span>
          <div class="wb-actions">
            <button type="button" class="wb-btn" id="tbCopyBriefBtn">${ico('copy', 'sm')} Copiar informe</button>
            <button type="button" class="wb-btn primary" id="tbGo3dBtn">Ajustar en Mejoras 3D</button>
          </div>
        </div>
      </div>
    `;

    // Bind Modal events
    document.getElementById('tbCloseBtn')?.addEventListener('click', closeBriefModal);
    document.getElementById('tbGo3dBtn')?.addEventListener('click', () => {
      closeBriefModal();
      if (state.wbTab !== 'mejoras') {
        state.wbTab = 'mejoras';
        renderWorkbench(true);
      }
    });

    backdrop.querySelectorAll('.tb-lv-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.briefLv20 = btn.dataset.tbLv === '20';
        renderBriefModal();
      });
    });

    backdrop.querySelectorAll('[data-tb-style]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.wbStyle = btn.dataset.tbStyle;
        state.customChoices = null;
        state.isCustom = false;
        renderBriefModal();
        // Sincronizar Workbench detrás sin destruir Three.js
        renderWorkbench(false);
      });
    });

    document.getElementById('tbCopyBriefBtn')?.addEventListener('click', () => {
      const styleTitle = state.isCustom ? 'Personalizada' : (DATA.combatStyles.find(x => x.id === state.wbStyle)?.name || 'Óptima');
      const lines = [
        `[INFORME TÁCTICO] ${jet.display} — ${DATA.modes[state.mode].name} (Tier ${tier}) · Perfil: ${styleTitle}`,
        '',
        `Por qué elegirlo: ${exp.why}`,
        `Cuándo usarlo: ${exp.when}`,
        '',
        `Stats Nv.20: ${mLv20.finalHp} HP | ${mLv20.finalSpd} km/h | ${mLv20.finalTurn}°/s${mLv20.finalTurnTerrain ? ' (' + mLv20.finalTurnTerrain + '°/s <150m)' : ''} | ${mLv20.finalFuel}s comb.${mLv20.gunDpsFinal ? ' | Cañón ' + mLv20.gunDpsFinal + ' DPS (' + mLv20.gunRangeFinal + ' m)' : ''}`,
        '',
      ];
      for (const tr of jet.tracks) {
        const tpl = DATA.trackTemplates[tr.type];
        const picks = choicesMap[tr.type] || [0, 0, 0, 0];
        lines.push(`- ${tpl.label}: ${picks.map((p, idx) => `N${5 + idx} ${p === 0 ? 'Arriba' : 'Abajo'}`).join(' · ')} — ${(buildObj.reasons && buildObj.reasons[tr.type]) || ''}`);
      }
      lines.push('');
      lines.push(`[MODS NV.5] ${mod1 ? mod1.name : ''} + ${mod2 ? mod2.name : ''}${modAlt ? ' (Alt: ' + modAlt.name + ')' : ''}`);
      navigator.clipboard?.writeText(lines.join('\n'))
        .then(() => showToast('Informe táctico copiado al portapapeles'))
        .catch(() => showToast('No se pudo copiar automáticamente'));
    });
  }

  // Montaje automático si el módulo Three.js termina de cargar después de abrir la ficha
  window.addEventListener('ms3d-ready', () => {
    if (!DATA || !state.selectedJetId || state.wbTab !== 'mejoras') return;
    const jet = DATA.aircraft.find(a => a.id === state.selectedJetId);
    const canvasHost = document.getElementById('ms3dCanvas');
    if (jet && canvasHost && window.Metalstorm3D) {
      window.Metalstorm3D.mount(canvasHost);
      window.Metalstorm3D.setWireframe(state.wbWireframe);
      updateMejorasTrackUI(jet, true);
    }
  });

  // Redibujar conectores SVG al cambiar tamaño de ventana
  window.addEventListener('resize', () => {
    if (!DATA || !state.selectedJetId || state.wbTab !== 'mejoras') return;
    const treeEl = document.getElementById('msTreeGrid');
    const tpl = state.wbTrack && DATA.trackTemplates[state.wbTrack];
    if (treeEl && tpl) drawTreeWires(treeEl, tpl.color);
  });

  // Exponer activador para index.html
  window.MetalstormBuilds = {
    open: () => ensureData(),
    selectJet: (id, mode) => {
      if (mode && ['OP', 'CME', 'SA'].includes(mode)) {
        state.mode = mode;
        state.wbStyle = 'optimo';
        state.customChoices = null;
        state.isCustom = false;
      }
      ensureData().then(() => {
        if (!DATA) return;
        if (id) selectJet(id, true);
        else renderAll();
      });
    },
  };
})();
