# EU E-Invoice & XRechnung XML Validator (Open VSX, VS Code & GitHub Action)

> **Free Local XML Scan** (files stay on disk) | **[Free Browser Score + $9 72h Web Pass](https://tryouraitools.com/tools/peppol-en16931-xml-validator/?utm_source=github&utm_medium=readme_top&utm_campaign=einvoice_ext)** | **[$9 30d Hosted MCP Solo (1,000 calls)](https://www.creem.io/product/prod_2yrRHr0OZdowtBmDmryynL)** · **[$49 90d Team Pass (5 devs, 15,000 calls)](https://www.creem.io/product/prod_1CENIyBiLdpYRZkObnGTce)** (one-time, zero auto-renew, shared across 5 Track B gateways; excludes `eu-trade-api.tryouraitools.com`) · **[Claim API Key / mcp.json](https://einvoice-api.tryouraitools.com/claim)** · **[GitHub Action CI](https://github.com/marketplace/actions/eu-e-invoice-xrechnung-xml-validator)**

![EU E-Invoice & XRechnung XML Validator](media/banner.png)

![EU E-Invoice & XRechnung XML Validator 30s Demo](media/demo-30s.gif)

- **Install on VS Code Marketplace**: [marketplace.visualstudio.com/items?itemName=flyinghippo.eu-einvoice-xml-validator](https://marketplace.visualstudio.com/items?itemName=flyinghippo.eu-einvoice-xml-validator)
- **Install on Open VSX (Cursor / Windsurf / VSCodium)**: [open-vsx.org/extension/flyinghippo/eu-einvoice-xml-validator](https://open-vsx.org/extension/flyinghippo/eu-einvoice-xml-validator)
- **Free Companion Web Tool**: [tryouraitools.com/tools/peppol-en16931-xml-validator/](https://tryouraitools.com/tools/peppol-en16931-xml-validator/?utm_source=github&utm_medium=readme&utm_campaign=einvoice_ext)

```bash
code --install-extension flyinghippo.eu-einvoice-xml-validator
```

- **Toolkit Catalog**: [tryouraitools.com/kit/](https://tryouraitools.com/kit/?utm_source=github&utm_medium=readme&utm_campaign=einvoice_ext)

Validate **German XRechnung 3.0, ZUGFeRD, Peppol BIS 3.0 & EN 16931 (UBL 2.1 / CII)** XML invoices locally ahead of the **January 1, 2027 Germany § 14 UStG (`800,000 EUR`) E-Rechnung mandate**. Instant Creem PDF/VAT receipt for company-card reimbursement.

| Capability | Free (Local + Sandbox) | 30-Day Solo Pass ($9 one-time) | 90-Day Team Pass ($49 one-time) |
| :--- | :---: | :---: | :---: |
| Local UBL 2.1 & CII XML lint (BT-1/2/5, Leitweg-ID BR-DE-15, IBAN Mod-97, BR-CO-15) | Unlimited | Unlimited | Unlimited |
| Live EN 16931 / Peppol BIS 3.0 / German KoSIT XRechnung 3.0 API check | 2/day per IP | 1,000 / 30 days | 15,000 / 90 days (up to 5 devs) |
| 1-Click SARIF 2.1.0 & Markdown Compliance Audit Report Export | Included | Included | Included |
| Renewal model | None | Zero auto-renew | Zero auto-renew |

## Companion GitHub Action (Free Local CI Check)

```yaml
- uses: xiaomo945/eu-einvoice-xml-validator@v1
  with:
    working-directory: './fixtures/invoices'
    sarif-output: '.einvoice-validator/report.sarif.json'
```

## Local Build & Test
```bash
npm test
npm run package
```

Covers **ZUGFeRD** (EN 16931 CII XML, the shared XML format used by Factur-X) alongside XRechnung and Peppol BIS 3.0.

## Feedback & Reviews

Found a real issue caught before CI/prod? Please [leave a quick review on VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=flyinghippo.eu-einvoice-xml-validator&ssr=false#review-details) (or open a GitHub issue) so we can prioritize new checks.
