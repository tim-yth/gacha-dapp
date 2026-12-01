// Pages Functions entry: every /api/* request goes to the Hono app in server/.
import { handle } from 'hono/cloudflare-pages';
import { createApp } from '../../server/app';

export const onRequest = handle(createApp());
