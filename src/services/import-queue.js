class ImportQueue {
  constructor() {
    this.tail = Promise.resolve();
  }

  add(job) {
    if (typeof job !== 'function') throw new TypeError('import job must be a function');
    const result = this.tail.then(job, job);
    this.tail = result.catch(() => undefined);
    return result;
  }
}

module.exports = { ImportQueue };
