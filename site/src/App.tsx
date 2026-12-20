import { useEffect, useRef, useState } from 'react';
import { loadReport, type Report, ReportError } from './data';
import { revealOnScroll } from './effects/reveal';
import { formatUtc } from './format';
import { FindingDetail, Findings, Methodology, NotFound, Overview, PageBoundary, Pipeline, ThreatModel } from './pages';
import { NAV, type Page, type Route, useRoute } from './router';

type Load = { state: 'loading' } | { state: 'ready'; report: Report } | { state: 'error'; message: string };

const PAGE_TITLES: Record<Page, string> = {
  overview: 'Overview',
  findings: 'Findings',
  finding: 'Finding',
  pipeline: 'Pipeline',
  'threat-model': 'Threat model',
  methodology: 'Methodology',
  'not-found': 'Page not found',
};

export function App() {
  const route = useRoute();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const mainRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // The WebGL background loads as its own chunk after first render, so it never delays first paint.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (typeof WebGL2RenderingContext === 'undefined') {
      document.documentElement.classList.add('no-webgl');
      return;
    }
    let cancelled = false;
    let handle: { stop(): void } | undefined;
    import('./effects/background').then(
      ({ startBackground }) => {
        if (!cancelled) handle = startBackground(canvas);
      },
      () => document.documentElement.classList.add('no-webgl'),
    );
    return () => {
      cancelled = true;
      handle?.stop();
    };
  }, []);

  useEffect(() => (mainRef.current ? revealOnScroll(mainRef.current) : undefined), []);

  useEffect(() => {
    let cancelled = false;
    loadReport().then(
      (report) => !cancelled && setLoad({ state: 'ready', report }),
      (error: unknown) =>
        !cancelled &&
        setLoad({
          state: 'error',
          message: error instanceof ReportError ? error.message : 'Something went wrong while loading the report.',
        }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const title = pageTitle(route, load.state === 'ready' ? load.report : null);
  useEffect(() => {
    document.title = `${title} | RoomStudio Security`;
  }, [title]);

  // Move focus to the page content after navigation so keyboard and screen reader users land on it.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // Hash routes do not scroll by themselves, so start each page at the top.
    (document.scrollingElement ?? document.documentElement).scrollTop = 0;
    mainRef.current?.focus({ preventScroll: true });
  }, [route.page, route.params.id]);

  return (
    <div className="app">
      <canvas className="bg-canvas" ref={canvasRef} aria-hidden="true" />
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          // The app is hash-routed, so letting the browser follow #main would change the route.
          event.preventDefault();
          mainRef.current?.focus();
        }}
      >
        Skip to content
      </a>
      <header className="site-header glass">
        <div className="site-header__inner">
          <a className="brand" href="#/">
            <span className="brand__mark" aria-hidden="true" />
            RoomStudio Security
          </a>
          <nav aria-label="Main">
            <ul className="nav">
              {NAV.map((item) => {
                const current = route.page === item.page || (item.page === 'findings' && route.page === 'finding');
                return (
                  <li key={item.page}>
                    <a href={item.href} aria-current={current ? 'page' : undefined}>
                      {item.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </header>

      <main id="main" className="main" ref={mainRef} tabIndex={-1}>
        {route.page === 'not-found' ? (
          <NotFound />
        ) : load.state === 'ready' ? (
          <PageBoundary key={`${route.page}/${route.params.id ?? ''}`} title={title}>
            <PageView route={route} report={load.report} />
          </PageBoundary>
        ) : (
          <>
            <h1 className="page-head__title">{title}</h1>
            {load.state === 'loading' ? (
              <p role="status" className="panel-note glass reveal">
                Loading report data
              </p>
            ) : (
              <section className="panel-note panel-note--error glass reveal" role="alert">
                <h2>The report could not be loaded</h2>
                <p>{load.message}</p>
                <p>Reload the page. If it keeps failing, the data file may be missing from this deployment.</p>
              </section>
            )}
          </>
        )}
      </main>

      <footer className="site-footer glass">
        <div className="site-footer__inner">
          {load.state === 'ready' ? <Provenance report={load.report} /> : <p>Report data not loaded.</p>}
        </div>
      </footer>
    </div>
  );
}

function pageTitle(route: Route, report: Report | null): string {
  if (route.page !== 'finding') return PAGE_TITLES[route.page];
  const id = route.params.id ?? '';
  if (report && !report.findings.some((f) => f.id === id)) return 'Finding not found';
  return id || PAGE_TITLES.finding;
}

function PageView({ route, report }: { route: Route; report: Report }) {
  switch (route.page) {
    case 'overview':
      return <Overview report={report} />;
    case 'findings':
      return <Findings report={report} />;
    case 'finding':
      return <FindingDetail report={report} id={route.params.id ?? ''} />;
    case 'pipeline':
      return <Pipeline report={report} />;
    case 'threat-model':
      return <ThreatModel report={report} />;
    case 'methodology':
      return <Methodology />;
    default:
      return <NotFound />;
  }
}

function Provenance({ report }: { report: Report }) {
  const { at, repo_commit, roomstudio_commit } = report.generated;
  return (
    <dl>
      <div className="item">
        <dt>Last generated: </dt>
        <dd>
          <time dateTime={at}>{formatUtc(at)}</time>
        </dd>
      </div>
      <div className="item">
        <dt>Security repo commit: </dt>
        <dd>{repo_commit ?? 'unknown'}</dd>
      </div>
      <div className="item">
        <dt>RoomStudio commit: </dt>
        <dd>{roomstudio_commit ?? 'unknown'}</dd>
      </div>
    </dl>
  );
}
