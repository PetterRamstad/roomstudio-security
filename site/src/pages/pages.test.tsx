import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Finding, Report } from '../data';
import { normalizeReport } from '../data';
import { fixtureReport } from '../test/fixture';
import { FindingDetail } from './FindingDetail';
import { Findings } from './Findings';
import { THREATS } from '../currentThreats';
import { CurrentThreats } from './CurrentThreats';
import { Methodology } from './Methodology';
import { Overview, pickFeatured, unfixedOverTime } from './Overview';
import { Pipeline } from './Pipeline';
import { ThreatModel } from './ThreatModel';

afterEach(cleanup);

const REPO = 'https://github.com/PetterRamstad/roomstudio-security';

/** The fixture as the loader would hand it to the pages. */
function loaded(patch?: (r: Report) => void): Report {
  const raw = fixtureReport();
  patch?.(raw);
  return normalizeReport(JSON.parse(JSON.stringify(raw)));
}

/** Headings must never skip a level (h1 then h3, say). */
function expectHeadingOrder(container: HTMLElement) {
  const levels = [...container.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => Number(h.tagName[1]));
  expect(levels[0]).toBe(1);
  expect(levels.filter((l) => l === 1)).toHaveLength(1);
  let previous = 1;
  for (const level of levels) {
    expect(level - previous, `heading levels ${levels.join(',')}`).toBeLessThanOrEqual(1);
    previous = level;
  }
}

function expectNoSecrets(container: HTMLElement) {
  expect(container.textContent).not.toContain('SECRET');
  expect(container.innerHTML).not.toContain('test_secret_name');
  expect(container.textContent).not.toContain('\u2014');
}

/** Each page renders its own h1 inside the App's main landmark. */
function wrap(node: ReactNode) {
  return render(<main>{node}</main>);
}

describe('pickFeatured', () => {
  const f = (id: string, severity: Finding['severity'], status: Finding['status']): Finding =>
    status === 'withheld'
      ? { id, severity, status }
      : {
          id,
          severity,
          status,
          found: '2026-12-01',
          fixed_in: null,
          advisory: null,
          title: id,
          summary_md: '',
          body_md: '',
          cvss: null,
          cwe: null,
          asvs: [],
          api: [],
          tests: [],
        };

  it('picks the highest severity finding that is not withheld', () => {
    expect(pickFeatured(loaded().findings)?.id).toBe('RS-001');
    expect(pickFeatured([f('RS-005', 'low', 'open'), f('RS-006', 'critical', 'fixed')])?.id).toBe('RS-006');
  });

  it('breaks severity ties by the lowest id', () => {
    expect(pickFeatured([f('RS-009', 'high', 'open'), f('RS-003', 'high', 'fixed')])?.id).toBe('RS-003');
  });

  it('falls back to RS-001 when every finding is withheld, and to nothing when there are none', () => {
    expect(pickFeatured([f('RS-002', 'critical', 'withheld'), f('RS-001', 'high', 'withheld')])?.id).toBe('RS-001');
    expect(pickFeatured([f('RS-002', 'critical', 'withheld')])).toBeUndefined();
    expect(pickFeatured([])).toBeUndefined();
  });
});

describe('unfixedOverTime', () => {
  it('counts found minus fixed per date and carries the last value to the report date', () => {
    const r = loaded();
    expect(unfixedOverTime(r.timeline, r.generated.at)).toEqual([
      { date: '2026-12-10', value: 1 },
      { date: '2026-12-12', value: 2 },
      { date: '2026-12-15', value: 1 },
      { date: '2026-12-19', value: 2 },
      { date: '2026-12-20', value: 2 },
    ]);
    expect(unfixedOverTime([], r.generated.at)).toEqual([]);
  });
});

