// Minimal CommonJS stub of @cursor/sdk for testing cursor-worker.js in isolation.
const assert = require('node:assert/strict');

let createCalls = 0;

class CursorSdkError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CursorSdkError';
  }
}

class AuthenticationError extends CursorSdkError {
  constructor(message) {
    super(message);
    this.name = 'AuthenticationError';
    this.status = 401;
  }
}

class JsonlLocalAgentStore {
  constructor({ workspaceRef, stateRoot }) {
    this.workspaceRef = workspaceRef;
    this.stateRoot = stateRoot;
    this.disposed = false;
  }
  async dispose() {
    this.disposed = true;
  }
}

const Agent = {
  async create(options) {
    createCalls += 1;
    assert.deepEqual(options.tools, []);
    assert.deepEqual(options.local.settingSources, []);
    assert.equal(options.local.autoReview, false);
    assert.equal(options.local.store.persistRunEvents, false);

    if (process.env.FAKE_SDK_MODE === 'sandbox-unsupported' && options.local.sandboxOptions.enabled === true) {
      throw new CursorSdkError('Local sandboxing is not supported on Windows');
    }
    if (process.env.FAKE_SDK_MODE === 'auth-fail') {
      throw new AuthenticationError('Invalid API key');
    }

    return {
      async send(prompt) {
        const run = {
          id: 'run-stub-1',
          status: 'running',
          async cancel() {
            run.status = 'cancelled';
          },
          async wait() {
            run.status = 'finished';
            return {
              id: 'run-stub-1',
              status: 'finished',
              result: JSON.stringify({
                prompt,
                model: options.model,
                sandboxEnabled: options.local.sandboxOptions.enabled,
                createCalls,
              }),
              model: { id: options.model.id === 'default' ? 'composer-2' : options.model.id },
              usage: {
                inputTokens: 15,
                outputTokens: 5,
                cacheReadTokens: 3,
                cacheWriteTokens: 2,
                reasoningTokens: 1,
                totalTokens: 25,
              },
            };
          },
        };
        return run;
      },
      async [Symbol.asyncDispose]() {},
    };
  },
};

module.exports = { Agent, JsonlLocalAgentStore, CursorSdkError, AuthenticationError };
