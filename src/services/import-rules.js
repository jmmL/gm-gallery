const { randomUUID } = require('node:crypto');
const { mkdir, open, readFile, rename } = require('node:fs/promises');
const path = require('node:path');
const { matchImportRules } = require('../domain/import-rules');

const VERSION = 1;
const SYSTEM_RULE_ID = '00000000-0000-4000-8000-000000000128';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/i;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function seedRule() {
  return {
    id: SYSTEM_RULE_ID,
    name: 'Small PDF assets',
    type: 'size',
    system: true,
    enabled: true,
    scope: { type: 'global' },
    kinds: ['pdf'],
    parameters: { maxShortEdge: 127, maxArea: 39_999 },
    exceptions: [],
    createdAt: new Date().toISOString(),
    matchCount: 0,
  };
}

function validateScope(scope) {
  if (!scope || !['global', 'source'].includes(scope.type)) throw new TypeError('invalid rule scope');
  if (scope.type === 'source' && (typeof scope.source !== 'string' || !scope.source.trim())) {
    throw new TypeError('source-scoped rules require a source');
  }
}

function validateRule(input) {
  const rule = clone(input);
  if (!UUID.test(rule.id)) throw new TypeError('rule id must be a UUID');
  if (typeof rule.name !== 'string' || !rule.name.trim() || rule.name.trim().length > 100) {
    throw new TypeError('rule name must be 1–100 characters');
  }
  if (!['size', 'empty', 'decoration'].includes(rule.type)) throw new TypeError('invalid rule type');
  if (typeof rule.enabled !== 'boolean') throw new TypeError('rule enabled state must be boolean');
  validateScope(rule.scope);
  if (!Array.isArray(rule.kinds) || !rule.kinds.length || rule.kinds.some((kind) => !['pdf', 'loose'].includes(kind))) {
    throw new TypeError('rule kinds must contain pdf or loose');
  }
  if (!rule.parameters || typeof rule.parameters !== 'object') throw new TypeError('rule parameters are required');
  if (rule.type === 'size') {
    if (!Number.isInteger(rule.parameters.maxShortEdge) || rule.parameters.maxShortEdge < 1
      || !Number.isInteger(rule.parameters.maxArea) || rule.parameters.maxArea < 1) {
      throw new TypeError('invalid size rule thresholds');
    }
  } else if (rule.type === 'empty') {
    if (!Number.isFinite(rule.parameters.maxContentCoverage)
      || rule.parameters.maxContentCoverage < 0 || rule.parameters.maxContentCoverage > 1) {
      throw new TypeError('invalid content coverage threshold');
    }
  } else if (!/^[0-9a-f]{16}$/i.test(rule.parameters.perceptualHash)
    || !(rule.parameters.aspectRatio > 0)
    || !Number.isInteger(rule.parameters.maxHammingDistance)
    || rule.parameters.maxHammingDistance < 0
    || !(rule.parameters.aspectTolerance >= 0)
    || ![null, 'top', 'bottom', 'left', 'right'].includes(rule.parameters.edge ?? null)) {
    throw new TypeError('invalid decoration rule parameters');
  }
  if (!Array.isArray(rule.exceptions) || rule.exceptions.some((hash) => !SHA256.test(hash))) {
    throw new TypeError('rule exceptions must be SHA-256 hashes');
  }
  if (typeof rule.createdAt !== 'string' || !rule.createdAt) throw new TypeError('rule creation time is required');
  if (!Number.isInteger(rule.matchCount) || rule.matchCount < 0) throw new TypeError('rule match count must be non-negative');
  rule.name = rule.name.trim();
  rule.exceptions = [...new Set(rule.exceptions.map((hash) => hash.toLowerCase()))];
  return rule;
}

