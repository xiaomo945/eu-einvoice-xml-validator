import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  CREEM_PRO_49_URL,
  CREEM_STARTER_PASS_9_URL,
  buildAuditMarkdownReport,
  buildSarifReport,
  claimKeyFromCheckoutId,
  extractCheckoutId,
  summarizeAudit,
  validateEinvoiceXmlLocal,
  validateIbanMod97,
  validateXmlWithLiveApi,
} = require('../src/validator.js');

test('validateIbanMod97 verifies German IBAN checksums accurately', () => {
  assert.equal(validateIbanMod97('DE89 3704 0044 0532 0130 00'), true);
  assert.equal(validateIbanMod97('DE00 3704 0044 0532 0130 00'), false);
});

test('validateEinvoiceXmlLocal passes compliant XRechnung 3.0 UBL and catches BR-DE-15, BR-DE-2, IBAN, and BR-CO-15 errors', () => {
  const validXml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>INV-2027-001</cbc:ID>
  <cbc:IssueDate>2027-01-02</cbc:IssueDate>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>991-12345-67</cbc:BuyerReference>
  <cac:AccountingSupplierParty><cac:Party><cac:PostalAddress><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress><cac:PartyTaxScheme><cbc:CompanyID>DE123456789</cbc:CompanyID></cac:PartyTaxScheme><cac:Contact><cbc:Name>Max Mustermann</cbc:Name></cac:Contact></cac:Party></cac:AccountingSupplierParty>
  <cac:PaymentMeans><cac:PayeeFinancialAccount><cbc:ID>DE89370400440532013000</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount currencyID="EUR">100.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="EUR">119.00</cbc:TaxInclusiveAmount></cac:LegalMonetaryTotal>
</Invoice>`;
  const okRes = validateEinvoiceXmlLocal('good-xrechnung.xml', validXml);
  assert.equal(okRes.isEinvoice, true);
  assert.equal(okRes.findings.length, 0);

  const badXml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice>
  <cbc:CustomizationID>urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>INV-BAD</cbc:ID>
  <cbc:IssueDate>02.01.2027</cbc:IssueDate>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:PaymentMeans><cac:PayeeFinancialAccount><cbc:ID>DE00370400440532013000</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>
  <cac:TaxTotal><cbc:TaxAmount>19.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount>100.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount>125.00</cbc:TaxInclusiveAmount></cac:LegalMonetaryTotal>
</Invoice>`;
  const badRes = validateEinvoiceXmlLocal('bad-xrechnung.xml', badXml);
  const codes = badRes.findings.map((f) => f.code);
  assert.ok(codes.includes('EN16931_BT_02_DATE_FORMAT'));
  assert.ok(codes.includes('XRECHNUNG_BR_DE_15_BUYER_REF'));
  assert.ok(codes.includes('XRECHNUNG_BR_DE_02_SELLER_CONTACT'));
  assert.ok(codes.includes('EN16931_BT_31_SELLER_TAX_ID'));
  assert.ok(codes.includes('EN16931_IBAN_MOD97_INVALID'));
  assert.ok(codes.includes('EN16931_BR_CO_15_TOTAL_MISMATCH'));
});

test('validateXmlWithLiveApi handles 422 violations, 402 quota exceeded, 1-step $9 ch_ claim, and SARIF/Markdown', async () => {
  const live = await validateXmlWithLiveApi('inv.xml', '<Invoice/>', 'hei_ck_test', {
    fetchImpl: async () =>
      new Response(JSON.stringify({ valid: false, errors: [{ rule: 'BR-DE-15', message: 'Missing Leitweg-ID' }] }), { status: 422 }),
  });
  assert.equal(live.valid, false);
  assert.equal(live.liveFindings.length, 1);
  assert.equal(live.liveFindings[0].code, 'BR-DE-15');

  await assert.rejects(
    () =>
      validateXmlWithLiveApi('inv.xml', '<Invoice/>', '', {
        fetchImpl: async () => new Response(JSON.stringify({ ok: false, error: 'FREE_DAILY_QUOTA_EXCEEDED' }), { status: 402 }),
      }),
    (err) => Boolean(err.quotaExceeded),
  );

  assert.equal(extractCheckoutId('ch_einvoice_9_xyz'), 'ch_einvoice_9_xyz');
  const claimed = await claimKeyFromCheckoutId('ch_einvoice_9_xyz', {
    fetchImpl: async () => new Response(JSON.stringify({ ok: true, apiKey: 'hei_ck_9pass', tier: 'starter_pass', monthlyQuota: 1000 }), { status: 200 }),
  });
  assert.equal(claimed.apiKey, 'hei_ck_9pass');
  assert.equal(claimed.monthlyQuota, 1000);

  const audit = summarizeAudit([{ filePath: 'inv.xml', format: 'UBL 2.1 Invoice (380)' }], live.liveFindings);
  assert.equal(buildSarifReport(audit).version, '2.1.0');
  const md = buildAuditMarkdownReport(audit);
  assert.ok(md.includes('BR-DE-15'));
  assert.ok(md.includes('tryouraitools.com/tools/peppol-en16931-xml-validator/?utm_source=openvsx&utm_medium=ext&utm_campaign=einvoice_ext'));
  assert.ok(md.includes('tryouraitools.com/kit/?utm_source=openvsx&utm_medium=ext&utm_campaign=einvoice_ext'));
});

test('package.json and README follow strict Track B isolation and zero forbidden terms', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.publisher, 'flyinghippo');
  assert.equal(pkg.name, 'eu-einvoice-xml-validator');
  assert.equal(pkg.version, '1.0.9');
  assert.ok(pkg.homepage.includes('utm_source=openvsx&utm_medium=ext&utm_campaign=einvoice_ext'));
  assert.ok(CREEM_STARTER_PASS_9_URL.includes('prod_2yrRHr0OZdowtBmDmryynL'));
  assert.ok(CREEM_PRO_49_URL.includes('prod_1CENIyBiLdpYRZkObnGTce'));

  const readme = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'README.md'), 'utf8');
  assert.ok(readme.includes('tryouraitools.com/tools/peppol-en16931-xml-validator/?utm_source=github&utm_medium=readme&utm_campaign=einvoice_ext'));
  assert.ok(readme.includes('tryouraitools.com/kit/?utm_source=github&utm_medium=readme&utm_campaign=einvoice_ext'));
  const redlineRx = new RegExp(['perm' + 'anent', 'life' + 'time', 'for' + 'ever', ['useaitools', 'me'].join('\\.'), '\\u2014'].join('|'), 'i');
  assert.equal(redlineRx.test(readme), false);
});
