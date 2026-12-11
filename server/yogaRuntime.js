'use strict';
const { createYoga } = require('graphql-yoga');
const { getOperationAST } = require('graphql');
const { InMemoryLRUCache } = require('@apollo/utils.keyvaluecache');

// Preserve the application's existing operation, DB-lease and error hooks while
// replacing the retired Apollo HTTP server. Cleanup also runs when setup throws.
function useRequestLifecycle(plugins) {
  return {
    onExecute({ executeFn, setExecuteFn }) {
      setExecuteFn(async args => {
        const context = args.contextValue;
        const body = context.req.body;
        const rc = {
          context, document: args.document,
          operation: getOperationAST(args.document, args.operationName),
          request: { ...body, http: { headers: context.request.headers } },
        };
        const hooks = [];
        try {
          for (const plugin of plugins) {
            hooks.push(await plugin.requestDidStart(rc));
          }
          for (const hook of hooks) {
            if (hook.didResolveOperation) await hook.didResolveOperation(rc);
          }
          const result = await executeFn(args);
          if (result.errors) {
            rc.errors = result.errors;
            for (const hook of hooks) if (hook.didEncounterErrors) await hook.didEncounterErrors(rc);
          }
          return result;
        } catch (error) {
          rc.errors = [error];
          for (const hook of hooks) if (hook.didEncounterErrors) await hook.didEncounterErrors(rc);
          throw error;
        } finally {
          let failure;
          for (const hook of hooks.reverse()) {
            try { if (hook.willSendResponse) await hook.willSendResponse(rc); }
            catch (error) { failure = failure || error; }
          }
          if (failure) throw failure;
        }
      });
    },
  };
}

function createYogaMiddleware({ schema, plugins = [], dataSources = () => ({}) }) {
  const cache = new InMemoryLRUCache({ maxSize: 30 * 1024 * 1024 });
  const yoga = createYoga({
    schema, graphqlEndpoint: '/', graphiql: false, landingPage: false,
    cors: false, batching: false, logging: false,
    context: async ({ req }) => {
      const context = { geneGroupWork: req.geneGroupWork };
      context.dataSources = dataSources();
      for (const source of Object.values(context.dataSources)) {
        await source.initialize({ context, cache });
      }
      return context;
    },
    plugins: [useRequestLifecycle(plugins)],
  });
  return async function graphqlHttp(req, res, next) {
    try {
      // Express has already enforced POST-only, the body cap and exact approved
      // documents. Pass that parsed body, not the consumed incoming stream.
      const response = await yoga.fetch('http://graphql.internal/', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(req.body),
      }, { req, res });
      const body = Buffer.from(await response.arrayBuffer());
      if (req.geneGroupWork && typeof req.geneGroupWork.complete === 'function') {
        req.geneGroupWork.complete(response.status, body);
      }
      if (res.destroyed || res.writableEnded) return;
      res.status(response.status);
      response.headers.forEach((value, name) => {
        if (!['content-length', 'transfer-encoding', 'connection'].includes(name.toLowerCase())) res.set(name, value);
      });
      res.set('Cache-Control', 'no-store');
      // Existing bounded delivery/coalescing intercepts res.end. Preserve that
      // complete-body contract instead of streaming chunks past its cache.
      res.end(body);
    } catch (error) { next(error); }
  };
}
module.exports = { createYogaMiddleware, useRequestLifecycle };