function validateDocument(document) {
  if (!document || document.version !== VERSION || !Array.isArray(document.rules)) {
    throw new TypeError('unsupported or malformed import rules');
  }
  const rules = document.rules.map(validateRule);
  if (new Set(rules.map(({ id }) => id)).size !== rules.length) throw new TypeError('duplicate rule id');
  return rules;
}

class ImportRuleStore {
  constructor(rootDir, rules, warning = null) {
    this.rootDir = rootDir;
    this.rules = rules;
    this.warning = warning;
    this.filePath = path.join(rootDir, 'import-rules.json');
    this.tempPath = `${this.filePath}.tmp`;
  }

  static async open(rootDir) {
    await mkdir(rootDir, { recursive: true });
    const filePath = path.join(rootDir, 'import-rules.json');
    try {
      const rules = validateDocument(JSON.parse(await readFile(filePath, 'utf8')));
      return new ImportRuleStore(rootDir, rules);
    } catch (error) {
      if (error.code === 'ENOENT') {
        const store = new ImportRuleStore(rootDir, [seedRule()]);
        await store.persist();
        return store;
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const quarantine = path.join(rootDir, `import-rules.corrupt-${stamp}.json`);
      await rename(filePath, quarantine);
      const store = new ImportRuleStore(
        rootDir,
        [seedRule()],
        `The previous import rules were invalid and have been preserved as ${path.basename(quarantine)}.`,
      );
      await store.persist();
      return store;
    }
  }

  list() {
    return clone(this.rules);
  }

  find(id) {
    const rule = this.rules.find((candidate) => candidate.id === id);
    if (!rule) throw new Error('import rule not found');
    return rule;
  }

  async add(input) {
    const rule = validateRule({
      ...input,
      id: randomUUID(),
      system: false,
      exceptions: [],
      createdAt: new Date().toISOString(),
      matchCount: 0,
    });
    this.rules.push(rule);
    try {
      await this.persist();
    } catch (error) {
      this.rules.pop();
      throw error;
    }
    return clone(rule);
  }

  async update(id, changes) {
    const index = this.rules.findIndex((rule) => rule.id === id);
    if (index === -1) throw new Error('import rule not found');
    const previous = this.rules[index];
    const updated = validateRule({
      ...previous,
      ...changes,
      id: previous.id,
      type: previous.type,
      system: previous.system,
      createdAt: previous.createdAt,
      exceptions: previous.exceptions,
      matchCount: previous.matchCount,
    });
    this.rules[index] = updated;
    try {
      await this.persist();
    } catch (error) {
      this.rules[index] = previous;
      throw error;
    }
    return clone(updated);
  }

  async remove(id) {
    const index = this.rules.findIndex((rule) => rule.id === id);
    if (index === -1) return false;
    const [removed] = this.rules.splice(index, 1);
    try {
      await this.persist();
    } catch (error) {
      this.rules.splice(index, 0, removed);
      throw error;
    }
    return true;
  }

  async reset() {
    const previous = this.rules;
    this.rules = [seedRule()];
    try {
      await this.persist();
    } catch (error) {
      this.rules = previous;
      throw error;
    }
    return this.list();
  }

  async addException(id, hash) {
    if (!SHA256.test(hash)) throw new TypeError('exception must be a SHA-256 hash');
    const rule = this.find(id);
    if (!rule.exceptions.includes(hash.toLowerCase())) rule.exceptions.push(hash.toLowerCase());
    await this.persist();
    return clone(rule);
  }

  async match(candidate) {
    const rule = matchImportRules(this.rules, candidate);
    if (!rule) return null;
    rule.matchCount += 1;
    await this.persist();
    return clone(rule);
  }

  async persist() {
    const handle = await open(this.tempPath, 'w');
    try {
      await handle.writeFile(`${JSON.stringify({ version: VERSION, rules: this.rules }, null, 2)}\n`, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(this.tempPath, this.filePath);
  }
}

module.exports = { ImportRuleStore, SYSTEM_RULE_ID, VERSION, seedRule, validateRule };
