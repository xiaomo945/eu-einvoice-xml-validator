#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { buildAuditMarkdownReport, buildSarifReport, scanWorkspace } = require('./validator');

const args = process.argv.slice(2);
const dirIdx = args.indexOf('--dir');
const targetDir = path.resolve(dirIdx !== -1 && args[dirIdx + 1] ? args[dirIdx + 1] : process.cwd());
const sarifIdx = args.indexOf('--sarif');
const sarifOut = sarifIdx !== -1 && args[sarifIdx + 1] ? path.resolve(args[sarifIdx + 1]) : null;

const audit = scanWorkspace(targetDir);
console.log(buildAuditMarkdownReport(audit));

if (sarifOut) {
  fs.mkdirSync(path.dirname(sarifOut), { recursive: true });
  fs.writeFileSync(sarifOut, JSON.stringify(buildSarifReport(audit, targetDir), null, 2), 'utf8');
}

process.stderr.write('Next: Free browser score ($9 72h web pass option) -> https://tryouraitools.com/tools/peppol-en16931-xml-validator/ | Hosted KoSIT/MCP ($9 30d one-time, zero auto-renew) -> https://www.creem.io/product/prod_2yrRHr0OZdowtBmDmryynL\n');

if (audit.metrics.criticalCount > 0) {
  process.exitCode = 1;
}
