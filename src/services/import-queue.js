class ImportQueue {
  constructor() {
    this.tail = Promise.resolve();
    this.pending = 0;
  }

  add(job) {
    if (typeof job !== 'function') throw new TypeError('import job must be a function');
    this.pending += 1;
    const result = this.tail.then(job, job);
    const tracked = result.finally(() => { this.pending -= 1; });
    this.tail = tracked.catch(() => undefined);
    return tracked;
  }

  isBusy() {
    return this.pending > 0;
  }
}

module.exports = { ImportQueue };
