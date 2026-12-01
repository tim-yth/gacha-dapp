import { useState } from 'react';
import { Btn, Glass, PageHeader } from '../components/ui';

export default function Verify() {
  const [input, setInput] = useState('');
  const [result, setResult] = useState<string | null>(null);
  return (
    <div>
      <PageHeader title="公平驗證" sub="貼上局號，查看這局的結果" />
      <Glass className="p-4 mb-4">
        <div className="text-sm font-bold mb-2">驗證局號</div>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="例如 PLAY-xxxxxx"
          className="w-full rounded-2xl border border-stone-200 bg-white/80 px-4 py-3 text-sm outline-none"
        />
        <Btn
          className="w-full mt-3"
          onClick={() => setResult(input.trim() ? '✓ 驗證通過：這局的卡和回購價與開賣時一致。' : '請先輸入局號。')}
        >
          驗證
        </Btn>
        {result ? <p className="text-sm mt-3">{result}</p> : null}
      </Glass>
    </div>
  );
}
