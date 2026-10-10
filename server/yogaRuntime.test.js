'use strict';
const assert = require('assert');
const express = require('express');
const { buildSchema } = require('graphql');
const { createYogaMiddleware } = require('./yogaRuntime');
const { createGeneGroupDelivery } = require('./plugins/geneGroupDelivery');
async function main() {
  let acquired = 0, released = 0, resolved = 0;
  const schema = buildSchema('type Query { value: Int! }');
  schema.getQueryType().getFields().value.resolve = (_, args, ctx) => { resolved++; assert(ctx.pgClient); return 42; };
  const plugin = { requestDidStart: () => ({
    didResolveOperation: rc => { acquired++; rc.context.pgClient = {}; if (rc.request.variables && rc.request.variables.fail) throw Error('setup failure'); },
    willSendResponse: () => { released++; },
  }) };
  const app = express(); app.use(express.json()); app.use(createYogaMiddleware({ schema, plugins: [plugin] }));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    async function request(variables) { const r = await fetch(`http://127.0.0.1:${server.address().port}/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: '{ value }', variables }) }); return r.json(); }
    assert.deepEqual(await request({}), { data: { value: 42 } });
    assert((await request({ fail: true })).errors);
    assert.equal(acquired, 2); assert.equal(released, 2); assert.equal(resolved, 1);
    console.log('Yoga HTTP execution and DB-lease cleanup on setup failure passed');
  } finally { await new Promise(resolve => server.close(resolve)); }
  let calls = 0;
  const groupSchema = buildSchema('type Query { value(FBgg: String!): Int! }');
  groupSchema.getQueryType().getFields().value.resolve = async () => { calls++; await new Promise(resolve => setTimeout(resolve, 50)); return 73; };
  const document = 'query GeneGroupTables($FBgg: String!) { value(FBgg: $FBgg) }';
  const group = express(); group.use(express.json()); group.use(createGeneGroupDelivery([document])); group.use(createYogaMiddleware({ schema: groupSchema }));
  const listener = await new Promise(resolve => { const s = group.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    const request = () => fetch(`http://127.0.0.1:${listener.address().port}/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: document, variables: { FBgg: 'FBgg0001106' } }) });
    const replies = await Promise.all([request(), request()]);
    for (const reply of replies) assert.deepEqual(await reply.json(), { data: { value: 73 } });
    assert.equal(calls, 1);
    const hit = await request(); assert.equal(hit.headers.get('x-flybase-group-cache'), 'HIT'); assert.deepEqual(await hit.json(), { data: { value: 73 } }); assert.equal(calls, 1);
    console.log('Yoga complete-body delivery preserves real HTTP coalescing and cached responses');
  } finally { await new Promise(resolve => listener.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
