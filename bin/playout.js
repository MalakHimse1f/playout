#!/usr/bin/env node
import { main } from '../src/server/cli.js';
import { registerBuiltInPackages } from '../src/server/packages.js';

registerBuiltInPackages();

process.exitCode = await main(process.argv.slice(2));
