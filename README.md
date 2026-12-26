# EU E-Invoice & XRechnung XML Validator (Open VSX, VS Code & GitHub Action)

![EU E-Invoice & XRechnung XML Validator](media/banner.png)

- **Install on VS Code Marketplace**: [marketplace.visualstudio.com/items?itemName=flyinghippo.eu-einvoice-xml-validator](https://marketplace.visualstudio.com/items?itemName=flyinghippo.eu-einvoice-xml-validator)
- **Install on Open VSX (Cursor / Windsurf / VSCodium)**: [open-vsx.org/extension/flyinghippo/eu-einvoice-xml-validator](https://open-vsx.org/extension/flyinghippo/eu-einvoice-xml-validator)
- **GitHub Marketplace Action**: [github.com/marketplace/actions/eu-e-invoice-xrechnung-xml-validator](https://github.com/marketplace/actions/eu-e-invoice-xrechnung-xml-validator)
- **Free Companion Web Tool**: [tryouraitools.com/tools/peppol-en16931-xml-validator/](https://tryouraitools.com/tools/peppol-en16931-xml-validator/?utm_source=github&utm_medium=readme&utm_campaign=einvoice_ext)

Validate **German XRechnung 3.0, ZUGFeRD, Peppol BIS 3.0 & EN 16931 (UBL 2.1 / CII)** XML invoices directly inside Cursor, Windsurf, and VS Code ahead of the **January 1, 2027 Germany § 14 UStG (`800,000 EUR`) E-Rechnung mandate** with zero client invoice uploads. Company card friendly: instant Creem PDF/VAT receipt.

> **Free Local Validation + Optional Live EN 16931 / KoSIT API (1-Field IDE Key Activation, No Account Required):**
> - **30-Day Starter Pass ($9 one-time for 30 days, 1,000 live EN 16931 / XRechnung 3.0 validations)**: [Get $9 Starter Pass via Creem](https://www.creem.io/product/prod_2yrRHr0OZdowtBmDmryynL)
> - **Starter Monthly Pro ($49/mo, 10,000 live validations/mo, cancel anytime)**: [Get Monthly Pro via Creem](https://www.creem.io/product/prod_7O6FEwgIIW0GwdAYcWuif2)
> - **1-Step Activation & Expense Reimbursement**: Paste your Creem checkout ID (`ch_...`) via `EU E-Invoice: Enter License Key or Creem Checkout ID` (or [/claim](https://einvoice-api.tryouraitools.com/claim)), or run `EU E-Invoice: Copy Manager Expense Note` for Creem PDF/VAT receipt copy.
> - **Germany 2027 E-Rechnung Guide & Sandbox**: [einvoice-api.tryouraitools.com/de-erechnung-2027/](https://einvoice-api.tryouraitools.com/de-erechnung-2027/?utm_source=openvsx&utm_medium=ext&utm_campaign=einvoice_ext)
> - **Free Browser Peppol/EN 16931 XML Validator**: [tryouraitools.com/tools/peppol-en16931-xml-validator/](https://tryouraitools.com/tools/peppol-en16931-xml-validator/?utm_source=openvsx&utm_medium=ext&utm_campaign=einvoice_ext)
> - **Full Developer & Compliance Toolkit Catalog**: [tryouraitools.com/kit/](https://tryouraitools.com/kit/?utm_source=openvsx&utm_medium=ext&utm_campaign=einvoice_ext)

| Capability | Free (Local + Sandbox) | 30-Day Starter Pass ($9) | Starter Pro ($49/mo) |
| :--- | :---: | :---: | :---: |
| Zero-upload local UBL 2.1 & CII XML lint (BT-1/2/5, Leitweg-ID BR-DE-15, Seller Contact BR-DE-2, IBAN Mod-97, BR-CO-15 tax math) | Unlimited | Unlimited | Unlimited |
| Live EN 16931 / Peppol BIS 3.0 / German KoSIT XRechnung 3.0 API check | 3/day | 1,000 / 30 days | 10,000 / mo |
| 1-Click SARIF 2.1.0 & Markdown Compliance Audit Report Export | Included | Included | Included |
| Account creation required? | None | None (1-field IDE key) | None (1-field IDE key) |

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
