function wireControllerClose(controllerWindow, { closeAudience, quit }) {
  controllerWindow.once('closed', () => {
    closeAudience();
    quit();
  });
}

module.exports = { wireControllerClose };