describe('Overview', () => {
  it('shows the hero line and stat tiles from the summary', () => {
    const { container } = wrap(<Overview report={loaded()} />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'RoomStudio Security: Threat-modeled and under test, with evidence' }),
    ).toBeTruthy();
    // Claims must hold today: nothing is exploited or hardened before phases 3 and 5.
    expect(container.textContent).toContain('security tests, scanners and a threat model written as code');
    expect(container.textContent).not.toMatch(/exploit|harden/i);
    const tile = (label: string) => screen.getByText(label, { selector: 'dt' }).closest('.stat-tile') as HTMLElement;
    expect(within(tile('Open findings')).getByText('1')).toBeTruthy();
    expect(within(tile('Fixed findings')).getByText('1')).toBeTruthy();
    expect(within(tile('Fixed findings')).getByText('of 4 total')).toBeTruthy();
    expect(within(tile('Tests passing')).getByText('12')).toBeTruthy();
    expect(within(tile('Tests passing')).getByText('of 16 run, 4 expected to fail')).toBeTruthy();
    expect(within(tile('Hypotheses tested')).getByText('3')).toBeTruthy();
    expect(within(tile('Hypotheses tested')).getByText('of 20')).toBeTruthy();
    expect(within(tile('Threats enumerated')).getByText('490')).toBeTruthy();
    expect(within(tile('Threats enumerated')).getByText('pytm candidates, including project threats')).toBeTruthy();
    expect(container.textContent).not.toMatch(/modell/);
    expectNoSecrets(container);
  });

  it('invents no numbers: no verified controls count, and missing sources say so', () => {
    const { container } = wrap(
      <Overview
        report={loaded((r) => {
          r.summary.tests = null;
          r.summary.threat_model = null;
        })}
      />,
    );
    expect(container.textContent).not.toMatch(/verified controls/i);
    const tile = (label: string) => screen.getByText(label, { selector: 'dt' }).closest('.stat-tile') as HTMLElement;
    expect(within(tile('Tests passing')).getByText('Not available in this build')).toBeTruthy();
    expect(within(tile('Threats enumerated')).getByText('Not available in this build')).toBeTruthy();
  });

  it('features the highest severity public finding with its summary rendered from markdown', async () => {
    wrap(<Overview report={loaded()} />);
    const featured = screen.getByRole('region', { name: 'Featured finding' });
    expect(within(featured).getByText('Known-vulnerable Python dependencies')).toBeTruthy();
    expect((await within(featured).findByText('published advisories')).tagName).toBe('STRONG');
    expect(within(featured).getByRole('link', { name: /Read RS-001/ }).getAttribute('href')).toBe('#/findings/RS-001');
  });

  it('charts severity and findings over time, and lists one status chip per pipeline tool', () => {
    wrap(<Overview report={loaded()} />);
    expect(screen.getByRole('img', { name: /Findings by severity: 1 critical, 1 high, 1 medium, 1 low, 0 info/ })).toBeTruthy();
    expect(screen.getByRole('img', { name: /Open and accepted findings over time/ })).toBeTruthy();
    const strip = screen.getByRole('region', { name: 'Pipeline' });
    const items = within(strip).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    expect(items[0]!.textContent).toMatch(/Security and regression tests.*Pass/);
    expect(items[2]!.textContent).toMatch(/npm dependency audit.*No data/);
    expect(items[3]!.textContent).toMatch(/Bandit.*Fail/);
  });

  it('never shows a withheld finding in the timeline chart, its label or its hidden table', () => {
    // Even if a withheld event got past the loader, the Overview leaves it out.
    const report = loaded();
    report.timeline.push({ date: '2026-12-18', event: 'found', finding: 'RS-002' });
    const { container } = wrap(<Overview report={report} />);
    const chart = screen.getByRole('region', { name: 'Unfixed findings over time' });
    expect(chart.textContent).not.toContain('2026-12-18');
    expect(chart.textContent).not.toContain('RS-002');
    expect(within(chart).getByRole('img').getAttribute('aria-label')).not.toContain('2026-12-18');
    expect(chart.querySelectorAll('table tbody tr')).toHaveLength(5);
    expect(container.textContent).not.toContain('2026-12-18');
    expect(chart.textContent).toMatch(/withheld findings are not counted/);
  });

  it('says why nothing is featured when every finding is withheld', () => {
    wrap(
      <Overview
        report={loaded((r) => {
          r.findings = [r.findings[1]!];
        })}
      />,
    );
    const featured = screen.getByRole('region', { name: 'Featured finding' });
    expect(featured.textContent).toMatch(/Every finding recorded so far is withheld until it is fixed/);
    expect(featured.textContent).not.toMatch(/No findings have been recorded/);
  });

  it('keeps heading order', () => {
    const { container } = wrap(<Overview report={loaded()} />);
    expectHeadingOrder(container);
  });
});

