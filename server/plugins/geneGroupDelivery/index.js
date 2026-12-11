const crypto = require('crypto');
const { stripIgnoredCharacters } = require('graphql');
const { EventEmitter } = require('events');

// Per-worker, release/process-local serialized LRU shared by approved report/tool queries.
// No disk or cross-release cache; variable validation only controls cache eligibility.
// Never substitute a different query, truncate an ID list, or cache a malformed
// input in place of Apollo's ordinary validation. List order/duplicates and all
// declared variable values participate in the key; a different selection has a different key.
const CACHEABLE_OPERATIONS = [
  'GeneGroupTables',
  'getAlleles',
  'getSplitSystemCombinations',
  'findTools',
  'GeneToolKitMostCommonlyUsed',
  'classicalAndInsertionAllelesByGene',
  'insertionsWithoutAllelesByGene',
  'transgenicConstructAllelesByGene',
  'alleleDiseaseVariantsByFBgn',
  'alleleDiseaseVariantsByFBhh',
];
const OPERATION_PATTERN = new RegExp(`\\bquery (${CACHEABLE_OPERATIONS.join('|')})\\(`);
const ENVELOPE_KEYS = new Set(['query', 'variables', 'operationName']);

const ID_PATTERNS = {
  FBgg: /^FBgg[0-9]{7}$/,
  FBal: /^FBal[0-9]{7}$/,
  FBgn: /^FBgn[0-9]{7}$/,
  FBhh: /^FBhh[0-9]{7}$/,
};

function isFlyBaseId(value, prefix) {
  return typeof value === 'string' && ID_PATTERNS[prefix].test(value);
}

function isOptionalBoolean(value) {
  return value === undefined || typeof value === 'boolean';
}

// Validate declared variables and return a canonical object containing ONLY the
// variables declared by this approved operation (so undeclared frontend extras
// like {fbgn, fbhh} hit the cache while random nonce keys cannot bust or bloat it).
function canonicalCacheVariables(operation, variables) {
  if (!variables || typeof variables !== 'object' || Array.isArray(variables)) return null;
  if (operation === 'GeneGroupTables') {
    return isFlyBaseId(variables.FBgg, 'FBgg') ? { FBgg: variables.FBgg } : null;
  }
  if (operation === 'getAlleles' || operation === 'getSplitSystemCombinations') {
    if (!Array.isArray(variables.fbal_ids) || variables.fbal_ids.length > 10000 ||
      !variables.fbal_ids.every(id => isFlyBaseId(id, 'FBal'))) return null;
    return { fbal_ids: variables.fbal_ids };
  }
  if (operation === 'findTools') {
    if (variables.gene != null && (typeof variables.gene !== 'string' || variables.gene.length > 512)) return null;
    const expression = variables.expression;
    const out = {};
    if (variables.gene !== undefined) out.gene = variables.gene;
    if (expression == null) {
      if (expression === null) out.expression = null;
      return out;
    }
    if (typeof expression !== 'object' || Array.isArray(expression)) return null;
    const fields = ['stage', 'stageq', 'anatomy', 'anatomyq', 'subcellular', 'subcellularq'];
    if (!Object.keys(expression).every(k => fields.includes(k) &&
      (expression[k] == null || (typeof expression[k] === 'string' && expression[k].length <= 512)))) return null;
    const canonExpr = {};
    for (const f of fields) {
      if (Object.prototype.hasOwnProperty.call(expression, f)) canonExpr[f] = expression[f];
    }
    out.expression = canonExpr;
    return out;
  }
  if (operation === 'GeneToolKitMostCommonlyUsed') {
    return isFlyBaseId(variables.geneId, 'FBgn') ? { geneId: variables.geneId } : null;
  }
  if (operation === 'classicalAndInsertionAllelesByGene') {
    if (!isFlyBaseId(variables.fbgn, 'FBgn') || !isOptionalBoolean(variables.isConstruct)) return null;
    return variables.isConstruct === undefined
      ? { fbgn: variables.fbgn }
      : { fbgn: variables.fbgn, isConstruct: variables.isConstruct };
  }
  if (operation === 'insertionsWithoutAllelesByGene' || operation === 'alleleDiseaseVariantsByFBgn') {
    return isFlyBaseId(variables.fbgn, 'FBgn') ? { fbgn: variables.fbgn } : null;
  }
  if (operation === 'transgenicConstructAllelesByGene') {
    if (!isFlyBaseId(variables.fbgn, 'FBgn') ||
      !isOptionalBoolean(variables.isConstruct) ||
      !isOptionalBoolean(variables.geneIsRegulatoryRegion)) return null;
    const out = { fbgn: variables.fbgn };
    if (variables.isConstruct !== undefined) out.isConstruct = variables.isConstruct;
    if (variables.geneIsRegulatoryRegion !== undefined) out.geneIsRegulatoryRegion = variables.geneIsRegulatoryRegion;
    return out;
  }
  if (operation === 'alleleDiseaseVariantsByFBhh') {
    return isFlyBaseId(variables.fbhh, 'FBhh') ? { fbhh: variables.fbhh } : null;
  }
  return null;
}

