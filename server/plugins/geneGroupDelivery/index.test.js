const assert = require('assert');
const {EventEmitter} = require('events');
const {createGeneGroupDelivery, withGeneGroupCancellation} = require('./index');
const doc='query GeneGroupTables($FBgg:String!){geneGroup(id:$FBgg){id}}';
const doc2='query GeneGroupTables($FBgg:String!){geneGroup(id:$FBgg){id name}}';
function response(){const r=new EventEmitter();r.statusCode=200;r.headers={};r.setHeader=(k,v)=>r.headers[k]=v;r.end=b=>{r.body=b;r.finished=true;r.emit('close');};return r;}
function request(m,id='FBgg0001106',query=doc,operationName){const req={body:{query,variables:{FBgg:id},operationName}},res=response();let next=0;m(req,res,()=>next++);return {req,res,next};}
(async()=>{
 let time=0;const m=createGeneGroupDelivery([doc,doc2],{now:()=>time,ttl:100,maxBytes:1000});
 const a=request(m),b=request(m);assert.equal(a.next,1);assert.equal(b.next,0);
 a.res.end('{"data":{"geneGroup":{"id":"a"}}}');assert.equal(String(a.res.body),String(b.res.body));
 const hit=request(m);assert.equal(hit.next,0);assert.equal(hit.res.headers['X-FlyBase-Group-Cache'],'HIT');
 const other=request(m,'FBgg0000745');assert.equal(other.next,1);other.res.end('{}');
 const variant=request(m,'FBgg0001106',doc2);assert.equal(variant.next,1);variant.res.end('{}');
 assert.equal(request(m,'FBgg0001106',doc,'Other').next,1);
 assert.equal(request(m,'*').next,1);
 assert.equal(request(m,['FBgg0001106']).next,1);
 assert.equal(request(m,{toString:()=> 'FBgg0001106'}).next,1);
 time=101;const expired=request(m);assert.equal(expired.next,1);expired.res.end('{"errors":[{"message":"no"}]}');
 const retry=request(m);assert.equal(retry.next,1);retry.res.end('{"data":{"x":1},"errors":[{}]}');
 const failed=request(m);assert.equal(failed.next,1);failed.res.statusCode=503;failed.res.end('{"data":{"x":1}}');
 const leader=request(m), follower=request(m);let aborts=0;leader.req.geneGroupWork.on('abort',()=>aborts++);
 leader.res.destroyed=true;leader.res.emit('close');assert.equal(aborts,0);
 follower.res.destroyed=true;follower.res.emit('close');assert.equal(aborts,1);leader.res.end('{}');
 const t=createGeneGroupDelivery([doc],{timeout:10});const timeout=request(t);await new Promise(r=>setTimeout(r,20));assert.equal(timeout.res.statusCode,503);assert.equal(timeout.req.geneGroupWork.aborted,true);
 const small=createGeneGroupDelivery([doc],{maxBytes:100});
 for(let i=1;i<=6;i++){const x=request(small,'FBgg000000'+i);x.res.end('{"data":{"id":"'+i+'"}}');}
 const eviction=request(small,'FBgg0000001');assert.equal(eviction.next,1);eviction.res.end('{}');
 // Byte-boundary regression: a valid response larger than half the budget
 // must be reusable, without allowing the total retained bytes (key + body) to grow.
 const keyBytes=64;
 const budget=128;
 const sized = n => Buffer.from(JSON.stringify({data:{text:"x".repeat(n-Buffer.byteLength(JSON.stringify({data:{text:""}})))}}));
 assert.equal(sized(budget).length,budget);
 const large=createGeneGroupDelivery([doc],{maxBytes:budget+keyBytes});
 const store=(id,body)=>{const x=request(large,id);assert.equal(x.next,1);x.res.end(body);};
 store('FBgg0000001',sized(40));
 store('FBgg0000002',sized(90)); // Forces eviction: (40+64) + (90+64) > 192.
 const bigHit=request(large,'FBgg0000002');assert.equal(bigHit.next,0);
 assert.equal(bigHit.res.headers['X-FlyBase-Group-Cache'],'HIT');
 assert.deepEqual(bigHit.res.body,sized(90));
 const evictedSmall=request(large,'FBgg0000001');assert.equal(evictedSmall.next,1);evictedSmall.res.end('{}');
 store('FBgg0000003',sized(budget)); // Exact full budget (key + body) is admitted.
 assert.deepEqual(request(large,'FBgg0000003').res.body,sized(budget));
 const evictedLarge=request(large,'FBgg0000002');assert.equal(evictedLarge.next,1);evictedLarge.res.end('{}');
 store('FBgg0000004',sized(budget+1)); // Oversized response (key + body > maxBytes) is delivered but never retained.
 const oversizedRetry=request(large,'FBgg0000004');assert.equal(oversizedRetry.next,1);oversizedRetry.res.end('{}');
 assert.deepEqual(request(large,'FBgg0000003').res.body,sized(budget));
 // Real approved tool documents share the same bounded cache but keep every
 // request's scientific input distinct. Invalid input still reaches Apollo.
 const approvedDocs=require('../gal4OperationBoundary/approved-documents.json');
 const alleleDoc=approvedDocs.find(d=>d.startsWith('query getAlleles('));
 const toolDoc=approvedDocs.find(d=>d.startsWith('query findTools('));
 const tools=createGeneGroupDelivery(approvedDocs,{maxBytes:256});
 const toolRequest=(query,variables,operationName)=>{const req={body:{query,variables,operationName}},res=response();let next=0;tools(req,res,()=>next++);return {req,res,next};};
 const alleles={fbal_ids:['FBal0000001','FBal0000002','FBal0000001']};
 const first=toolRequest(alleleDoc,alleles);assert.equal(first.next,1);first.res.end('{"data":{"alleles":[{"id":"FBal0000001"}]}}');
 assert.equal(toolRequest(alleleDoc,alleles).res.headers['X-FlyBase-Group-Cache'],'HIT');
 const reordered=toolRequest(alleleDoc,{fbal_ids:alleles.fbal_ids.slice(1)});assert.equal(reordered.next,1);reordered.res.end('{}');
 for(const vars of [{fbal_ids:'FBal0000001'},{fbal_ids:[null]},{fbal_ids:['*']},{fbal_ids:Array(10001).fill('FBal0000001')}])assert.equal(toolRequest(alleleDoc,vars).next,1);
 const expression={expression:{anatomy:'brain',stage:'adult stage'}};
 const search=toolRequest(toolDoc,expression);assert.equal(search.next,1);search.res.end('{"data":{"alleles":[]}}');
 assert.equal(toolRequest(toolDoc,expression).res.headers['X-FlyBase-Group-Cache'],'HIT');
 const different=toolRequest(toolDoc,{expression:{anatomy:'wing disc'}});assert.equal(different.next,1);different.res.end('{}');
 for(const vars of [{gene:['rut']},{expression:[]},{expression:{unknown:'brain'}},{expression:{anatomy:{toString:()=> 'brain'}}}])assert.equal(toolRequest(toolDoc,vars).next,1);
 assert.equal(toolRequest(toolDoc,expression,'getAlleles').next,1);
 const extra=toolRequest(toolDoc,Object.assign({unused:'x'.repeat(262144)},expression));assert.equal(extra.next,1);assert.equal(extra.res.headers['X-FlyBase-Group-Cache'],undefined);
 const emptySearch=toolRequest(toolDoc,{});assert.equal(emptySearch.next,1);
 for(const v of [false,0,'']) { const x=toolRequest(toolDoc,v);assert.equal(x.next,1);assert.equal(x.res.headers['X-FlyBase-Group-Cache'],undefined); }
 emptySearch.res.end('{"data":{"alleles":null}}');
 assert.equal(toolRequest(toolDoc,{}).res.headers['X-FlyBase-Group-Cache'],'HIT');
 for(const v of [false,0,'']) { const x=toolRequest(toolDoc,v);assert.equal(x.next,1);assert.equal(x.res.headers['X-FlyBase-Group-Cache'],undefined); }
 // Every approved report/tool document is cache-eligible with strict variable validation.
 const allOps = createGeneGroupDelivery(approvedDocs, {maxBytes: 4096, maxEntries: 64});
 const opReq = (query, variables, operationName) => { const req = {body: {query, variables, operationName}}, res = response(); let next = 0; allOps(req, res, () => next++); return {req, res, next}; };
 const findDoc = name => { const d = approvedDocs.find(s => new RegExp(`\\bquery ${name}\\(`).test(s)); assert(d, 'missing approved doc ' + name); return d; };
 const validCases = [
   ['getSplitSystemCombinations', {fbal_ids: ['FBal0000001', 'FBal0000002']}],
   ['GeneToolKitMostCommonlyUsed', {geneId: 'FBgn0000490'}],
   ['classicalAndInsertionAllelesByGene', {fbgn: 'FBgn0000490'}],
   ['classicalAndInsertionAllelesByGene', {fbgn: 'FBgn0000490', isConstruct: false}],
   ['insertionsWithoutAllelesByGene', {fbgn: 'FBgn0000490'}],
   ['transgenicConstructAllelesByGene', {fbgn: 'FBgn0000490', isConstruct: true, geneIsRegulatoryRegion: false}],
   ['alleleDiseaseVariantsByFBgn', {fbgn: 'FBgn0000490'}],
   ['alleleDiseaseVariantsByFBhh', {fbhh: 'FBhh0000001'}],
 ];
 for (const [name, vars] of validCases) {
   const q = findDoc(name);
   const miss = opReq(q, vars); assert.equal(miss.next, 1, name + ' miss'); assert.equal(miss.res.headers['X-FlyBase-Group-Cache'], 'MISS');
   miss.res.end(JSON.stringify({data: {op: name, vars}}));
   const hit = opReq(q, vars); assert.equal(hit.next, 0, name + ' hit'); assert.equal(hit.res.headers['X-FlyBase-Group-Cache'], 'HIT');
   assert.deepEqual(JSON.parse(String(hit.res.body)), {data: {op: name, vars}});
 }
 // Distinct optional boolean variables never collide in cache.
 const tcDoc = findDoc('transgenicConstructAllelesByGene');
 const tcReg = opReq(tcDoc, {fbgn: 'FBgn0000490', isConstruct: true, geneIsRegulatoryRegion: true});
 assert.equal(tcReg.next, 1); tcReg.res.end('{"data":{"reg":true}}');
 assert.equal(opReq(tcDoc, {fbgn: 'FBgn0000490', isConstruct: true, geneIsRegulatoryRegion: true}).res.headers['X-FlyBase-Group-Cache'], 'HIT');
 assert.deepEqual(JSON.parse(String(opReq(tcDoc, {fbgn: 'FBgn0000490', isConstruct: true, geneIsRegulatoryRegion: false}).res.body)).data.op, 'transgenicConstructAllelesByGene');
 // Invalid variables and explicit null optional booleans/IDs pass straight through to Apollo.
 const invalidCases = [
   ['getSplitSystemCombinations', {fbal_ids: ['FBco0000001']}],
   ['GeneToolKitMostCommonlyUsed', {geneId: null}],
   ['GeneToolKitMostCommonlyUsed', {}],
   ['GeneToolKitMostCommonlyUsed', {geneId: 'FBgg0000001'}],
   ['classicalAndInsertionAllelesByGene', {fbgn: 'FBgn0000490', isConstruct: null}],
   ['classicalAndInsertionAllelesByGene', {fbgn: 'FBgn0000490', isConstruct: 'false'}],
   ['insertionsWithoutAllelesByGene', {fbgn: 'dpp'}],
   ['transgenicConstructAllelesByGene', {fbgn: 'FBgn0000490', geneIsRegulatoryRegion: null}],
   ['transgenicConstructAllelesByGene', {fbgn: 'FBgn0000490', isConstruct: 1}],
   ['alleleDiseaseVariantsByFBgn', {fbgn: 'FBhh0000001'}],
   ['alleleDiseaseVariantsByFBhh', {fbhh: null}],
   ['alleleDiseaseVariantsByFBhh', {fbhh: 'FBgn0000490'}],
 ];
 for (const [name, vars] of invalidCases) {
   const x = opReq(findDoc(name), vars);
   assert.equal(x.next, 1, name + ' invalid ' + JSON.stringify(vars));
   assert.equal(x.res.headers['X-FlyBase-Group-Cache'], undefined);
 }
 // Configurable maxEntries allows >32 entries by default and enforces custom caps.
 const defaultCap = createGeneGroupDelivery([doc]);
 for (let i = 1; i <= 40; i++) {
   const id = 'FBgg' + String(i).padStart(7, '0');
   const r = request(defaultCap, id); assert.equal(r.next, 1); r.res.end('{"data":{"id":"' + id + '"}}');
 }
 assert.equal(request(defaultCap, 'FBgg0000001').res.headers['X-FlyBase-Group-Cache'], 'HIT');
 const capped = createGeneGroupDelivery([doc], {maxBytes: 1024 * 1024, maxEntries: 40});
 for (let i = 1; i <= 40; i++) {
   const id = 'FBgg' + String(i).padStart(7, '0');
   const r = request(capped, id); assert.equal(r.next, 1); r.res.end('{"data":{"id":"' + id + '"}}');
 }
 assert.equal(request(capped, 'FBgg0000001').res.headers['X-FlyBase-Group-Cache'], 'HIT');
 const r41 = request(capped, 'FBgg0000041'); assert.equal(r41.next, 1); r41.res.end('{"data":{"id":"FBgg0000041"}}');
 // FBgg0000001 was refreshed above, so FBgg0000002 is the LRU victim.
 assert.equal(request(capped, 'FBgg0000001').res.headers['X-FlyBase-Group-Cache'], 'HIT');
 const evicted2 = request(capped, 'FBgg0000002'); assert.equal(evicted2.next, 1); evicted2.res.end('{}');
 // All 12 approved documents are recognized; two GeneGroupTables variants stay isolated.
 const ggDocs = approvedDocs.filter(s => /\bquery GeneGroupTables\(/.test(s));
 assert.equal(ggDocs.length, 2);
 const gg0 = opReq(ggDocs[0], {FBgg: 'FBgg0001715'}); assert.equal(gg0.res.headers['X-FlyBase-Group-Cache'], 'MISS'); gg0.res.end('{"data":{"v":0}}');
 const gg1 = opReq(ggDocs[1], {FBgg: 'FBgg0001715'}); assert.equal(gg1.res.headers['X-FlyBase-Group-Cache'], 'MISS'); gg1.res.end('{"data":{"v":1}}');
 assert.equal(JSON.parse(String(opReq(ggDocs[0], {FBgg: 'FBgg0001715'}).res.body)).data.v, 0);
 assert.equal(JSON.parse(String(opReq(ggDocs[1], {FBgg: 'FBgg0001715'}).res.body)).data.v, 1);
 // Undeclared extra variables (e.g., frontend {fbgn, fbhh} or attacker nonce) canonicalize to declared vars only.
 const divDoc = findDoc('alleleDiseaseVariantsByFBgn');
 const divWithExtra = opReq(divDoc, {fbgn: 'FBgn0000490', fbhh: 'FBgn0000490'});
 assert.equal(divWithExtra.next, 0); assert.equal(divWithExtra.res.headers['X-FlyBase-Group-Cache'], 'HIT');
 const divWithNonce = opReq(divDoc, {fbgn: 'FBgn0000490', nonce: 'cache-buster-123'});
 assert.equal(divWithNonce.next, 0); assert.equal(divWithNonce.res.headers['X-FlyBase-Group-Cache'], 'HIT');
 // Non-standard top-level envelope fields (e.g., invalid extensions) bypass cache to Yoga validation.
 { const req = {body: {query: divDoc, variables: {fbgn: 'FBgn0000490'}, extensions: 'bad'}}, res = response(); let next = 0; allOps(req, res, () => next++); assert.equal(next, 1); assert.equal(res.headers['X-FlyBase-Group-Cache'], undefined); }
 // maxPending overflow passes through cleanly without setting cache headers.
 const pendCap = createGeneGroupDelivery([doc], {maxPending: 2});
 const p1 = request(pendCap, 'FBgg0000001'), p2 = request(pendCap, 'FBgg0000002'), p3 = request(pendCap, 'FBgg0000003');
 assert.equal(p1.res.headers['X-FlyBase-Group-Cache'], 'MISS');
 assert.equal(p2.res.headers['X-FlyBase-Group-Cache'], 'MISS');
 assert.equal(p3.next, 1); assert.equal(p3.res.headers['X-FlyBase-Group-Cache'], undefined);
 p1.res.end('{}'); p2.res.end('{}');
 // Disconnected leader with surviving follower still delivers via work.complete() and caches.
 const ldc = createGeneGroupDelivery([doc]);
 const lead = request(ldc, 'FBgg0000099'), fol = request(ldc, 'FBgg0000099');
 assert.equal(lead.next, 1); assert.equal(fol.next, 0);
 lead.res.destroyed = true; lead.res.emit('close');
 assert.equal(lead.req.geneGroupWork.aborted, false);
 lead.req.geneGroupWork.complete(200, Buffer.from('{"data":{"ok":true}}'));
 assert.equal(String(fol.res.body), '{"data":{"ok":true}}');
 assert.equal(request(ldc, 'FBgg0000099').res.headers['X-FlyBase-Group-Cache'], 'HIT');
 let release=0,cancel=0,finishCancel;
 const plugin={requestDidStart:()=>({didResolveOperation:async rc=>{rc.context.pgClient={processID:123};},willSendResponse:()=>{release++;}})};
 const pool={query:(sql,args)=>{assert.equal(sql,'select pg_cancel_backend($1)');assert.deepEqual(args,[123]);cancel++;return new Promise(r=>finishCancel=r);}};
 const work=new EventEmitter();const hooks=withGeneGroupCancellation(plugin,pool).requestDidStart({});const ctx={context:{geneGroupWork:work}};
 await hooks.didResolveOperation(ctx);work.aborted=true;work.emit('abort');work.emit('abort');assert.equal(cancel,1);
 const done=hooks.willSendResponse(ctx);assert.equal(release,0);finishCancel();await done;assert.equal(release,1);assert.equal(work.listenerCount('abort'),0);
 const normal=withGeneGroupCancellation(plugin,pool).requestDidStart({});await normal.didResolveOperation({context:{}});await normal.willSendResponse({});assert.equal(release,2);
 // Exercise the replacement HTTP runtime's real setup-error cleanup path.
 const express=require('express');const {buildSchema}=require('graphql');
 const {createYogaMiddleware}=require('../../yogaRuntime');
 const disconnected=new EventEmitter();disconnected.aborted=true;let acquired=0,released=0;
 const schema=buildSchema('type Query { ok: Boolean }');schema.getQueryType().getFields().ok.resolve=()=>true;
 const actual=express();actual.use(express.json());actual.use((req,res,next)=>{req.geneGroupWork=disconnected;next();});
 actual.use(createYogaMiddleware({schema,plugins:[withGeneGroupCancellation({requestDidStart:()=>({didResolveOperation:async rc=>{acquired++;rc.context.pgClient={processID:123}},willSendResponse:()=>{released++}})},{query:async()=>({})})]}));
 const listener=await new Promise(resolve=>{const s=actual.listen(0,'127.0.0.1',()=>resolve(s));});
 try {
   const response=await fetch(`http://127.0.0.1:${listener.address().port}/`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:'{ok}'})});
   const reply=await response.json();assert(reply.errors);assert.equal(acquired,1);assert.equal(released,1);assert.equal(disconnected.listenerCount('abort'),0);
 } finally {await new Promise(resolve=>listener.close(resolve));}
 console.log('Gene-group cache, isolation, coalescing, expiry, failure, disconnect, timeout, eviction and cancellation lease tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
