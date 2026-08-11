const { filterItems } = require('../domain/search');

function element(document, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatMeta(item) {
  const page = item.page ? `page ${item.page}` : 'loose image';
  return `${item.source} · ${page}`;
}

function progressText(progress) {
  const { summary = {} } = progress;
  const label = progress.phase === 'analysing' ? 'Analysing' : 'Extracting';
  const position = progress.pages
    ? `${label} · Page ${progress.page} of ${progress.pages}`
    : `${label} · Image ${progress.index} of ${progress.total}`;
  const added = summary.added ?? summary.extracted ?? 0;
  const held = summary.held ?? summary.decorative ?? 0;
  return `${position} · ${added} added · ${summary.needsReview || 0} review · ${held} held · ${summary.duplicates || 0} duplicates · ${summary.unsupported || 0} unsupported`;
}

function createControllerApp({ document, api, confirm = globalThis.confirm, prompt = globalThis.prompt }) {
  const refs = {};
  const state = {
    items: [], folders: [], rules: [], batches: [], counts: {}, importing: false,
    selectedId: null, query: '', view: 'all', folderId: null, marked: new Set(),
  };

  function getRefs() {
    for (const id of [
      'add-images', 'batch-actions', 'batch-add-tags', 'batch-combine', 'batch-count', 'batch-folder', 'batch-move',
      'background-mode', 'batch-clear', 'batch-remove', 'batch-reviewed', 'batch-select-all', 'batch-star', 'batch-tags', 'batch-unstar', 'blank',
      'cancel-clear', 'cancel-remove', 'clear-confirmation', 'clear-counts', 'clear-library',
      'clear-sheet', 'close-settings', 'confirm-clear', 'count', 'delete', 'delete-folder',
      'discard-held', 'empty-state', 'folder-parent', 'folder-tools', 'folder-tree', 'gallery',
      'held-actions', 'import-pdf', 'inspector-content', 'inspector-empty', 'item-folder',
      'keep-held', 'learn-area', 'learn-aspect', 'learn-coverage', 'learn-distance', 'learn-scope', 'learn-short-edge',
      'library-counts', 'library-heading', 'library-settings',
      'manage-rules', 'mark-reviewed', 'metadata', 'move-folder', 'new-folder', 'normal-actions',
      'progress-bar', 'remove-learn-decoration', 'remove-learn-empty', 'remove-learn-size', 'remove-only', 'remove-sheet',
      'remove-title', 'rename', 'rename-folder', 'rename-form', 'reopen-audience', 'reset-learning',
      'rotate', 'rules-list', 'rules-panel', 'search', 'selected-image', 'selected-preview',
      'selected-title', 'selection-kind', 'settings-sheet', 'star-selected', 'status', 'tag-list',
      'tags', 'tags-form', 'title-candidates', 'view-all', 'view-eyebrow', 'view-held',
      'view-review', 'view-starred', 'view-unfiled',
    ]) refs[id] = document.getElementById(id);
  }

  function selected() { return state.items.find((item) => item.id === state.selectedId) || null; }
  function active(item) { return (item.state || 'active') === 'active'; }
  function showStatus(message) { refs.status.textContent = message; }

  async function action(operation, failureMessage) {
    try {
      const result = await operation();
      if (result?.items && result?.folders) loadCatalog(result);
      return result;
    } catch (error) {
      showStatus(`${failureMessage}: ${error.message}`);
      return null;
    }
  }

  function descendants(folderId) {
    const result = new Set([folderId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const folder of state.folders) if (folder.parentId && result.has(folder.parentId) && !result.has(folder.id)) {
        result.add(folder.id); changed = true;
      }
    }
    return result;
  }

  function viewItems() {
    let values = state.items;
    if (state.view === 'held') values = values.filter((item) => !active(item));
    else {
      values = values.filter(active);
      if (state.view === 'starred') values = values.filter((item) => item.starred);
      if (state.view === 'review') values = values.filter((item) => item.reviewState === 'needs-metadata');
      if (state.view === 'unfiled') values = values.filter((item) => !item.folderId);
      if (state.view === 'folder' && state.folderId) {
        const allowed = descendants(state.folderId);
        values = values.filter((item) => item.folderId && allowed.has(item.folderId));
      }
    }
    return filterItems(values, state.query);
  }

  function appendFolderOptions(select, { includeUnfiled = true, excluded = new Set() } = {}) {
    const previous = select.value;
    select.replaceChildren();
    if (includeUnfiled) {
      const option = element(document, 'option', null, 'Unfiled'); option.value = ''; select.append(option);
    }
    const walk = (parentId, depth) => {
      for (const folder of state.folders.filter((value) => value.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name))) {
        if (!excluded.has(folder.id)) {
          const option = element(document, 'option', null, `${'— '.repeat(depth)}${folder.name}`);
          option.value = folder.id; select.append(option);
          walk(folder.id, depth + 1);
        }
      }
    };
    walk(null, 0);
    if ([...select.options].some((option) => option.value === previous)) select.value = previous;
  }

  function renderFolders() {
    refs['folder-tree'].replaceChildren();
    const walk = (parentId, depth) => {
      for (const folder of state.folders.filter((value) => value.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name))) {
        const button = element(document, 'button', `folder-node${state.view === 'folder' && state.folderId === folder.id ? ' selected' : ''}`);
        button.type = 'button'; button.style.paddingLeft = `${10 + depth * 16}px`; button.dataset.id = folder.id;
        button.append(element(document, 'span', null, '▸'), element(document, 'span', 'folder-name', folder.name));
        const count = state.items.filter((item) => active(item) && item.folderId === folder.id).length;
        button.append(element(document, 'span', 'nav-count', String(count)));
        button.addEventListener('click', () => { state.view = 'folder'; state.folderId = folder.id; state.selectedId = null; renderAll(); });
        refs['folder-tree'].append(button);
        walk(folder.id, depth + 1);
      }
    };
    walk(null, 0);
    refs['folder-tools'].hidden = state.view !== 'folder' || !state.folderId;
    appendFolderOptions(refs['folder-parent'], { excluded: state.folderId ? descendants(state.folderId) : new Set() });
    const folder = state.folders.find(({ id }) => id === state.folderId);
    refs['folder-parent'].value = folder?.parentId || '';
    appendFolderOptions(refs['batch-folder']);
  }

  function renderNavigation() {
    const counts = {
      all: state.items.filter(active).length,
      starred: state.items.filter((item) => active(item) && item.starred).length,
      review: state.items.filter((item) => active(item) && item.reviewState === 'needs-metadata').length,
      held: state.items.filter((item) => !active(item)).length,
      unfiled: state.items.filter((item) => active(item) && !item.folderId).length,
    };
    for (const [view, id] of [['all', 'view-all'], ['starred', 'view-starred'], ['review', 'view-review'], ['held', 'view-held'], ['unfiled', 'view-unfiled']]) {
      refs[id].classList.toggle('selected', state.view === view);
      refs[id].querySelector('.nav-count').textContent = String(counts[view]);
    }
    renderFolders();
  }

  function renderInspector() {
    const item = selected();
    refs['inspector-empty'].hidden = Boolean(item);
    refs['inspector-content'].hidden = !item;
    if (!item) return;
    const isHeld = !active(item);
    refs['selection-kind'].textContent = isHeld ? 'Held from import' : 'Selected artwork';
    refs['selected-title'].textContent = item.title;
    refs.rename.value = item.title;
    refs['selected-image'].src = item.imageUrl;
    refs['selected-image'].alt = item.title;
    refs['selected-image'].style.transform = `rotate(${item.rotation || 0}deg)`;
    refs['background-mode'].value = item.backgroundMode || 'original';
    refs['selected-preview'].classList.toggle('transparent-background', item.backgroundMode === 'transparent');
    refs['star-selected'].textContent = item.starred ? '★' : '☆';
    refs['star-selected'].setAttribute('aria-label', item.starred ? 'Unstar image' : 'Star image');
    refs.tags.value = (item.tags || []).join(', ');
    refs['tag-list'].replaceChildren(...(item.tags || []).map((tag) => element(document, 'span', 'tag', tag)));
    const confirmedTags = new Set((item.tags || []).map((tag) => tag.toLocaleLowerCase()));
    for (const suggestion of item.tagSuggestions || []) {
      if (confirmedTags.has(suggestion.toLocaleLowerCase())) continue;
      const button = element(document, 'button', 'tag tag-suggestion', `+ ${suggestion}`);
      button.type = 'button';
      button.title = `Accept suggested tag “${suggestion}”`;
      button.addEventListener('click', () => action(
        () => api.setTags(item.id, [...(item.tags || []), suggestion]),
        'Could not accept suggested tag',
      ));
      refs['tag-list'].append(button);
    }
    refs['title-candidates'].replaceChildren();
    for (const candidate of item.titleCandidates || []) {
      const button = element(document, 'button', 'candidate', `${candidate.value} · ${candidate.reason}`);
      button.type = 'button'; button.addEventListener('click', () => action(() => api.rename(item.id, candidate.value), 'Could not use title'));
      refs['title-candidates'].append(button);
    }
    appendFolderOptions(refs['item-folder']);
    refs['item-folder'].value = item.folderId || item.intendedFolderId || '';
    refs.metadata.replaceChildren();
    const values = [
      ['Source', item.source], ['Location', item.page ? `Page ${item.page}, image ${item.imageNumber}` : 'Loose image'],
      ['Size', `${item.width} × ${item.height}px`], ['Rotation', `${item.rotation || 0}°`],
      ['Folder', item.folderPath || 'Unfiled'], ['Status', isHeld ? 'Held by import rule' : item.reviewState === 'needs-metadata' ? 'Needs review' : 'Reviewed'],
    ];
    for (const [label, value] of values) refs.metadata.append(element(document, 'dt', null, label), element(document, 'dd', null, value));
    refs['normal-actions'].hidden = isHeld;
    refs['held-actions'].hidden = !isHeld;
    refs['selected-preview'].disabled = isHeld;
    refs['rename-form'].hidden = false;
    refs['tags-form'].hidden = false;
  }

  function renderBatch() {
    for (const id of [...state.marked]) if (!state.items.some((item) => item.id === id)) state.marked.delete(id);
    refs['batch-actions'].hidden = state.marked.size === 0;
    refs['batch-count'].textContent = `${state.marked.size} selected`;
    const markedItems = [...state.marked].map((id) => state.items.find((item) => item.id === id)).filter(Boolean);
    refs['batch-combine'].disabled = state.importing || markedItems.length < 2 || markedItems.some((item) => !active(item));
  }

  function renderGallery() {
    const visible = viewItems();
    refs.gallery.replaceChildren();
    for (const item of visible) {
      const shell = element(document, 'article', `card-shell${item.id === state.selectedId ? ' selected' : ''}`);
      const select = element(document, 'input', 'card-select');
      select.type = 'checkbox'; select.checked = state.marked.has(item.id); select.setAttribute('aria-label', `Select ${item.title}`);
      select.addEventListener('change', () => { select.checked ? state.marked.add(item.id) : state.marked.delete(item.id); renderGallery(); });
      const star = element(document, 'button', 'card-star', item.starred ? '★' : '☆');
      star.type = 'button'; star.setAttribute('aria-label', item.starred ? `Unstar ${item.title}` : `Star ${item.title}`);
      star.addEventListener('click', () => action(() => api.setStarred([item.id], !item.starred), 'Could not change star'));
      const card = element(document, 'button', `image-card${item.id === state.selectedId ? ' selected' : ''}`);
      card.type = 'button'; card.dataset.id = item.id; card.setAttribute('aria-label', `${active(item) ? 'Present' : 'Inspect'} ${item.title}`);
      const imageShell = element(document, 'span', `card-image${item.backgroundMode === 'transparent' ? ' transparent-background' : ''}`);
      const image = element(document, 'img'); image.src = item.thumbUrl; image.alt = ''; image.loading = 'lazy'; imageShell.append(image);
      const copy = element(document, 'span', 'card-copy');
      copy.append(element(document, 'span', 'card-title', item.title), element(document, 'span', 'card-meta', formatMeta(item)));
      if (item.reviewState === 'needs-metadata') copy.append(element(document, 'span', 'card-badge', 'Needs review'));
      if (!active(item)) copy.append(element(document, 'span', 'card-badge held', 'Held'));
      card.append(imageShell, copy);
      card.addEventListener('click', () => { state.selectedId = item.id; renderAll(); if (active(item)) action(() => api.present(item.id), 'Could not present image'); });
      shell.append(select);
      if (state.marked.has(item.id)) shell.append(element(document, 'span', 'selection-order', String([...state.marked].indexOf(item.id) + 1)));
      shell.append(star, card); refs.gallery.append(shell);
    }
    refs.count.textContent = `${visible.length} ${visible.length === 1 ? 'image' : 'images'}`;
    refs['empty-state'].hidden = visible.length > 0;
    if (!visible.length) refs['empty-state'].querySelector('h2').textContent = state.items.length ? 'No matching artwork' : 'No artwork yet';
    renderBatch(); renderInspector();
  }

  function renderHeading() {
    const names = { all: 'All Images', starred: 'Starred', review: 'Needs Review', held: 'Held from Imports', unfiled: 'Unfiled' };
    const folder = state.folders.find(({ id }) => id === state.folderId);
    refs['library-heading'].textContent = state.view === 'folder' ? folder?.name || 'Folder' : names[state.view] || 'All Images';
    refs['view-eyebrow'].textContent = state.view === 'folder' ? 'Folder' : 'Library';
  }

  function renderRules() {
    refs['rules-list'].replaceChildren();
    for (const rule of state.rules) {
      const row = element(document, 'div', 'rule-row');
      const copy = element(document, 'div'); copy.append(element(document, 'strong', null, rule.name), element(document, 'small', null, `${rule.matchCount || 0} matches · ${rule.scope?.type || 'global'}`));
      const edit = element(document, 'button', 'rule-edit', 'Edit'); edit.type = 'button';
      edit.addEventListener('click', () => {
        if (rule.type === 'size') {
          const shortEdge = prompt?.('Maximum short edge in pixels', String(rule.parameters.maxShortEdge));
          if (shortEdge === null || shortEdge === undefined) return;
          const area = prompt?.('Maximum total pixel area', String(rule.parameters.maxArea));
          if (area === null || area === undefined) return;
          const maxShortEdge = Number(shortEdge); const maxArea = Number(area);
          if (!Number.isInteger(maxShortEdge) || maxShortEdge < 1 || !Number.isInteger(maxArea) || maxArea < 1) {
            showStatus('Rule thresholds must be positive whole numbers.'); return;
          }
          action(() => api.updateRule(rule.id, { parameters: { ...rule.parameters, maxShortEdge, maxArea } }), 'Could not update rule');
        } else if (rule.type === 'empty') {
          const coverage = prompt?.('Maximum meaningful content (%)', String(rule.parameters.maxContentCoverage * 100));
          if (coverage === null || coverage === undefined) return;
          const coveragePercent = Number(coverage);
          if (!Number.isFinite(coveragePercent) || coveragePercent < 0 || coveragePercent > 100) {
            showStatus('Content coverage must be between 0 and 100%.'); return;
          }
          action(() => api.updateRule(rule.id, {
            parameters: { ...rule.parameters, maxContentCoverage: coveragePercent / 100 },
          }), 'Could not update rule');
        } else {
          const distance = prompt?.('Maximum perceptual difference (0–64)', String(rule.parameters.maxHammingDistance));
          if (distance === null || distance === undefined) return;
          const tolerance = prompt?.('Maximum aspect-ratio variance (%)', String(Math.round(rule.parameters.aspectTolerance * 100)));
          if (tolerance === null || tolerance === undefined) return;
          const maxHammingDistance = Number(distance); const tolerancePercent = Number(tolerance);
          if (!Number.isInteger(maxHammingDistance) || maxHammingDistance < 0 || maxHammingDistance > 64
            || !Number.isFinite(tolerancePercent) || tolerancePercent < 0) {
            showStatus('Rule thresholds are invalid.'); return;
          }
          action(() => api.updateRule(rule.id, { parameters: { ...rule.parameters, maxHammingDistance, aspectTolerance: tolerancePercent / 100 } }), 'Could not update rule');
        }
      });
      const toggle = element(document, 'button', null, rule.enabled ? 'Disable' : 'Enable'); toggle.type = 'button';
      toggle.addEventListener('click', () => action(() => api.updateRule(rule.id, { enabled: !rule.enabled }), 'Could not update rule'));
      const remove = element(document, 'button', 'danger-text', 'Delete'); remove.type = 'button';
      remove.addEventListener('click', () => { if (confirm(`Delete import rule “${rule.name}”?`)) action(() => api.deleteRule(rule.id), 'Could not delete rule'); });
      row.append(copy, edit, toggle, remove); refs['rules-list'].append(row);
    }
  }

  function renderAll() {
    renderNavigation(); renderHeading(); renderGallery(); renderRules();
    refs['library-counts'].textContent = `${state.counts.images ?? state.items.length} images · ${state.folders.length} folders · ${state.items.filter((item) => !active(item)).length} held`;
    const held = state.items.filter((item) => !active(item)).length;
    const stars = state.items.filter((item) => item.starred).length;
    const tags = state.items.reduce((total, item) => total + (item.tags || []).length, 0);
    const plural = (count, singular, pluralWord = `${singular}s`) => `${count} ${count === 1 ? singular : pluralWord}`;
    refs['clear-counts'].textContent = `This removes ${state.items.length} managed images (${plural(held, 'held')}), ${plural(state.folders.length, 'folder')}, ${plural(stars, 'star')}, ${plural(tags, 'confirmed tag')}, and ${plural(state.batches.length, 'import batch', 'import batches')}.`;
    for (const control of [refs.delete, refs['discard-held'], refs['clear-library'], refs['delete-folder'], refs['batch-remove']]) if (control) control.disabled = state.importing;
  }

  function loadCatalog(payload) {
    state.items = Array.isArray(payload?.items) ? payload.items : [];
    state.folders = Array.isArray(payload?.folders) ? payload.folders : [];
    state.rules = Array.isArray(payload?.rules) ? payload.rules : [];
    state.batches = Array.isArray(payload?.batches) ? payload.batches : [];
    state.counts = payload?.counts || {};
    state.importing = Boolean(payload?.importing);
    if (state.selectedId && !state.items.some((item) => item.id === state.selectedId)) state.selectedId = null;
    if (state.folderId && !state.folders.some((folder) => folder.id === state.folderId)) { state.folderId = null; state.view = 'all'; }
    renderAll();
    if (payload?.warning) showStatus(payload.warning);
  }

  async function rotate() {
    const item = selected(); if (!item || !active(item)) return;
    await action(() => api.rotate(item.id), 'Could not rotate image');
  }

  function setView(view) { state.view = view; state.folderId = null; state.selectedId = null; renderAll(); }
  function currentImportParent() { return state.view === 'folder' ? state.folderId : null; }
  function hideRemove() { refs['remove-sheet'].hidden = true; }

  function bind() {
    refs.search.addEventListener('input', () => { state.query = refs.search.value; renderGallery(); });
    for (const id of ['view-all', 'view-starred', 'view-review', 'view-held', 'view-unfiled']) refs[id].addEventListener('click', () => setView(refs[id].dataset.view));
    refs['import-pdf'].addEventListener('click', () => action(() => api.importPdf(currentImportParent()), 'PDF import failed'));
    refs['add-images'].addEventListener('click', () => action(() => api.addImages(currentImportParent()), 'Image import failed'));
    refs.blank.addEventListener('click', () => action(() => api.blank(), 'Could not blank TV'));
    refs['reopen-audience'].addEventListener('click', () => action(() => api.reopenAudience(), 'Could not open TV window'));
    refs.rotate.addEventListener('click', rotate); refs['selected-preview'].addEventListener('click', rotate);
    refs['rename-form'].addEventListener('submit', (event) => { event.preventDefault(); const item = selected(); const title = refs.rename.value.replace(/\s+/g, ' ').trim(); if (item && title) action(() => api.rename(item.id, title), 'Could not rename image'); });
    refs['background-mode'].addEventListener('change', () => { const item = selected(); if (item) action(() => api.setImageBackground(item.id, refs['background-mode'].value), 'Could not change image background'); });
    refs['tags-form'].addEventListener('submit', (event) => { event.preventDefault(); const item = selected(); if (item) action(() => api.setTags(item.id, refs.tags.value.split(',').map((tag) => tag.trim()).filter(Boolean)), 'Could not save tags'); });
    refs['star-selected'].addEventListener('click', () => { const item = selected(); if (item) action(() => api.setStarred([item.id], !item.starred), 'Could not change star'); });
    refs['item-folder'].addEventListener('change', () => { const item = selected(); if (item && active(item)) action(() => api.moveItems([item.id], refs['item-folder'].value || null), 'Could not move image'); });
    refs['mark-reviewed'].addEventListener('click', () => { const item = selected(); if (item) action(() => api.markReviewed([item.id]), 'Could not mark reviewed'); });
    refs.delete.addEventListener('click', () => {
      const item = selected();
      if (item) {
        refs['remove-title'].textContent = `Remove “${item.title}”?`;
        refs['learn-short-edge'].value = String(Math.min(item.width, item.height));
        refs['learn-area'].value = String(item.width * item.height);
        refs['learn-coverage'].value = Number.isFinite(item.contentCoverage)
          ? String(Math.ceil(item.contentCoverage * 1000) / 10) : '';
        refs['learn-distance'].value = '8'; refs['learn-aspect'].value = '10';
        refs['remove-sheet'].hidden = false;
      }
    });
    refs['cancel-remove'].addEventListener('click', hideRemove);
    refs['remove-only'].addEventListener('click', () => { const item = selected(); hideRemove(); if (item) action(() => api.removeItem(item.id, { mode: 'remove-only' }), 'Could not remove image'); });
    const scopeFor = (item) => refs['learn-scope'].value === 'source' ? { type: 'source', source: item.source } : { type: 'global' };
    refs['remove-learn-size'].addEventListener('click', () => {
      const item = selected(); if (!item) return;
      const maxShortEdge = Number(refs['learn-short-edge'].value); const maxArea = Number(refs['learn-area'].value);
      if (!Number.isInteger(maxShortEdge) || maxShortEdge < 1 || !Number.isInteger(maxArea) || maxArea < 1) {
        showStatus('Small-image thresholds must be positive whole numbers.'); return;
      }
      hideRemove();
      action(() => api.removeItem(item.id, {
        mode: 'remove-and-learn', ruleType: 'size', scope: scopeFor(item), parameters: { maxShortEdge, maxArea },
      }), 'Could not remove and learn');
    });
    refs['remove-learn-empty'].addEventListener('click', () => {
      const item = selected(); if (!item) return;
      const rawCoverage = refs['learn-coverage'].value.trim();
      const coveragePercent = rawCoverage ? Number(rawCoverage) : null;
      if (coveragePercent !== null && (!Number.isFinite(coveragePercent) || coveragePercent < 0 || coveragePercent > 100)) {
        showStatus('Content coverage must be between 0 and 100%.'); return;
      }
      hideRemove();
      action(() => api.removeItem(item.id, {
        mode: 'remove-and-learn', ruleType: 'empty', scope: scopeFor(item),
        parameters: coveragePercent === null ? {} : { maxContentCoverage: coveragePercent / 100 },
      }), 'Could not remove and learn');
    });
    refs['remove-learn-decoration'].addEventListener('click', () => {
      const item = selected(); if (!item) return;
      const maxHammingDistance = Number(refs['learn-distance'].value); const aspectPercent = Number(refs['learn-aspect'].value);
      if (!Number.isInteger(maxHammingDistance) || maxHammingDistance < 0 || maxHammingDistance > 64
        || !Number.isFinite(aspectPercent) || aspectPercent < 0) {
        showStatus('Decoration thresholds are invalid.'); return;
      }
      hideRemove();
      action(() => api.removeItem(item.id, {
        mode: 'remove-and-learn', ruleType: 'decoration', scope: scopeFor(item),
        parameters: { maxHammingDistance, aspectTolerance: aspectPercent / 100 },
      }), 'Could not remove and learn');
    });
    refs['keep-held'].addEventListener('click', () => { const item = selected(); if (item) action(() => api.keepHeld(item.id), 'Could not keep image'); });
    refs['discard-held'].addEventListener('click', () => { const item = selected(); if (item && confirm(`Discard “${item.title}”?`)) action(() => api.discardHeld(item.id), 'Could not discard image'); });

    refs['new-folder'].addEventListener('click', () => { const name = prompt?.('Folder name'); if (name) action(() => api.createFolder(name, state.view === 'folder' ? state.folderId : null), 'Could not create folder'); });
    refs['rename-folder'].addEventListener('click', () => { const folder = state.folders.find(({ id }) => id === state.folderId); const name = folder && prompt?.('Rename folder', folder.name); if (folder && name) action(() => api.renameFolder(folder.id, name), 'Could not rename folder'); });
    refs['move-folder'].addEventListener('click', () => { if (state.folderId) action(() => api.moveFolder(state.folderId, refs['folder-parent'].value || null), 'Could not move folder'); });
    refs['delete-folder'].addEventListener('click', () => { const folder = state.folders.find(({ id }) => id === state.folderId); if (folder && confirm(`Delete “${folder.name}” and its subfolders? Images will move to Unfiled.`)) action(() => api.deleteFolder(folder.id), 'Could not delete folder'); });

    refs['batch-move'].addEventListener('click', () => action(() => api.moveItems([...state.marked], refs['batch-folder'].value || null), 'Could not move images'));
    refs['batch-select-all'].addEventListener('click', () => { for (const item of viewItems()) state.marked.add(item.id); renderGallery(); });
    refs['batch-clear'].addEventListener('click', () => { state.marked.clear(); renderGallery(); });
    refs['batch-star'].addEventListener('click', () => action(() => api.setStarred([...state.marked], true), 'Could not star images'));
    refs['batch-unstar'].addEventListener('click', () => action(() => api.setStarred([...state.marked], false), 'Could not unstar images'));
    refs['batch-reviewed'].addEventListener('click', () => action(() => api.markReviewed([...state.marked]), 'Could not mark images reviewed'));
    refs['batch-add-tags'].addEventListener('click', async () => { const tags = refs['batch-tags'].value.split(',').map((tag) => tag.trim()).filter(Boolean); for (const id of state.marked) { const item = state.items.find((value) => value.id === id); await action(() => api.setTags(id, [...(item.tags || []), ...tags]), 'Could not add tags'); } });
    refs['batch-combine'].addEventListener('click', async () => {
      const ids = [...state.marked];
      const result = await action(() => api.combineItems(ids), 'Could not combine images');
      if (result === null) return;
      state.marked.clear();
      state.selectedId = result.combinedId || null;
      renderAll();
      showStatus(result.combinationStatus === 'duplicate' ? 'That combined image already exists.' : `Combined ${ids.length} images.`);
    });
    refs['batch-remove'].addEventListener('click', async () => {
      const ids = [...state.marked];
      if (!confirm(`Remove ${ids.length} selected images?`)) return;
      const result = await action(() => api.removeItems(ids), 'Could not remove images');
      if (result !== null) { state.marked.clear(); renderGallery(); }
    });

    refs['library-settings'].addEventListener('click', () => { refs['settings-sheet'].hidden = false; });
    refs['close-settings'].addEventListener('click', () => { refs['settings-sheet'].hidden = true; });
    refs['manage-rules'].addEventListener('click', () => { refs['rules-panel'].hidden = !refs['rules-panel'].hidden; });
    refs['reset-learning'].addEventListener('click', () => { if (confirm('Reset all import learning and restore the default small-PDF rule?')) action(() => api.resetImportLearning(), 'Could not reset learning'); });
    refs['clear-library'].addEventListener('click', () => { refs['clear-sheet'].hidden = false; refs['clear-confirmation'].value = ''; refs['confirm-clear'].disabled = true; });
    refs['cancel-clear'].addEventListener('click', () => { refs['clear-sheet'].hidden = true; });
    refs['clear-confirmation'].addEventListener('input', () => { refs['confirm-clear'].disabled = refs['clear-confirmation'].value !== 'CLEAR'; });
    refs['confirm-clear'].addEventListener('click', async () => { if (refs['clear-confirmation'].value !== 'CLEAR') return; await action(() => api.clearLibrary('CLEAR'), 'Could not clear library'); refs['clear-sheet'].hidden = true; refs['settings-sheet'].hidden = true; });

    document.addEventListener('keydown', (event) => {
      const editing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName) || event.target?.isContentEditable;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); refs.search.focus(); refs.search.select(); }
      else if (!editing && event.key.toLowerCase() === 'r') { event.preventDefault(); rotate(); }
      else if (!editing && (event.key.toLowerCase() === 'b' || event.key === 'Escape')) { event.preventDefault(); action(() => api.blank(), 'Could not blank TV'); }
    });
  }

  async function start() {
    getRefs(); bind();
    api.onCatalog(loadCatalog);
    api.onImportProgress((progress) => {
      state.importing = true; showStatus(progressText(progress));
      const current = progress.page || progress.index || 0; const total = progress.pages || progress.total || 1;
      refs['progress-bar'].style.width = `${Math.max(0, Math.min(100, current / total * 100))}%`; renderAll();
    });
    api.onNotice((notice) => {
      state.importing = false;
      const counts = notice?.summary ? ` ${notice.summary.added || 0} added, ${notice.summary.needsReview || 0} need review, ${notice.summary.held || 0} held.` : '';
      showStatus(`${notice?.message || 'Ready.'}${counts}`); refs['progress-bar'].style.width = '0%'; renderAll();
    });
    loadCatalog(await api.getCatalog());
  }

  return { loadCatalog, renderGallery, start };
}

if (typeof window !== 'undefined' && window.gmGallery) window.addEventListener('DOMContentLoaded', () => createControllerApp({ document: window.document, api: window.gmGallery }).start());

module.exports = { createControllerApp, formatMeta, progressText };
