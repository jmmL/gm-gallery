function createAudienceApp({ document, api }) {
  function render(state) {
    const image = document.getElementById('audience-image');
    const blank = !state || state.blank || !state.url;
    image.hidden = blank;
    if (blank) {
      image.removeAttribute('src');
      return;
    }
    image.src = state.url;
    const rotation = ((Number(state.rotation) || 0) % 360 + 360) % 360;
    image.style.transform = `rotate(${rotation}deg)`;
    image.classList.toggle('quarter-turn', rotation === 90 || rotation === 270);
  }

  return {
    start() { return api.onState(render); },
    render,
  };
}

if (typeof window !== 'undefined' && window.gmAudience) {
  window.addEventListener('DOMContentLoaded', () => createAudienceApp({ document: window.document, api: window.gmAudience }).start());
}

module.exports = { createAudienceApp };