describe('Findings', () => {
  const rows = () => screen.getAllByRole('row').slice(1);

  it('states the disclosure rule as spec 9 does: unfixed own-code findings withheld, public issues in full', () => {
    const { container } = wrap(<Findings report={loaded()} />);
    const text = container.textContent!;
    expect(text).toContain(
      "A finding in RoomStudio's own code that is not fixed yet shows only its ID, severity and status until the fix has landed.",
    );
    expect(text).toContain('Issues that are already public, such as dependency advisories, are shown in full.');
  });

  it('lists every finding and shows only id, severity and status for a withheld one', () => {
    const { container } = wrap(<Findings report={loaded()} />);
    expect(rows()).toHaveLength(4);
    const withheld = rows().find((r) => r.textContent?.includes('RS-002'))!;
    expect(withheld.textContent).toContain('Critical');
    expect(withheld.textContent).toContain('Withheld');
    expect(withheld.textContent).toContain('Details withheld until fixed');
    expect(withheld.textContent).not.toContain('2026-12-18');
    expectNoSecrets(container);
    expectHeadingOrder(container);
  });

  it('filters by severity and by status, and says how many are shown', () => {
    wrap(<Findings report={loaded()} />);
    fireEvent.change(screen.getByLabelText('Severity'), { target: { value: 'high' } });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]!.textContent).toContain('RS-001');
    expect(screen.getByRole('status').textContent).toBe('Showing 1 of 4 findings');

    fireEvent.change(screen.getByLabelText('Severity'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'fixed' } });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]!.textContent).toContain('RS-003');

    fireEvent.change(screen.getByLabelText('Severity'), { target: { value: 'critical' } });
    expect(screen.queryAllByRole('row')).toHaveLength(0);
    expect(screen.getByText('No findings match these filters.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Showing 0 of 4 findings');
  });

  it('links each id to its finding page and puts the table in a focusable scroll region', () => {
    wrap(<Findings report={loaded()} />);
    expect(screen.getByRole('link', { name: 'RS-001' }).getAttribute('href')).toBe('#/findings/RS-001');
    const region = screen.getByRole('region', { name: /Findings table/ });
    expect(region.getAttribute('tabindex')).toBe('0');
  });
});

describe('FindingDetail', () => {
  it('renders HTML in a finding body as text, never as elements', async () => {
    const { container } = wrap(<FindingDetail report={loaded()} id="RS-003" />);
    await waitFor(() => expect(container.querySelector('[aria-busy="true"]')).toBeNull());
    expect(container.textContent).toContain('<script>alert(1)</script>');
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[onerror]')).toBeNull();
  });

  it('shows the header facts, a pipe table, rewritten repo links and safe external links', async () => {
    const { container } = wrap(<FindingDetail report={loaded()} id="RS-001" />);
    await waitFor(() => expect(container.querySelector('[aria-busy="true"]')).toBeNull());
    expect(screen.getByRole('heading', { level: 1, name: 'Known-vulnerable Python dependencies' })).toBeTruthy();
    expect(container.textContent).toContain('RS-001');
    expect(container.textContent).toContain('High');
    expect(container.textContent).toContain('Open');
    expect(screen.getByRole('link', { name: 'CWE-1395' }).getAttribute('href')).toBe(
      'https://cwe.mitre.org/data/definitions/1395.html',
    );
    expect(container.textContent).toContain('V15');
    expect(container.textContent).toContain('API8:2023');
    expect(container.textContent).toContain('OWASP API Top 10 2023');
    expect(container.textContent).toContain('Not scored yet');
    const evidence = screen.getByRole('region', { name: 'Evidence' });
    for (const link of evidence.querySelectorAll('a')) expect(link.getAttribute('href')!.startsWith(`${REPO}/`)).toBe(true);

    const table = screen.getByRole('table', { name: /Package/ });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('starlette').tagName).toBe('CODE');

    expect(screen.getByRole('link', { name: 'the ignore file' }).getAttribute('href')).toBe(
      `${REPO}/blob/main/findings/RS-001.pip-audit-ignore.txt`,
    );
    for (const link of container.querySelectorAll('a[href^="http"]')) {
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      expect(link.getAttribute('target')).toBeNull();
    }
    expectHeadingOrder(container);
  });

  it('lists linked tests with outcomes and explains expected failures', () => {
    wrap(<FindingDetail report={loaded()} id="RS-001" />);
    const tests = screen.getByRole('region', { name: 'Linked tests' });
    expect(within(tests).getByText(/test_runtime_dependency_is_patched\[pillow-13\.0\.0\]/)).toBeTruthy();
    expect(within(tests).getByText('Expected failure')).toBeTruthy();
    expect(within(tests).getByText('Passed')).toBeTruthy();
    expect(tests.textContent).toMatch(/expected failure means the vulnerability is still present/i);
    const timeline = screen.getByRole('region', { name: 'Timeline' });
    expect(timeline.textContent).toContain('19 Dec 2026');
  });

  it('shows only id, severity, status and the withheld note for a withheld finding', () => {
    const { container } = wrap(<FindingDetail report={loaded()} id="RS-002" />);
    expect(container.textContent).toContain('RS-002');
    expect(container.textContent).toContain('Critical');
    expect(container.textContent).toContain('Withheld');
    expect(container.textContent).toContain('Details withheld until fixed');
    expect(container.textContent).not.toContain('2026-12-18');
    expect(container.textContent).not.toContain('18 Dec 2026');
    expectNoSecrets(container);
  });

  it('says so when the id is not in the report', () => {
    wrap(<FindingDetail report={loaded()} id="RS-999" />);
    expect(screen.getByText(/No finding with ID RS-999/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /All findings/ }).getAttribute('href')).toBe('#/findings');
  });
});

