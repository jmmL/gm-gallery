const INITIAL_PRESENTATION = Object.freeze({
  itemId: null,
  url: null,
  rotation: 0,
  blank: true,
});

function normalizeRotation(value) {
  const rotation = Number(value) || 0;
  return ((rotation % 360) + 360) % 360;
}

function reducePresentation(state = INITIAL_PRESENTATION, action) {
  switch (action?.type) {
    case 'present':
      return {
        itemId: action.item.id,
        url: action.item.url,
        rotation: normalizeRotation(action.item.rotation),
        blank: false,
      };
    case 'rotate':
      if (!state.itemId) return state;
      return { ...state, rotation: normalizeRotation(state.rotation + 90), blank: false };
    case 'refresh':
      if (!state.itemId || state.itemId !== action.item.id) return state;
      return {
        ...state,
        url: action.item.url,
        rotation: normalizeRotation(action.item.rotation),
      };
    case 'blank':
      return { ...state, blank: true };
    default:
      return state;
  }
}

module.exports = { INITIAL_PRESENTATION, normalizeRotation, reducePresentation };
