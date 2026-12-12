import fs from 'node:fs';

const domainRaw = (process.env.INPUT_DOMAIN || process.argv[2] || '').trim();
const minScore = Number(process.env.INPUT_MIN_SCORE || '0');

if (!domainRaw) {
  console.error('Error: domain input is required.');
  process.exit(1);
}

const cleanDomain = domainRaw.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const endpoint = 'https://agentcartfix.com/mcp';

async function callAudit(domain) {
  const initRes = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
      'User-Agent': 'Shopify-Schema-XRay-Action/1.0'
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'shopify-schema-xray-action', version: '1.0.0' }
      }
    })
  });
  const sid = initRes.headers.get('mcp-session-id');
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json, text/event-stream',
    'User-Agent': 'Shopify-Schema-XRay-Action/1.0'
  };
  if (sid) headers['Mcp-Session-Id'] = sid;

  const toolRes = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'audit_store_agent_readiness',
        arguments: { domain }
      }
    })
  });
  const raw = await toolRes.text();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const dataLine = raw.split(/\r?\n/).find((l) => l.startsWith('data:'));
    parsed = dataLine ? JSON.parse(dataLine.slice(5).trim()) : { raw };
  }
  const textBlock = parsed?.result?.content?.find((c) => c.type === 'text')?.text;
  if (textBlock) {
    try { return JSON.parse(textBlock); } catch { return { summary: textBlock }; }
  }
  return parsed;
}

const report = await callAudit(cleanDomain);
const score = Number(report?.readiness_score ?? report?.score ?? 100);
const issues = report?.failing_skus || report?.top_issues || report?.issues || [];
const defectCount = Number(report?.failing_sku_count ?? issues.length ?? 0);
const repairUrl = `https://agentcartfix.com/?domain=${encodeURIComponent(cleanDomain)}&utm_source=github_action`;

console.log(`AgentCartFix X-Ray for ${cleanDomain}: score=${score}/100, defects=${defectCount}`);
console.log(`Full report & reversible Liquid repair bundle: ${repairUrl}`);

if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `score=${score}\ndefect_count=${defectCount}\nrepair_url=${repairUrl}\n`);
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    `## Shopify AI-Shopping & Merchant Center X-Ray: \`${cleanDomain}\``,
    '',
    `| Metric | Result |`,
    `|--------|--------|`,
    `| **Readiness Score** | **${score} / 100** |`,
    `| **Detected Variant / Schema Defects** | **${defectCount}** |`,
    `| **Interactive Diagnostic & Repair Bundle** | [Open ${cleanDomain} on AgentCartFix](${repairUrl}) |`,
    ''
  ];
  if (Array.isArray(issues) && issues.length > 0) {
    lines.push('### Top Failing SKUs / Feed Drift');
    for (const item of issues.slice(0, 5)) {
      const label = item.handle || item.sku || item.title || item.code || 'SKU';
      const reason = Array.isArray(item.reasons) ? item.reasons.join('; ') : (item.reason || item.message || JSON.stringify(item));
      lines.push(`- **${label}**: ${reason}`);
    }
    lines.push('');
  }
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
}

if (score < minScore) {
  console.error(`Readiness score ${score} is below required min_score ${minScore}.`);
  process.exit(1);
}