describe('Pipeline', () => {
  it('shows one card per tool with what it checks, its gate, status and counts', () => {
    const { container } = wrap(<Pipeline report={loaded()} />);
    const cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(5);
    const bandit = cards.find((c) => c.textContent?.includes('Bandit'))!;
    expect(within(bandit).getByRole('heading', { level: 3 })).toBeTruthy();
    expect(bandit.textContent).toContain('Fail');
    expect(bandit.textContent).toContain('Report only');
    expect(bandit.textContent).toMatch(/Top rules/);
    expect(within(bandit).getByText('B602').closest('li')!.textContent).toContain('2');
    const pytest = cards.find((c) => c.textContent?.includes('Security and regression tests'))!;
    expect(pytest.textContent).toContain('Blocking');
    expect(pytest.textContent).toContain('Pass');
    const npm = cards.find((c) => c.textContent?.includes('npm dependency audit'))!;
    expect(npm.textContent).toContain('No data');
    expectHeadingOrder(container);
    expectNoSecrets(container);
  });

  it('claims only what runs today, and says pip-audit uses advisories published through PyPI', () => {
    const { container } = wrap(<Pipeline report={loaded()} />);
    expect(container.textContent).not.toMatch(/exploit|harden/i);
    const pip = screen.getAllByRole('article').find((c) => c.textContent?.includes('Python dependency audit'))!;
    expect(pip.textContent).toContain('advisories published through PyPI');
    expect(pip.textContent).not.toMatch(/OSV/);
  });

  it('shows Scorecard as information with its score, not as a pass or fail', () => {
    wrap(
      <Pipeline
        report={loaded((r) => {
          r.pipeline.push({
            id: 'scorecard',
            name: 'OpenSSF Scorecard',
            category: 'supply-chain',
            status: 'info',
            summary: 'Score 7.4 out of 10 across 3 checks.',
            counts: { score: 7.4, checks: 3 },
            gate: 'report-only',
            details_url: 'https://github.com/PetterRamstad/roomstudio-security/actions',
          });
        })}
      />,
    );
    const card = screen.getAllByRole('article').find((c) => c.textContent?.includes('OpenSSF Scorecard'))!;
    const chip = card.querySelector('.chip')!;
    expect(chip.classList.contains('chip--info')).toBe(true);
    expect(chip.textContent).toBe('Score 7.4 of 10');
    expect(chip.querySelector('svg path')).toBeTruthy(); // a shape, not colour alone
    expect(chip.textContent).not.toMatch(/Pass|Fail/);
  });

  it('says there are no known advisories when pip-audit ran and found none', () => {
    wrap(
      <Pipeline
        report={loaded((r) => {
          r.dependencies = { python: [], npm: null, status: 'ok' };
        })}
      />,
    );
    const deps = screen.getByRole('region', { name: 'Python dependency advisories' });
    expect(within(deps).getByText('No known advisories.')).toBeTruthy();
    expect(within(deps).queryByText('Not available in this build')).toBeNull();
    expect(within(deps).queryByRole('img')).toBeNull();
  });

  it('shows the npm audit line even when the pip-audit report is missing', () => {
    wrap(
      <Pipeline
        report={loaded((r) => {
          r.dependencies = {
            python: null,
            npm: { by_severity: { info: 0, low: 0, moderate: 1, high: 0, critical: 0 } },
            status: 'ok',
          };
        })}
      />,
    );
    const deps = screen.getByRole('region', { name: 'Python dependency advisories' });
    expect(within(deps).getByText('Not available in this build')).toBeTruthy();
    expect(deps.textContent).toContain('npm audit: 0 info, 0 low, 1 moderate, 0 high, 0 critical.');
  });

  it('only links to the public repository, and marks external links', () => {
    const { container } = wrap(<Pipeline report={loaded()} />);
    const links = [...container.querySelectorAll('a[href^="http"]')];
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.getAttribute('href')!.startsWith(`${REPO}/`)).toBe(true);
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });

  it('charts advisories per Python package, zero included, with fix versions', () => {
    wrap(<Pipeline report={loaded()} />);
    expect(screen.getByRole('img', { name: /pillow 56, starlette 7, idna 0/ })).toBeTruthy();
    const deps = screen.getByRole('region', { name: 'Python dependency advisories' });
    expect(within(deps).getByText('1.3.1')).toBeTruthy();
    expect(within(deps).getByText('No fix listed')).toBeTruthy();
  });

  it('never presents a version as fixing advisories that have no fix yet (RS-001)', () => {
    const { container } = wrap(
      <Pipeline
        report={loaded((r) => {
          r.dependencies.python!.push({ package: 'nofix', version: '1.0', advisories: 2, fix: null, no_fix: 2 });
        })}
      />,
    );
    const deps = screen.getByRole('region', { name: 'Python dependency advisories' });
    const table = within(deps).getByRole('table', { name: /lowest version/ });
    const row = (name: string) => within(table).getByRole('rowheader', { name }).closest('tr')!;
    expect(row('pillow').textContent).toContain('13.0.0 (1 advisory has no fix yet)');
    const nofix = row('nofix');
    expect(nofix.textContent).toContain('No fix published yet for 2 advisories');
    const caption = table.querySelector('caption')!.textContent!;
    expect(container.textContent).not.toMatch(/the version that fixes them/);
    expect(caption).toContain('advisories with a published fix');
  });

  it('says honestly when dependency data is not available', () => {
    wrap(
      <Pipeline
        report={loaded((r) => {
          r.dependencies = { python: null, npm: null, status: 'unavailable' };
        })}
      />,
    );
    const deps = screen.getByRole('region', { name: 'Python dependency advisories' });
    expect(within(deps).getByText('Not available in this build')).toBeTruthy();
    expect(within(deps).queryByRole('img')).toBeNull();
  });
});

