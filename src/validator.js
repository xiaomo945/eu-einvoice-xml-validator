'use strict';

const fs = require('node:fs');
const path = require('node:path');

const LIVE_VALIDATE_API_URL = 'https://einvoice-api.tryouraitools.com/v1/validate/peppol-en16931';
const KEY_CLAIM_URL = 'https://einvoice-api.tryouraitools.com/claim';
const KEY_CLAIM_API_URL = 'https://einvoice-api.tryouraitools.com/v1/keys/claim';
const DE_ERECHNUNG_GUIDE_URL = 'https://einvoice-api.tryouraitools.com/de-erechnung-2027/?utm_source=openvsx&utm_medium=ext&utm_campaign=einvoice_ext';
const WEB_VALIDATOR_UTM_URL = 'https://tryouraitools.com/tools/peppol-en16931-xml-validator/?utm_source=openvsx&utm_medium=ext&utm_campaign=einvoice_ext';
const KIT_UTM_URL = 'https://tryouraitools.com/kit/?utm_source=openvsx&utm_medium=ext&utm_campaign=einvoice_ext';
const CREEM_STARTER_PASS_9_URL = 'https://www.creem.io/product/prod_2yrRHr0OZdowtBmDmryynL';
const CREEM_PRO_49_URL = 'https://www.creem.io/product/prod_1CENIyBiLdpYRZkObnGTce';

function isEinvoiceXmlText(xmlText) {
  const s = String(xmlText || '');
  return /<(?:[A-Za-z0-9_-]+:)?(?:Invoice|CreditNote|CrossIndustryInvoice)\b/i.test(s);
}

function isSupportedFile(filePath) {
  return path.extname(String(filePath || '')).toLowerCase() === '.xml';
}

