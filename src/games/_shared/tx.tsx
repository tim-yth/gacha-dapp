// t() for sentences with JSX inside, e.g. tx('已挖開 {n} 格', { n: <b>{opened}</b> }):
// the translated sentence is split on its {placeholders} and the nodes are put in place,
// so each language can order the words its own way.
import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { t } from '../../lib/i18n';

export function tx(source: string, vars: Record<string, ReactNode>): ReactNode {
  const parts = t(source).split(/\{(\w+)\}/);
  if (parts.length === 1) return parts[0];
  return parts.map((p, i) => (i % 2 ? <Fragment key={i}>{p in vars ? vars[p] : `{${p}}`}</Fragment> : p));
}
