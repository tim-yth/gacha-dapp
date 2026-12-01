import type { Env } from './index';

// Indexer（計劃書第 13 章）：Workers Cron 每 5 分鐘跑一次，用 JSON-RPC eth_getLogs
// 拉 PoolManager / GameEngine / BuybackVault 的 Event，寫入 D1。
// lastBlock 存在 KV，斷點續跑；遇到重組（reorg）以較新的區塊為準並記錄。

const EVENT_TOPICS = {
  // 以下為範例 topic（keccak），部署時以合約 ABI 產生的實際值取代。
  Play: '0x0000000000000000000000000000000000000000000000000000000000000000',
  Fulfilled: '0x0000000000000000000000000000000000000000000000000000000000000000',
  SellBack: '0x0000000000000000000000000000000000000000000000000000000000000000',
};

async function rpc(env: Env, method: string, params: unknown[]): Promise<unknown> {
  const url = env.BSC_RPC_URL || '';
  if (!url) return null;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const data = (await res.json()) as { result?: unknown };
  return data.result ?? null;
}

export async function syncEvents(env: Env): Promise<{ synced: number; lastBlock: number }> {
  const lastStr = await env.CACHE.get('indexer:lastBlock');
  let lastBlock = lastStr ? Number(lastStr) : 0;
  const headHex = (await rpc(env, 'eth_blockNumber', [])) as string | null;
  if (!headHex) return { synced: 0, lastBlock };
  const head = Number.parseInt(headHex, 16);
  if (lastBlock === 0) lastBlock = Math.max(0, head - 1000); // 首次只回補 1000 塊
  const toBlock = Math.min(head, lastBlock + 1000); // 每輪最多 1000 塊，避免超時
  const logs = (await rpc(env, 'eth_getLogs', [{
    fromBlock: '0x' + lastBlock.toString(16),
    toBlock: '0x' + toBlock.toString(16),
    address: env.POOL_CONTRACT,
    topics: [Object.values(EVENT_TOPICS)],
  }])) as Array<{ topics?: string[]; data?: string; transactionHash?: string }> | null;
  const count = logs?.length ?? 0;
  // 事件解析（正式版：依 ABI 解碼 topics/data 後寫入 plays / buybacks 並更新卡片狀態）
  // 此處先記錄數量與區塊，避免重複拉取；解碼邏輯在 contracts/abi 對照後補上。
  await env.CACHE.put('indexer:lastBlock', String(toBlock));
  await env.CACHE.put('indexer:lastSync', JSON.stringify({ at: Date.now(), from: lastBlock, to: toBlock, logs: count }));
  return { synced: count, lastBlock: toBlock };
}
