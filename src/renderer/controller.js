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
  const position = progress.pages
    ? `Page ${progress.page} of ${progress.pages}`
    : `Image ${progress.index} of ${progress.total}`;
  return `${position} · ${summary.extracted || 0} added · ${summary.duplicates || 0} duplicates · ${summary.decorative || 0} small · ${summary.unsupported || 0} unsupported`;
}

function createControllerApp({ document, api, confirm = globalThis.confirm }) {
  const refs = {};
  const state = { items: [], selectedId: null, query: '' };

  function getRefs() {
    for (const id of [
      'add-images', 'blank', 'count', 'delete', 'empty-state', 'gallery', 'import-pdf',
      'inspector-content', 'inspector-empty', 'metadata', 'progress-bar', 'rename',
      'rename-form', 'reopen-audience', 'rotate', 'search', 'selected-image',
      'selected-preview', 'selected-title', 'status',
    ]) refs[id] = document.getElementById(id);
  }

  function selected() {
    return state.items.find((item) => item.id === state.selectedId) || null;
  }

  function showStatus(message) {
    refs.status.textContent = message;
  }

  function renderInspector() {
    const item = selected();
    refs['inspector-empty'].hidden = Boolean(item);
    refs['inspector-content'].hidden = !item;
    if (!item) return;
    refs['selected-title'].textContent = item.title;
    refs.rename.value = item.title;
    refs['selected-image'].src = item.imageUrl;
    refs['selected-image'].alt = item.title;
    refs['selected-image'].style.transform = `rotate(${item.rotation}deg)`;
    refs.metadata.replaceChildren();
    const values = [
      ['Source', item.source],
      ['Location', item.page ? `Page ${item.page}, image ${item.imageNumber}` : 'Loose image'],
      ['Size', `${item.width} × ${item.height}px`],
      ['Rotation', `${item.rotation}°`],
    ];
    for (const [label, value] of values) {
      refs.metadata.append(element(document, 'dt', null, label), element(document, 'dd', null, value));
    }
  }

  function renderGallery() {
    const visible = filterItems(state.items, state.query);
    refs.gallery.replaceChildren();
    for (const item of visible) {
      const card = element(document, 'button', `image-card${item.id === state.selectedId ? ' selected' : ''}`);
      card.type = 'button';
      card.dataset.id = item.id;
      card.setAttribute('aria-label', `Present ${item.title}`);
      const imageShell = element(document, 'span', 'card-image');
      const image = element(document, 'img');
      image.src = item.thumbUrl;
      image.alt = '';
      image.loading = 'lazy';
      imageShell.append(image);
      const copy = element(document, 'span', 'card-copy');
      copy.append(
        element(document, 'span', 'card-title', item.title),
        element(document, 'span', 'card-meta', formatMeta(item)),
      );
      card.append(imageShell, copy);
      card.addEventListener('click', () => present(item.id));
      refs.gallery.append(card);
    }
    refs.count.textContent = `${visible.length} ${visible.length === 1 ? 'image' : 'images'}`;
    refs['empty-state'].hidden = visible.length > 0;
    if (!visible.length) {
      refs['empty-state'].querySelector('h2').textContent = state.items.length ? 'No matching artwork' : 'No artwork yet';
    }
    renderInspector();
  }

  function loadCatalog(payload) {
    state.items = Array.isArray(payload?.items) ? payload.items : [];
    if (state.selectedId && !state.items.some((item) => item.id === state.selectedId)) state.selectedId = null;
    renderGallery();
    if (payload?.warning) showStatus(payload.warning);
  }

  async function action(operation, failureMessage) {
    try {
      return await operation();
    } catch (error) {
      showStatus(`${failureMessage}: ${error.message}`);
      return null;
    }
  }

  async function present(id) {
    state.selectedId = id;
    renderGallery();
    await action(() => api.present(id), 'Could not present image');
  }

  async function rotate() {
    const item = selected();
    if (!item) return;
    await action(() => api.rotate(item.id), 'Could not rotate image');
  }

  function bind() {
    refs.search.addEventListener('input', () => {
      state.query = refs.search.value;
      renderGallery();
    });
    refs['import-pdf'].addEventListener('click', () => action(() => api.importPdf(), 'PDF import failed'));
    refs['add-images'].addEventListener('click', () => action(() => api.addImages(), 'Image import failed'));
    refs.blank.addEventListener('click', () => action(() => api.blank(), 'Could not blank TV'));
    refs['reopen-audience'].addEventListener('click', () => action(() => api.reopenAudience(), 'Could not open TV window'));
    refs.rotate.addEventListener('click', rotate);
    refs['selected-preview'].addEventListener('click', rotate);
    refs['rename-form'].addEventListener('submit', async (event) => {
      event.preventDefault();
      const item = selected();
      const title = refs.rename.value.replace(/\s+/g, ' ').trim();
      if (item && title) await action(() => api.rename(item.id, title), 'Could not rename image');
    });
    refs.delete.addEventListener('click', async () => {
      const item = selected();
      if (!item || !confirm(`Remove “${item.title}” from GM Gallery?\n\nThe original PDF or image will not be changed.`)) return;
      await action(() => api.deleteItem(item.id), 'Could not delete image');
    });
    document.addEventListener('keydown', (event) => {
      const editing = ['INPUT', 'TEXTAREA'].includes(event.target?.tagName) || event.target?.isContentEditable;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        refs.search.focus();
        refs.search.select();
      } else if (!editing && event.key.toLowerCase() === 'r') {
        event.preventDefault();
        rotate();
      } else if (!editing && (event.key.toLowerCase() === 'b' || event.key === 'Escape')) {
        event.preventDefault();
        action(() => api.blank(), 'Could not blank TV');
      }
    });
  }

  async function start() {
    getRefs();
    bind();
    api.onCatalog(loadCatalog);
    api.onImportProgress((progress) => {
      showStatus(progressText(progress));
      const current = progress.page || progress.index || 0;
      const total = progress.pages || progress.total || 1;
      refs['progress-bar'].style.width = `${Math.max(0, Math.min(100, current / total * 100))}%`;
    });
    api.onNotice((notice) => {
      const counts = notice?.summary ? ` ${notice.summary.extracted || 0} added.` : '';
      showStatus(`${notice?.message || 'Ready.'}${counts}`);
      refs['progress-bar'].style.width = '0%';
    });
    loadCatalog(await api.getCatalog());
  }

  return { loadCatalog, renderGallery, start };
}

if (typeof window !== 'undefined' && window.gmGallery) {
  window.addEventListener('DOMContentLoaded', () => createControllerApp({ document: window.document, api: window.gmGallery }).start());
}

module.exports = { createControllerApp, formatMeta, progressText };