describe('ThreatModel', () => {
  it('shows the diagram in a focusable scroll region with alt text and zoom buttons', () => {
    wrap(<ThreatModel report={loaded()} />);
    const region = screen.getByRole('region', { name: /Data-flow diagram, scrollable/ });
    expect(region.getAttribute('tabindex')).toBe('0');
    const img = within(region).getByRole('img');
    expect(img.getAttribute('alt')).toMatch(/Data-flow diagram of RoomStudio/);
    expect(img.getAttribute('alt')).toMatch(/Internet/);
    expect(img.getAttribute('alt')).toMatch(/22 data flows/);
    expect(img.getAttribute('src')).toBe(`${import.meta.env.BASE_URL}threat-model/dfd.svg`);
    expect(img.style.transform).toBe('scale(1)');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(img.style.transform).toBe('scale(1.25)');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(img.style.transform).toBe('scale(0.75)');
    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom' }));
    expect(img.style.transform).toBe('scale(1)');
  });

  it('keeps zoom buttons focusable at their limits and ignores clicks there', () => {
    wrap(<ThreatModel report={loaded()} />);
    const img = screen.getByRole('img', { name: /Data-flow diagram/ });
    const out = screen.getByRole('button', { name: 'Zoom out' });
    out.focus();
    fireEvent.click(out);
    fireEvent.click(out);
    expect(img.style.transform).toBe('scale(0.5)');
    expect(out.getAttribute('aria-disabled')).toBe('true');
    expect(out.hasAttribute('disabled')).toBe(false);
    fireEvent.click(out);
    expect(img.style.transform).toBe('scale(0.5)');
    expect(document.activeElement).toBe(out);
    expect(screen.getByRole('button', { name: 'Zoom in' }).getAttribute('aria-disabled')).toBe('false');
  });

  it('shows the model counts and the hypothesis register', () => {
    const { container } = wrap(<ThreatModel report={loaded()} />);
    const tile = (label: string) => screen.getByText(label, { selector: 'dt' }).closest('.stat-tile') as HTMLElement;
    expect(within(tile('Elements')).getByText('17')).toBeTruthy();
    expect(within(tile('Data flows')).getByText('22')).toBeTruthy();
    expect(within(tile('Trust boundaries')).getByText('5')).toBeTruthy();
    expect(within(tile('Threats enumerated')).getByText('490')).toBeTruthy();
    const table = screen.getByRole('table', { name: /Hypotheses/ });
    const h01 = within(table).getByText('H-01').closest('tr')!;
    expect(h01.textContent).toContain('Critical');
    expect(h01.textContent).toContain('Untested');
    expect(h01.textContent).toContain('AA01');
    expect(within(h01).getByText('S').closest('abbr')!.getAttribute('title')).toBe('Spoofing');
    expect(within(table).getByText('H-02').closest('tr')!.textContent).toContain('Confirmed');
    expectHeadingOrder(container);
  });

  it('shows a hypothesis under review while its finding is withheld', () => {
    const { container } = wrap(
      <ThreatModel
        report={loaded((r) => {
          r.hypotheses[1]!.status = 'under-review';
          r.summary.hypotheses = { total: 20, untested: 17, under_review: 1, confirmed: 1, refuted: 1 };
        })}
      />,
    );
    const table = screen.getByRole('table', { name: /Hypotheses/ });
    const chip = within(table).getByText('Under review');
    expect(chip.classList.contains('chip--hyp-under-review')).toBe(true);
    expect(container.textContent).toContain('17 untested, 1 under review, 1 confirmed, 1 refuted');
  });

  it('says honestly when the model outputs are not available', () => {
    wrap(
      <ThreatModel
        report={loaded((r) => {
          r.summary.threat_model = null;
        })}
      />,
    );
    expect(screen.getAllByText('Not available in this build').length).toBeGreaterThan(0);
  });
});

