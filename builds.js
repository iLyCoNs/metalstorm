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
    wbStyle: 'optimo',     // 'optimo' | 'agresivo' | ...
    wbTrack: null,         // track type currently focused
    wbShowAllTracks: false,
    wbShowAllChips: false,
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
    state.wbStyle = 'optimo';
    loadSavedIntoState(jet);
    state.wbTrack = jet.tracks[0] ? jet.tracks[0].type : null;
    syncUrlHash();
    renderWorkbench();
    renderRoster();
    if (scroll) {
      const wb = document.getElementById('jetWorkbench');
      if (wb) wb.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function closeWorkbench() {
    state.selectedJetId = null;
    state.customChoices = null;
    state.isCustom = false;
    syncUrlHash();
    renderWorkbench();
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
          <div class="jc-styles" title="Estilos recomendados: ${a.styles.map(s => STYLE_NAMES[s]).join(', ')}">
            ${a.styles.map(s => ico(STYLE_ICON_IDS[s] || 'star', 'sm')).join('')}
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

  /* ---------- Renderizado de un tablero de rama NVL 5-8 ---------- */
  function renderTrackBoard(jet, tr, choicesMap, reasonsMap) {
    const tpl = DATA.trackTemplates[tr.type];
    if (!tpl) return '';
    const picks = choicesMap[tr.type] || [0, 0, 0, 0];
    const reason = (reasonsMap && reasonsMap[tr.type]) || '';
    const titleSub = tr.subName ? ` · ${tr.subName}` : '';

    const buildNodeBtn = (lvIdx, opt) => {
      const lv = String(5 + lvIdx);
      const node = tpl.levels[lv] && tpl.levels[lv][opt];
      if (!node) return '<div></div>';
      const picked = picks[lvIdx] === opt;
      const statsHtml = node.stats.map(st => {
        const valStr = typeof st.pct === 'number'
          ? `${st.pct > 0 ? '+' : ''}${st.pct}%`
          : `${st.flat > 0 ? '+' : ''}${st.flat}`;
        return `<div class="wtb-st ${st.good ? 'good' : 'bad'}">${esc(st.label)} <b>${valStr}</b></div>`;
      }).join('');
      return `
        <button type="button" class="wtb-node${picked ? ' picked' : ''}" data-track="${esc(tr.type)}" data-lv="${lvIdx}" data-opt="${opt}">
          <div class="wtb-node-top">
            <span class="wtb-node-name">${esc(node.name)}</span>
            <span class="wtb-check">${ico('check', 'xs')}</span>
          </div>
          <div class="wtb-node-stats">${statsHtml}</div>
        </button>
      `;
    };

    return `
      <div class="wb-track-board" style="--tc:${tpl.color}">
        <div class="wtb-title-row">
          <div class="wtb-title">
            <span class="wtb-color-bar"></span>
            <span>${esc(tpl.label)}<span style="color:var(--muted);font-weight:600">${esc(titleSub)}</span></span>
          </div>
          <div class="wtt-arrows">
            ${picks.map((p, idx) => `<span class="wtt-dot ${p === 0 ? 'up' : 'dn'}" title="NVL ${5 + idx}: ${p === 0 ? 'Arriba (' + tpl.pathA + ')' : 'Abajo (' + tpl.pathB + ')'}">${ico(p === 0 ? 'up' : 'down', 'xs')}</span>`).join('')}
          </div>
        </div>
        ${reason ? `<div class="wtb-reason">${esc(reason)}</div>` : ''}
        <div class="wtb-scroll">
          <div class="wtb-grid">
            <div></div>
            <div class="wtb-col-hdr">NVL 5</div>
            <div class="wtb-col-hdr">NVL 6</div>
            <div class="wtb-col-hdr">NVL 7</div>
            <div class="wtb-col-hdr">NVL 8</div>

            <div class="wtb-row-lbl up">
              <small>${ico('up', 'xs')} Arriba</small>
              <strong>${esc(tpl.pathA)}</strong>
            </div>
            ${[0, 1, 2, 3].map(i => buildNodeBtn(i, 0)).join('')}

            <div class="wtb-row-lbl dn">
              <small>${ico('down', 'xs')} Abajo</small>
              <strong>${esc(tpl.pathB)}</strong>
            </div>
            ${[0, 1, 2, 3].map(i => buildNodeBtn(i, 1)).join('')}
          </div>
        </div>
      </div>
    `;
  }

  /* ---------- Renderizado completo del Workbench del Avión ---------- */
  function renderWorkbench() {
    const wb = document.getElementById('jetWorkbench');
    if (!wb) return;
    if (!state.selectedJetId) {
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

    const role = DATA.roles[jet.role];
    const buildObj = getActiveBuildObj(jet);
    const choicesMap = getCurrentChoices(jet);
    const live = computeLiveDeltas(jet, choicesMap);
    const activeTrackType = state.wbTrack && jet.tracks.some(t => t.type === state.wbTrack)
      ? state.wbTrack
      : (jet.tracks[0] ? jet.tracks[0].type : null);
    state.wbTrack = activeTrackType;

    const mod1 = DATA.mods[buildObj.mods[0]];
    const mod2 = DATA.mods[buildObj.mods[1]];
    const modAlt = DATA.mods[buildObj.altMod];

    const saNote = state.mode === 'SA' && SA_ROLE_BADGE[jet.saRole]
      ? ` <span class="jc-sa-tag ${SA_ROLE_BADGE[jet.saRole].cls}" style="position:static;margin-left:6px;vertical-align:middle">${ico(SA_ROLE_BADGE[jet.saRole].ico, 'xs')} ${esc(SA_ROLE_BADGE[jet.saRole].text)}</span>`
      : '';

    const renderModCard = (mod, slotLabel, isAlt = false) => {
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
            <div class="wb-mod-desc">${esc(mod.desc)}</div>
          </div>
        </div>
      `;
    };

    const weaponsHtml = jet.weapons.map(w => {
      if (w.kind === 'gun') {
        return `
          <div class="wb-weapon-row">
            <strong>${w.count > 1 ? w.count + '× ' : ''}${esc(w.name)} <span style="color:var(--muted);font-weight:600">(${esc(w.cat)})</span></strong>
            <span class="wb-weapon-stats">${w.dps} DPS base · Retícula ${w.rangeM} m</span>
          </div>`;
      }
      if (w.kind === 'rocket') {
        return `
          <div class="wb-weapon-row">
            <strong>${w.count}× ${esc(w.name)}</strong>
            <span class="wb-weapon-stats">Daño ${w.dmg} · Cohetes</span>
          </div>`;
      }
      return `
        <div class="wb-weapon-row">
          <strong>${w.count}× ${esc(w.name)}</strong>
          <span class="wb-weapon-stats">Daño ${w.dmg} · ${w.rangeKm} km · Fij. ${w.lock}s · Giro ${w.turn}°/s</span>
        </div>`;
    }).join('');

    const tracksToRender = state.wbShowAllTracks
      ? jet.tracks
      : jet.tracks.filter(t => t.type === activeTrackType);

    wb.innerHTML = `
      <div class="wb-topbar">
        <button type="button" class="wb-back" id="wbCloseBtn">${ico('back', 'sm')} Volver a la Tier List</button>
        <div class="wb-actions">
          <button type="button" class="wb-btn${ownedJets.has(jet.id) ? ' owned' : ''}" id="wbOwnBtn">${ico('bookmark', 'sm')} ${ownedJets.has(jet.id) ? 'En Mi Hangar' : 'Añadir a Mi Hangar'}</button>
          ${state.isCustom ? `<button type="button" class="wb-btn primary" id="wbSaveBtn">${ico('save', 'sm')} Guardar build</button>` : ''}
          ${state.isCustom ? `<button type="button" class="wb-btn" id="wbResetBtn">${ico('reset', 'sm')} Restaurar recomendada</button>` : ''}
          <button type="button" class="wb-btn" id="wbCopyLinkBtn">${ico('link', 'sm')} Copiar enlace</button>
          <button type="button" class="wb-btn primary" id="wbCopyTextBtn">${ico('copy', 'sm')} Copiar Build</button>
        </div>
      </div>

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

          <div class="wb-style-bar">
            <span class="b-flabel">Perfil de Build:</span>
            ${DATA.combatStyles.map(cs => `
              <button type="button" class="wb-style-pill${state.wbStyle === cs.id && !state.isCustom ? ' active' : ''}" data-wb-style="${cs.id}" title="${esc(cs.desc)}">
                ${ico(STYLE_ICON_IDS[cs.id] || 'star', 'sm')} ${esc(cs.name)}
              </button>
            `).join('')}
            ${state.isCustom ? `<span class="wb-custom-tag">${ico('edit', 'xs')} Personalizada</span>` : ''}
          </div>
        </div>
      </div>

      <!-- Estadísticas en vivo (Base -> Build) -->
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

      ${live.chips.length ? (() => {
        const limit = 8;
        const shown = state.wbShowAllChips ? live.chips : live.chips.slice(0, limit);
        const rest = live.chips.length - limit;
        return `
          <div class="wb-bonus-strip">
            ${shown.map(c => `<span class="wb-bonus-chip ${c.good ? 'good' : 'bad'}">${esc(c.text)}</span>`).join('')}
            ${rest > 0 ? `<button type="button" class="wb-bonus-chip" id="wbToggleChips" style="cursor:pointer;color:#bae6fd;border-color:rgba(56,189,248,.4);display:inline-flex;align-items:center;gap:4px">${state.wbShowAllChips ? ico('up', 'xs') + ' Ocultar detalle' : '+ ' + rest + ' modificadores más'}</button>` : ''}
          </div>
        `;
      })() : ''}

      <!-- Árbol interactivo de ramas NVL 5-8 -->
      <div class="wb-tree-section">
        <div class="wb-tree-head">
          <div>
            <h4>Rama de Habilidades NVL 5 – 8 (interactiva)</h4>
            <div class="wb-tree-hint">Haz clic en cualquier nodo Arriba / Abajo para probar ajustes en vivo sobre las estadísticas.</div>
          </div>
          <button type="button" class="wb-btn" id="wbToggleAllTracks">
            ${state.wbShowAllTracks ? ico('single', 'sm') + ' Ver de una en una' : ico('grid', 'sm') + ' Desplegar todas las ramas (' + jet.tracks.length + ')'}
          </button>
        </div>

        <div class="wb-track-tabs">
          ${jet.tracks.map(tr => {
            const tpl = DATA.trackTemplates[tr.type];
            const picks = choicesMap[tr.type] || [0, 0, 0, 0];
            const isAct = !state.wbShowAllTracks && tr.type === activeTrackType;
            return `
              <button type="button" class="wb-track-tab${isAct ? ' active' : ''}" data-select-track="${esc(tr.type)}" style="--tc:${tpl.color}">
                <span class="wtt-name">${esc(tpl.label)}</span>
                ${tr.subName ? `<span class="wtt-sub">${esc(tr.subName)}</span>` : ''}
                <div class="wtt-arrows">
                  ${picks.map(p => `<span class="wtt-dot ${p === 0 ? 'up' : 'dn'}">${ico(p === 0 ? 'up' : 'down', 'xs')}</span>`).join('')}
                </div>
              </button>
            `;
          }).join('')}
        </div>

        ${tracksToRender.map(tr => renderTrackBoard(jet, tr, choicesMap, buildObj.reasons)).join('')}
      </div>

      <!-- Equipamiento (Mods Nv. 5) + Habilidades y Armamento -->
      <div class="wb-bottom-grid">
        <div class="wb-panel">
          <h4>Equipamiento Recomendado (Mods Nv. 5)</h4>
          ${renderModCard(mod1, 'Ranura 1')}
          ${renderModCard(mod2, 'Ranura 2')}
          ${renderModCard(modAlt, 'Alternativa', true)}
        </div>

        <div class="wb-panel">
          <h4>Habilidades y Armamento</h4>
          ${jet.active ? `
            <div class="wb-ab-card">
              <div class="wb-ab-head">
                <span class="wb-ab-tag act">Activa</span>
                <span class="wb-ab-name">${esc(jet.active.name)}</span>
              </div>
              <p class="wb-ab-desc">${esc(jet.active.desc)}</p>
            </div>
          ` : ''}
          ${jet.passive ? `
            <div class="wb-ab-card">
              <div class="wb-ab-head">
                <span class="wb-ab-tag pas">Pasiva</span>
                <span class="wb-ab-name">${esc(jet.passive.name)}</span>
              </div>
              <p class="wb-ab-desc">${esc(jet.passive.desc)}</p>
            </div>
          ` : ''}
          <div class="wb-weapons">${weaponsHtml}</div>
        </div>
      </div>
    `;

    // Bind Workbench events
    document.getElementById('wbCloseBtn').addEventListener('click', closeWorkbench);

    const wbOwnBtn = document.getElementById('wbOwnBtn');
    if (wbOwnBtn) {
      wbOwnBtn.addEventListener('click', () => {
        toggleOwnedJet(jet.id);
        showToast(ownedJets.has(jet.id) ? jet.display + ' añadido a Mi Hangar' : jet.display + ' quitado de Mi Hangar');
      });
    }

    const saveBtn = document.getElementById('wbSaveBtn');
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        savedBuilds[savedKey(jet.id, state.mode)] = JSON.parse(JSON.stringify(choicesMap));
        saveSavedBuilds(savedBuilds);
        if (!ownedJets.has(jet.id)) {
          ownedJets.add(jet.id);
          saveOwnedSet(ownedJets);
          updateHangarPillCount();
        }
        renderRoster();
        renderWorkbench();
        showToast('Build guardada para ' + jet.display + ' (' + DATA.modes[state.mode].short + ')');
      });
    }

    const resetBtn = document.getElementById('wbResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        delete savedBuilds[savedKey(jet.id, state.mode)];
        saveSavedBuilds(savedBuilds);
        state.customChoices = null;
        state.isCustom = false;
        renderRoster();
        renderWorkbench();
        showToast('Build recomendada restaurada');
      });
    }

    document.getElementById('wbCopyLinkBtn').addEventListener('click', () => {
      const url = location.origin + location.pathname + `#builds/${jet.id}/${state.mode}`;
      navigator.clipboard?.writeText(url)
        .then(() => showToast('Enlace de ' + jet.display + ' copiado'))
        .catch(() => showToast(url));
    });

    document.getElementById('wbCopyTextBtn').addEventListener('click', () => {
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
      const txt = lines.join('\n');
      navigator.clipboard?.writeText(txt)
        .then(() => showToast('Build de ' + jet.display + ' copiada al portapapeles'))
        .catch(() => showToast('No se pudo copiar automáticamente'));
    });

    wb.querySelectorAll('.wb-tm-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.mode = btn.dataset.wbMode;
        state.wbStyle = 'optimo';
        loadSavedIntoState(jet);
        syncUrlHash();
        renderAll();
      });
    });

    wb.querySelectorAll('.wb-style-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        state.wbStyle = btn.dataset.wbStyle;
        state.customChoices = null;
        state.isCustom = false;
        renderWorkbench();
      });
    });

    document.getElementById('wbToggleAllTracks').addEventListener('click', () => {
      state.wbShowAllTracks = !state.wbShowAllTracks;
      renderWorkbench();
    });

    const chipsBtn = document.getElementById('wbToggleChips');
    if (chipsBtn) {
      chipsBtn.addEventListener('click', () => {
        state.wbShowAllChips = !state.wbShowAllChips;
        renderWorkbench();
      });
    }

    wb.querySelectorAll('.wb-track-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        state.wbTrack = btn.dataset.selectTrack;
        state.wbShowAllTracks = false;
        renderWorkbench();
      });
    });

    wb.querySelectorAll('.wtb-node').forEach(btn => {
      btn.addEventListener('click', () => {
        const trType = btn.dataset.track;
        const lvIdx = Number(btn.dataset.lv);
        const opt = Number(btn.dataset.opt);
        if (!state.customChoices) {
          state.customChoices = JSON.parse(JSON.stringify(getActiveBuildObj(jet).choices));
        }
        state.customChoices[trType][lvIdx] = opt;
        state.isCustom = true;
        renderWorkbench();
      });
    });
  }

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
