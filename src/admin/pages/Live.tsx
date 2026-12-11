// 即時動態: the latest rounds across the site; big wins stand out.
import { useEffect, useState } from 'react';
import type { AdminPlaysResponse } from '../../../shared/admin-types';
import { BIG_WIN } from '../../../shared/admin-types';
import { Button, Segmented } from '../../ui';
import { usePolled } from '../api';
import { Card, Loading, PageHead } from '../ui';
import { PlayRows } from './PlayerDetail';

export default function Live() {
  const [filter, setFilter] = useState<'all' | 'big'>('all');
  const [cursor, setCursor] = useState<string | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  useEffect(() => {
    setCursor(null);
    setTrail([]);
  }, [filter]);
  const p = usePolled<AdminPlaysResponse>(`/admin/plays?filter=${filter}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
  const plays = p.data?.plays ?? [];
  return (
    <div>
      <PageHead
        title="即時動態"
        polled={p}
        tools={
          <Segmented
            size="small"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: '所有的局' },
              { value: 'big', label: '大額派彩' },
            ]}
            label="篩選"
          />
        }
      />
      <Loading polled={p} />
      {p.data ? (
        <Card
          title={filter === 'big' ? '大額派彩（最近 30 天）' : cursor ? '較早的局' : '最新的局'}
          sub={`倍率 ${BIG_WIN.mult}x 以上，或派彩 ${BIG_WIN.payout} U 以上，算大額派彩並用黃底標出`}
        >
          <PlayRows plays={plays} showPlayer />
          {cursor || p.data.nextCursor ? (
            <div className="adm-more" style={{ gap: 10 }}>
              {cursor ? (
                <Button
                  tone="gray"
                  size="small"
                  onClick={() => {
                    const prev = [...trail];
                    const back = prev.pop() ?? null;
                    setTrail(prev);
                    setCursor(back);
                  }}
                >
                  較新的
                </Button>
              ) : null}
              {p.data.nextCursor ? (
                <Button
                  tone="gray"
                  size="small"
                  onClick={() => {
                    setTrail([...trail, ...(cursor ? [cursor] : [])]);
                    setCursor(p.data!.nextCursor);
                  }}
                >
                  較早的
                </Button>
              ) : null}
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