describe('CurrentThreats', () => {
  it('shows every threat with proof, plans and sources', () => {
    const { container } = wrap(<CurrentThreats />);
    for (const threat of THREATS) {
      const panel = within(screen.getByRole('region', { name: threat.title }));
      for (const action of threat.inPlace) {
        expect(panel.getByRole('link', { name: action.evidence }).getAttribute('href')).toBe(
          `https://github.com/PetterRamstad/roomstudio-security/blob/main/${action.evidence}`,
        );
      }
      for (const plan of threat.planned) expect(panel.getByText(`${plan.text} (phase ${plan.phase})`)).toBeTruthy();
      for (const source of threat.sources) {
        const link = panel.getByRole('link', { name: source.label });
        expect(link.getAttribute('href')).toBe(source.href);
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      }
    }
    expect(container.querySelector('time')?.textContent).toBe('28 December 2026');
  });

  it('gives every threat at least one source and only uses https links', () => {
    for (const threat of THREATS) {
      expect(threat.sources.length).toBeGreaterThan(0);
      for (const source of threat.sources) expect(source.href).toMatch(/^https:\/\//);
    }
  });
});

describe('Methodology', () => {
  it('covers rules of engagement, disclosure, scoring and known limitations', () => {
    const { container } = wrap(<Methodology />);
    for (const name of ['Rules of engagement', 'Disclosure policy', 'How severity is scored', 'Known limitations']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeTruthy();
    }
    const text = container.textContent!;
    for (const phrase of ['frame-ancestors', 'CVSS v4.0', 'ASVS 5.0', 'OWASP API Security Top 10 2023', 'Agentic', 'phase 3', 'Details withheld until fixed']) {
      expect(text).toContain(phrase);
    }
    expect(text).not.toContain('\u2014');
    expect(text).toContain('Only the ID, severity and status are published');
    expect(text).toContain("a finding in RoomStudio's own code appears with the words");
    expect(text).toContain('Issues that are already public, such as dependency advisories, are shown in full');
    expect(text).toContain('under review');
    expect(text).toContain('no dates or timeline entries until it is fixed');
    expect(text).toMatch(/Gitleaks/);
    expect(text).toMatch(/where relevant/i);
    expect(text).not.toMatch(/modell/);
    expectHeadingOrder(container);
  });
});
