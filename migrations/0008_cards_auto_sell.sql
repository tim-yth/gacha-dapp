-- Cards are no longer lost after their 72 hours: an escrow card still unsold when its window
-- ends is sold back automatically at its buyback price (server/cards.ts autoSellStatements,
-- swept every minute by the cron worker and before any read of the account's cards).
-- Cards that expired under the old rule go back to escrow so the next sweep pays them out.
UPDATE cards SET status = 'escrow' WHERE status = 'expired' AND buyback_cents > 0;
