function createAudienceApi(on, removeListener) {
  return Object.freeze({
    onState(callback) {
      if (typeof callback !== 'function') throw new TypeError('listener must be a function');
      const handler = (_event, state) => callback(state);
      on('audience:state', handler);
      return () => removeListener('audience:state', handler);
    },
  });
}

module.exports = { createAudienceApi };