function extractTagValue(xml, localNames) {
  const names = Array.isArray(localNames) ? localNames : [localNames];
  for (const name of names) {
    const rx = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${name}\\b[^>]*>([^<]+)</(?:[A-Za-z0-9_-]+:)?${name}>`, 'i');
    const m = String(xml || '').match(rx);
    if (m && m[1] && m[1].trim()) return m[1].trim();
  }
  return null;
}

function findLineNumber(text, needle) {
  if (!needle) return 1;
  const lines = String(text || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].includes(needle)) return i + 1;
  }
  return 1;
}

function validateIbanMod97(rawIban) {
  const clean = String(rawIban || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(clean)) return false;
  const rearranged = clean.slice(4) + clean.slice(0, 4);
  let digits = '';
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) digits += String(code - 55);
    else digits += ch;
  }
  let rem = 0;
  for (let i = 0; i < digits.length; i += 1) {
    rem = (rem * 10 + Number(digits[i])) % 97;
  }
  return rem === 1;
}

function detectFormat(xml) {
  if (/<(?:[A-Za-z0-9_-]+:)?CrossIndustryInvoice\b/i.test(xml)) return 'UN/CEFACT CII (ZUGFeRD/XRechnung)';
  if (/<(?:[A-Za-z0-9_-]+:)?CreditNote\b/i.test(xml)) return 'UBL 2.1 CreditNote (381)';
  if (/<(?:[A-Za-z0-9_-]+:)?Invoice\b/i.test(xml)) return 'UBL 2.1 Invoice (380)';
  return 'Unknown XML';
}

function validateEinvoiceXmlLocal(filePath, xmlText) {
  const xml = String(xmlText || '');
  const format = detectFormat(xml);
  const findings = [];
  const baseName = path.basename(filePath || 'invoice.xml');

  if (!isEinvoiceXmlText(xml)) {
    return { isEinvoice: false, format, findings: [] };
  }

  const isCii = format.startsWith('UN/CEFACT');
  const customizationId = extractTagValue(xml, ['CustomizationID', 'ID']);
  const isGermanXrechnung = /xrechnung/i.test(xml) || /<(?:\w+:)?IdentificationCode>\s*DE\s*</i.test(xml) || /<(?:\w+:)?CountryID>\s*DE\s*</i.test(xml);

  const invoiceId = extractTagValue(xml, ['ID']);
  if (!invoiceId) {
    findings.push({
      code: 'EN16931_BR_02_MISSING_ID',
      severity: 'CRITICAL',
      filePath,
      line: 1,
      target: baseName,
      detail: 'Missing mandatory Invoice Number (BT-1 / <cbc:ID> or <ram:ID>).',
    });
  }

  const issueDate = extractTagValue(xml, ['IssueDate', 'DateTimeString']);
  if (!issueDate) {
    findings.push({
      code: 'EN16931_BR_03_MISSING_ISSUE_DATE',
      severity: 'CRITICAL',
      filePath,
      line: 1,
      target: baseName,
      detail: 'Missing mandatory IssueDate (BT-2). Expected YYYY-MM-DD (UBL) or YYYYMMDD (CII format 102).',
    });
  } else if (!isCii && !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
    findings.push({
      code: 'EN16931_BT_02_DATE_FORMAT',
      severity: 'HIGH',
      filePath,
      line: findLineNumber(xml, issueDate),
      target: baseName,
      detail: `Invalid UBL IssueDate "${issueDate}". EN 16931 requires ISO format YYYY-MM-DD.`,
    });
  }

  const currency = extractTagValue(xml, ['DocumentCurrencyCode', 'InvoiceCurrencyCode']);
  if (!currency || !/^[A-Z]{3}$/.test(currency)) {
    findings.push({
      code: 'EN16931_BR_05_CURRENCY',
      severity: 'CRITICAL',
      filePath,
      line: 1,
      target: baseName,
      detail: 'Missing or invalid ISO 4217 3-letter currency code (BT-5, e.g. EUR).',
    });
  }

  const buyerRef = extractTagValue(xml, ['BuyerReference']);
  if (isGermanXrechnung && !buyerRef) {
    findings.push({
      code: 'XRECHNUNG_BR_DE_15_BUYER_REF',
      severity: 'CRITICAL',
      filePath,
      line: 1,
      target: baseName,
      detail: 'German XRechnung 3.0 requires BuyerReference / Leitweg-ID (BT-10 / BR-DE-15).',
    });
  }

  const hasSellerContact = /<(?:[A-Za-z0-9_-]+:)?(?:Contact|DefinedTradeContact)\b/i.test(xml);
  if (isGermanXrechnung && !hasSellerContact) {
    findings.push({
      code: 'XRECHNUNG_BR_DE_02_SELLER_CONTACT',
      severity: 'HIGH',
      filePath,
      line: 1,
      target: baseName,
      detail: 'German XRechnung 3.0 requires Seller Contact block (Name, Telephone, ElectronicMail per BR-DE-2/5/6/7).',
    });
  }

  const hasVatOrTaxId = /<(?:[A-Za-z0-9_-]+:)?(?:CompanyID|SpecifiedTaxRegistration)\b/i.test(xml);
  if (!hasVatOrTaxId) {
    findings.push({
      code: 'EN16931_BT_31_SELLER_TAX_ID',
      severity: 'HIGH',
      filePath,
      line: 1,
      target: baseName,
      detail: 'Missing Seller VAT ID (BT-31 / USt-IdNr.) or Tax Registration ID (BT-32 / Steuernummer).',
    });
  }

  const ibanMatch = xml.match(/<(?:[A-Za-z0-9_-]+:)?(?:PayeeFinancialAccount|PayeePartyCreditorFinancialAccount)[\s\S]*?<(?:[A-Za-z0-9_-]+:)?(?:ID|IBANID)\b[^>]*>([^<]+)<\//i);
  if (ibanMatch && ibanMatch[1]) {
    const ibanVal = ibanMatch[1].trim();
    if (!validateIbanMod97(ibanVal)) {
      findings.push({
        code: 'EN16931_IBAN_MOD97_INVALID',
        severity: 'CRITICAL',
        filePath,
        line: findLineNumber(xml, ibanVal),
        target: baseName,
        detail: `Payee IBAN "${ibanVal}" failed ISO 13616 Mod-97 checksum validation.`,
      });
    }
  }

  const taxExclusive = Number(extractTagValue(xml, ['TaxExclusiveAmount', 'TaxBasisTotalAmount']));
  const taxTotal = Number(extractTagValue(xml, ['TaxAmount', 'TaxTotalAmount']));
  const taxInclusive = Number(extractTagValue(xml, ['TaxInclusiveAmount', 'GrandTotalAmount']));
  if (Number.isFinite(taxExclusive) && Number.isFinite(taxTotal) && Number.isFinite(taxInclusive)) {
    const expected = Math.round((taxExclusive + taxTotal) * 100) / 100;
    const actual = Math.round(taxInclusive * 100) / 100;
    if (Math.abs(expected - actual) > 0.02) {
      findings.push({
        code: 'EN16931_BR_CO_15_TOTAL_MISMATCH',
        severity: 'CRITICAL',
        filePath,
        line: findLineNumber(xml, String(taxInclusive)),
        target: baseName,
        detail: `TaxInclusiveAmount (${actual.toFixed(2)}) does not equal TaxExclusiveAmount (${taxExclusive.toFixed(2)}) + TaxAmount (${taxTotal.toFixed(2)}) = ${expected.toFixed(2)} (BR-CO-15).`,
      });
    }
  }

  return {
    isEinvoice: true,
    format,
    customizationId,
    isGermanXrechnung,
    findings,
  };
}

function walkXmlFiles(rootDir, maxDepth = 4, depth = 0, out = []) {
  if (!rootDir || depth > maxDepth || !fs.existsSync(rootDir)) return out;
  let entries;
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === 'dist' || ent.name === '.einvoice-validator') {
      continue;
    }
    const full = path.join(rootDir, ent.name);
    if (ent.isDirectory()) {
      walkXmlFiles(full, maxDepth, depth + 1, out);
    } else if (ent.isFile() && isSupportedFile(full)) {
      out.push(full);
    }
  }
  return out;
}

function summarizeAudit(invoiceFiles, findings) {
  let criticalCount = 0;
  let highCount = 0;
  let warnCount = 0;
  for (const f of findings) {
    if (f.severity === 'CRITICAL') criticalCount += 1;
    else if (f.severity === 'HIGH') highCount += 1;
    else warnCount += 1;
  }
  return {
    invoiceFiles,
    findings,
    metrics: {
      invoiceCount: invoiceFiles.length,
      criticalCount,
      highCount,
      warnCount,
    },
  };
}

function scanWorkspace(rootDir) {
  const xmlFiles = walkXmlFiles(rootDir);
  const invoiceFiles = [];
  const findings = [];
  for (const fp of xmlFiles) {
    let text = '';
    try {
      text = fs.readFileSync(fp, 'utf8');
    } catch {
      continue;
    }
    const res = validateEinvoiceXmlLocal(fp, text);
    if (!res.isEinvoice) continue;
    invoiceFiles.push({ filePath: fp, format: res.format, xmlText: text });
    findings.push(...res.findings);
  }
  return summarizeAudit(invoiceFiles, findings);
}

function extractCheckoutId(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;
  if (/^ch_[a-zA-Z0-9_-]{6,120}$/.test(trimmed)) return trimmed;
  const queryMatch = trimmed.match(/[?&]checkout_?id=(ch_[a-zA-Z0-9_-]{6,120})/i);
  if (queryMatch) return queryMatch[1];
  const pathMatch = trimmed.match(/\/(ch_[a-zA-Z0-9_-]{6,120})(?:[/?#]|$)/);
  if (pathMatch) return pathMatch[1];
  return null;
}

async function claimKeyFromCheckoutId(rawInput, { fetchImpl = fetch } = {}) {
  const checkoutId = extractCheckoutId(rawInput);
  if (!checkoutId) {
    throw new Error('Invalid Creem checkout ID. Paste a ch_... checkout ID or Bearer key.');
  }
  const res = await fetchImpl(KEY_CLAIM_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ checkout_id: checkoutId }),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data?.ok || !data?.apiKey) {
    const code = data?.error || `HTTP_${res.status}`;
    const msg = data?.message ? `: ${data.message}` : '';
    throw new Error(`Activation failed (${code}${msg})`);
  }
  return {
    ok: true,
    apiKey: String(data.apiKey),
    tier: String(data.tier || 'starter_pass'),
    monthlyQuota: Number(data.monthlyQuota || 1000),
    checkoutId,
  };
}

async function validateXmlWithLiveApi(filePath, xmlText, apiKey = '', { fetchImpl = fetch } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetchImpl(LIVE_VALIDATE_API_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({ invoiceXml: xmlText }),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.status === 402 || res.status === 429) {
    const err = new Error(data?.message || 'Free daily sandbox quota reached (2 free calls/day per IP). Unlock 1,000 checks with the $9 30-Day Starter Pass.');
    err.quotaExceeded = true;
    err.httpStatus = res.status;
    throw err;
  }
  if (!res.ok && res.status !== 422) {
    throw new Error(`Live EN 16931 API returned HTTP ${res.status}`);
  }
  const issues = Array.isArray(data?.errors)
    ? data.errors
    : Array.isArray(data?.violations)
      ? data.violations
      : Array.isArray(data?.findings)
        ? data.findings
        : [];
  const baseName = path.basename(filePath || 'invoice.xml');
  const liveFindings = issues.map((item) => ({
    code: String(item.rule || item.code || 'LIVE_EN16931_VIOLATION'),
    severity: String(item.severity || 'CRITICAL').toUpperCase() === 'WARNING' ? 'WARN' : 'CRITICAL',
    filePath,
    line: 1,
    target: baseName,
    detail: `LIVE EN 16931 API: ${String(item.message || item.detail || 'Rule violation detected.')}`,
  }));
  return {
    valid: Boolean(data?.valid === true || (res.status === 200 && liveFindings.length === 0)),
    profile: data?.profile || data?.standard || 'EN 16931 / XRechnung 3.0',
    liveFindings,
  };
}

function buildSarifReport(audit, rootDir = '') {
  const results = (audit.findings || []).map((f) => ({
    ruleId: f.code,
    level: f.severity === 'CRITICAL' || f.severity === 'HIGH' ? 'error' : 'warning',
    message: { text: `${f.target}: ${f.detail}` },
    locations: [
      {
        physicalLocation: {
          artifactLocation: {
            uri: rootDir && f.filePath ? path.relative(rootDir, f.filePath).replace(/\\/g, '/') : f.filePath || 'invoice.xml',
          },
          region: { startLine: Math.max(1, Number(f.line || 1)) },
        },
      },
    ],
  }));

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'EU E-Invoice & XRechnung XML Validator',
            version: '1.0.1',
            informationUri: DE_ERECHNUNG_GUIDE_URL,
          },
        },
        results,
      },
    ],
  };
}

function buildAuditMarkdownReport(audit) {
  const m = audit.metrics;
  const rows = (audit.findings || []).map(
    (f) => `| ${f.severity} | \`${f.code}\` | \`${f.target}\` | Line ${f.line || 1} | ${f.detail} |`,
  );
  return [
    '# EU E-Invoice & XRechnung 3.0 Compliance Audit Report',
    '',
    `- **XML Invoices Audited**: ${m.invoiceCount}`,
    `- **Findings**: ${m.criticalCount} CRITICAL | ${m.highCount} HIGH | ${m.warnCount} WARN`,
    `- **Germany § 14 UStG (2027) Reference**: ${DE_ERECHNUNG_GUIDE_URL}`,
    '',
    rows.length === 0
      ? 'All detected e-invoice XML files passed structural and EN 16931 / XRechnung checks.'
      : ['| Severity | Rule | File | Location | Detail |', '| :--- | :--- | :--- | :--- | :--- |', ...rows].join('\n'),
    '',
    '---',
    `- **Free Browser Peppol/EN 16931 XML Validator**: ${WEB_VALIDATOR_UTM_URL}`,
    `- **Developer & Compliance Toolkits**: ${KIT_UTM_URL}`,
    '',
  ].join('\n');
}

module.exports = {
  LIVE_VALIDATE_API_URL,
  KEY_CLAIM_URL,
  KEY_CLAIM_API_URL,
  DE_ERECHNUNG_GUIDE_URL,
  CREEM_STARTER_PASS_9_URL,
  CREEM_PRO_49_URL,
  isEinvoiceXmlText,
  isSupportedFile,
  validateIbanMod97,
  validateEinvoiceXmlLocal,
  scanWorkspace,
  summarizeAudit,
  extractCheckoutId,
  claimKeyFromCheckoutId,
  validateXmlWithLiveApi,
  buildSarifReport,
  buildAuditMarkdownReport,
};
