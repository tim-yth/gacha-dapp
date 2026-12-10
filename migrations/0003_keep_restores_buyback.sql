-- 「收藏」不再放棄回購（2026-12-11）。之前按過收藏、回購價大於 0 的卡恢復成可賣回；
-- 已經超過 72 小時的，下次讀取時會照常轉成 expired。回購價 0 的卡（expires_at 為 NULL）不動。
UPDATE cards SET status = 'escrow' WHERE status = 'kept' AND buyback_cents > 0 AND expires_at IS NOT NULL;
