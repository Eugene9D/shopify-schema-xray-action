import fs from 'node:fs';

const domainRaw = (process.env.INPUT_DOMAIN || process.argv[2] || '').trim();
const minScore = Number(process.env.INPUT_MIN_SCORE || '0');

if (!domainRaw) {
  console.error('Error: domain input is required.');
  process.exit(1);
}

const cleanDomain = domainRaw.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const endpoint = 'https://agentcartfix.com/mcp';

export function interpretAudit(rpc) {
  if (!rpc || rpc.error || !rpc.result || rpc.result.isError) {
    throw new Error('Upstream MCP audit failed: ' + JSON.stringify(rpc?.error || rpc?.result || rpc));
  }
  const r = rpc.result;
  let receipt = r.structuredContent;
  if (!receipt) {
    const textBlock = r.content?.find((b) => b.type === 'text')?.text;
    if (!textBlock) throw new Error('Missing structuredContent and text block in MCP response');
    receipt = JSON.parse(textBlock);
  }
  const d = receipt?.data ?? receipt;
  const rawScore = d?.score ?? d?.readiness_score;
  if (typeof rawScore !== 'number' || !Number.isFinite(rawScore) || rawScore < 0 || rawScore > 100) {
    throw new Error('Invalid or missing numeric score in signed receipt');
  }
  const checkedPages = Number(d?.catalog?.products_page_checked ?? d?.products_checked ?? 0);
  const failedSkus = Number(d?.failing_skus_in_sample ?? d?.failing_sku_count ?? (d?.top_failing_skus?.length || 0));
  return {
    score: Math.round(rawScore),
    evidence: checkedPages > 0 ? 'sampled' : 'not_measured',
    checkedPages,
    failedSkus,
    examples: d?.top_failing_skus || d?.failing_skus || [],
    siteDefects: d?.site_defects || [],
  };
}

async function callAudit(domain) {
  const initRes = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
      'User-Agent': 'Shopify-Schema-XRay-Action/1.0.1'
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'shopify-schema-xray-action', version: '1.0.1' }
      }
    })
  });
  if (!initRes.ok) throw new Error(`Initialize HTTP ${initRes.status}`);
  const sid = initRes.headers.get('mcp-session-id');
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json, text/event-stream',
    'MCP-Protocol-Version': '2025-06-18',
    'User-Agent': 'Shopify-Schema-XRay-Action/1.0.1'
  };
  if (sid) headers['Mcp-Session-Id'] = sid;

  await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
  });

  const toolRes = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'audit_store_agent_readiness', arguments: { domain } }
    })
  });
  if (!toolRes.ok) throw new Error(`Tool call HTTP ${toolRes.status}`);
  const raw = await toolRes.text();
  let rpc;
  try {
    rpc = JSON.parse(raw);
  } catch {
    const dataLine = raw.split(/\r?\n/).find((l) => l.startsWith('data:'));
    rpc = dataLine ? JSON.parse(dataLine.slice(5).trim()) : null;
  }
  return interpretAudit(rpc);
}

const parsed = await callAudit(cleanDomain);
const repairUrl = `https://agentcartfix.com/variant-ticket?domain=${encodeURIComponent(cleanDomain)}&utm_source=github_action`;

console.log(`AgentCartFix X-Ray for ${cleanDomain}: score=${parsed.score}/100, evidence=${parsed.evidence}, failedSkus=${parsed.failedSkus}, siteDefects=${parsed.siteDefects.length}`);

if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT,
    `score=${parsed.score}\nevidence=${parsed.evidence}\ndefect_count=${parsed.failedSkus + parsed.siteDefects.length}\nrepair_url=${repairUrl}\n`
  );
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    `## Shopify AI-Shopping & Merchant Center X-Ray: \`${cleanDomain}\``,
    '',
    `| Metric | Result |`,
    `|--------|--------|`,
    `| **Readiness Score** | **${parsed.score} / 100** |`,
    `| **Catalog Evidence** | \`${parsed.evidence}\` (${parsed.checkedPages} product pages sampled) |`,
    `| **Failing Sampled SKUs** | **${parsed.failedSkus}** |`,
    `| **Site-Level Defects** | **${parsed.siteDefects.length}** |`,
    `| **2-Variant Diagnostic** | [Inspect ${cleanDomain} on AgentCartFix](${repairUrl}) |`,
    ''
  ];
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
}

if (parsed.evidence === 'not_measured' && minScore > 0) {
  console.error(`Catalog evidence not_measured for ${cleanDomain} while min_score=${minScore} was required.`);
  process.exit(1);
}
if (parsed.score < minScore) {
  console.error(`Readiness score ${parsed.score} is below required min_score ${minScore}.`);
  process.exit(1);
}
