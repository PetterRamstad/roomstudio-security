import { useEffect, useState } from 'react';

export type Page =
  | 'overview'
  | 'findings'
  | 'finding'
  | 'pipeline'
  | 'threat-model'
  | 'current-threats'
  | 'methodology'
  | 'not-found';

export interface Route {
  page: Page;
  params: Record<string, string>;
}

/** Top-level pages shown in the navigation. */
export const NAV: { page: Exclude<Page, 'finding' | 'not-found'>; href: string; label: string }[] = [
  { page: 'overview', href: '#/', label: 'Overview' },
  { page: 'findings', href: '#/findings', label: 'Findings' },
  { page: 'pipeline', href: '#/pipeline', label: 'Pipeline' },
  { page: 'threat-model', href: '#/threat-model', label: 'Threat model' },
  { page: 'current-threats', href: '#/current-threats', label: 'Current threats' },
  { page: 'methodology', href: '#/methodology', label: 'Methodology' },
];

const FINDING_ID = /^RS-\d{3,}$/;

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '').replace(/^\/+/, '').replace(/\/+$/, '');
  const parts = path === '' ? [] : path.split('/');
  const [first, second, ...rest] = parts;
  if (first === undefined) return { page: 'overview', params: {} };
  if (rest.length === 0) {
    if (first === 'findings' && second === undefined) return { page: 'findings', params: {} };
    if (first === 'findings' && second !== undefined && FINDING_ID.test(second)) {
      return { page: 'finding', params: { id: second } };
    }
    if (second === undefined) {
      if (first === 'pipeline' || first === 'threat-model' || first === 'current-threats' || first === 'methodology') {
        return { page: first, params: {} };
      }
    }
  }
  return { page: 'not-found', params: {} };
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
