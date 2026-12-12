# Shopify AI-Shopping & Merchant Center Schema X-Ray (GitHub Action)

Prevent **Google Merchant Center price-mismatch suspensions** and **ChatGPT Shopping / Perplexity schema drops** automatically on every Shopify theme Pull Request or nightly cron.

`Eugene9D/shopify-schema-xray-action` runs a passive storefront X-ray comparing rendered `application/ld+json` `Product` blocks against live Shopify `/products/*.js` variant pricing, availability, and GTIN rules, writing a clean table straight to your GitHub Actions Job Summary.

- **Interactive Web & Merchant Center CSV Reconciler:** [https://agentcartfix.com](https://agentcartfix.com)
- **Live Browser Calculator (GitHub Pages):** [https://eugene9d.github.io/agentcartfix-mcp/](https://eugene9d.github.io/agentcartfix-mcp/)
- **MCP Server (Claude Code / Cursor):** `claude mcp add agentcartfix -- npx -y github:Eugene9D/agentcartfix-mcp`

## Quick Start (`.github/workflows/shopify-schema-xray.yml`)

```yaml
name: Shopify Schema & Variant Price X-Ray
on:
  pull_request:
  schedule:
    - cron: '0 8 * * 1'

jobs:
  schema-xray:
    runs-on: ubuntu-latest
    steps:
      - name: Run AgentCartFix Storefront X-Ray
        uses: Eugene9D/shopify-schema-xray-action@v1
        with:
          domain: 'your-store.com'
          min_score: '70'
```

## Inputs & Outputs

| Input | Required | Default | Description |
|-------|----------|---------|-------------|
| `domain` | Yes | - | Public Shopify or DTC domain (e.g., `allbirds.com`) |
| `min_score` | No | `0` | Fail CI job if readiness score (0-100) falls below threshold |

| Output | Description |
|--------|-------------|
| `score` | Storefront AI-shopping readiness score (`0-100`) |
| `defect_count` | Count of variant price/stock/GTIN defects detected |
| `repair_url` | Direct link to inspect defects & generate a reversible Shopify Liquid repair bundle |

## License

MIT - Operated by Play Rockets LLC (`support@agentcartfix.com`).