function createGeneGroupDelivery(documents, options = {}) {
  const maxBytes = options.maxBytes || 128 * 1024 * 1024;
  const maxEntries = options.maxEntries || 2048;
  const maxPending = options.maxPending || 16;
  const ttl = options.ttl || 24 * 60 * 60 * 1000;
  const now = options.now || Date.now;
  const approved = new Map();
  for (const source of documents) {
    const match = source.match(OPERATION_PATTERN);
    if (match) approved.set(stripIgnoredCharacters(source), match[1]);
  }
  const cache = new Map(), pending = new Map(); let bytes = 0;
  function entryBytes(key, body) { return key.length + body.length; }
  function remove(key) { const old = cache.get(key); if (old) bytes -= old.size; cache.delete(key); }
  function put(key, body) {
    // Large groups may exceed half the cache budget (ENZYMES is ~38 MB).
    // Admit any response that fits; the LRU below still caps TOTAL bytes (key + body).
    const size = entryBytes(key, body);
    if (size > maxBytes) return;
    remove(key);
    while (cache.size && (bytes + size > maxBytes || cache.size >= maxEntries)) remove(cache.keys().next().value);
    cache.set(key, {body, size, expires: now() + ttl}); bytes += size;
  }
  function send(res, result) {
    if (res.destroyed || res.finished) return;
    res.statusCode = result.status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(result.body);
  }
  return function geneGroupDelivery(req, res, next) {
    const b = req.body || {};
    if (typeof b.query !== 'string') return next();
    // Only cache standard envelopes; let Yoga validate extensions or extra top-level fields.
    if (!Object.keys(b).every(k => ENVELOPE_KEYS.has(k))) return next();
    let doc; try { doc = stripIgnoredCharacters(b.query); } catch (_) { return next(); }
    const operation = approved.get(doc);
    if (!operation || (b.operationName != null && b.operationName !== operation)) return next();
    const variables = b.variables == null ? {} : b.variables;
    const canonical = canonicalCacheVariables(operation, variables);
    if (!canonical) return next();
    const rawEncoded = JSON.stringify(variables);
    // Reject abnormally large variable envelopes from cache admission without retaining them.
    if (Buffer.byteLength(rawEncoded) > 256 * 1024) return next();
    const key = crypto.createHash('sha256').update(doc).update('\0').update(JSON.stringify(canonical)).digest('hex');
    const hit = cache.get(key);
    if (hit && hit.expires > now()) {
      cache.delete(key); cache.set(key, hit);
      res.setHeader('X-FlyBase-Group-Cache', 'HIT');
      return send(res, {status: 200, body: hit.body});
    }
    if (hit) remove(key);
    let work = pending.get(key);
    if (work && !work.aborted && work.clients.size < 16) {
      work.clients.add(res);
      res.once('close', () => { res.emit('graphql_delivery_finished'); work.clients.delete(res); if (!work.done && !work.clients.size) { work.aborted = true; work.emit('abort'); } });
      res.setHeader('X-FlyBase-Group-Cache', 'COALESCED');
      return;
    }
    // Bound in-flight cache bookkeeping; ordinary Apollo still handles overflow.
    if (pending.size >= maxPending || work) return next();
    work = new EventEmitter(); work.clients = new Set([res]); work.aborted = false; work.done = false;
    work.complete = (status, body) => {
      if (work.done) return;
      work.done = true; clearTimeout(work.timer); pending.delete(key);
      const result = {status, body};
      if (!work.aborted && result.status === 200 && entryBytes(key, body) <= maxBytes) {
        try { const parsed = JSON.parse(body.toString()); if (parsed.data && !parsed.errors) put(key, body); } catch (_) {}
      }
      for (const client of work.clients) if (client !== res) send(client, result);
      work.clients.clear();
    };
    pending.set(key, work); req.geneGroupWork = work;
    res.setHeader('X-FlyBase-Group-Cache', 'MISS');
    res.once('close', () => {
      work.clients.delete(res);
      if (!work.done && !work.clients.size) { work.aborted = true; work.emit('abort'); }
    });
    const end = res.end;
    res.end = function (chunk, encoding, callback) {
      if (!work.done) {
        const body = Buffer.isBuffer(chunk) ? chunk : Buffer.from(typeof chunk === 'string' ? chunk : '', typeof encoding === 'string' ? encoding : 'utf8');
        work.complete(res.statusCode, body);
      }
      return end.apply(this, arguments);
    };
    work.timer = setTimeout(() => {
      if (work.done) return;
      work.aborted = true; work.emit('abort'); work.done = true; pending.delete(key);
      const result = {status: 503, body: Buffer.from('{"errors":[{"message":"Gene group request timed out."}]}')};
      for (const client of work.clients) send(client, result);
      work.clients.clear();
    }, options.timeout || 30000);
    work.timer.unref();
    next();
  };
}

// Hold this request's checked-out connection until cancellation has completed,
// so a late cancel cannot hit a subsequent borrower of the same backend PID.
function withGeneGroupCancellation(plugin, pool) {
  return { requestDidStart(ctx) {
    const hooks = plugin.requestDidStart(ctx); let work, cancelPromise, abort, finished = false;
    return Object.assign({}, hooks, {
      async didResolveOperation(rc) {
        await hooks.didResolveOperation(rc);
        work = rc.context.geneGroupWork;
        const client = rc.context.pgClient;
        if (!work || !client) return;
        abort = () => {
          if (finished || cancelPromise) return;
          cancelPromise = pool.query('select pg_cancel_backend($1)', [client.processID]).catch(() => {});
        };
        work.on('abort', abort);
        if (work.aborted) { abort(); throw new Error('Gene group request disconnected.'); }
      },
      async willSendResponse(rc) {
        finished = true;
        if (work && abort) work.removeListener('abort', abort);
        if (cancelPromise) await cancelPromise;
        return hooks.willSendResponse(rc);
      }
    });
  }};
}
module.exports = { createGeneGroupDelivery, withGeneGroupCancellation };
