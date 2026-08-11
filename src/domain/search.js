function normalizeSearch(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function itemSearchText(item) {
  return normalizeSearch([
    item.title || '',
    item.source || '',
    `page ${item.page || ''}`,
    ...(Array.isArray(item.tags) ? item.tags : []),
    item.folderPath || '',
  ].join(' '));
}

function filterItems(items, query) {
  const terms = normalizeSearch(query).split(' ').filter(Boolean);
  if (!terms.length) return [...items];
  return items.filter((item) => {
    const haystack = itemSearchText(item);
    return terms.every((term) => haystack.includes(term));
  });
}

module.exports = { filterItems, itemSearchText, normalizeSearch };
