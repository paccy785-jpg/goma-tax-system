import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The DPRNK dashboard's "Registered Taxpayers" card must count only DPRNK
// taxpayers. These checks pin the wiring that guarantees it.
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

test('each portal page reads only its own database', () => {
  const cfg = src('src/firebase/config.ts');
  assert.match(cfg, /get\('portal'\) === 'dgi' \? 'dgi' : 'dprnk'/);
  assert.match(cfg, /ACTIVE_DATABASE_ID: string = ACTIVE_PORTAL === 'dgi' \? DGI_DATABASE_ID : DPRNK_DATABASE_ID/);
  assert.match(cfg, /getFirestore\(app, ACTIVE_DATABASE_ID\)/);
});

test('the DPRNK dashboard counts taxpayers from the active (DPRNK) database only', () => {
  const dash = src('src/components/DashboardView.tsx');
  assert.match(dash, /label: 'Registered Taxpayers',\s*value: loading \? '\.\.\.' : metrics\.totalBusinesses/);
  assert.match(dash, /const totalBiz = businesses\.length;/);
  assert.match(dash, /useRevenueLedger\(/);
  assert.doesNotMatch(dash, /dprnkDb|otherPortalDb|DGI_DATABASE_ID|dgiDb/);
  const ledger = src('src/hooks/useRevenueLedger.ts');
  assert.match(ledger, /businesses: s\.businesses/);
  const sources = src('src/services/revenueSources.ts');
  assert.match(sources, /import \{ db \} from '\.\.\/firebase\/config';/);
  assert.match(sources, /collection\(db, name\)/);
  assert.doesNotMatch(sources, /dprnkDb|otherPortalDb|DGI_DATABASE_ID/);
});

test('the DGI portal never renders the DPRNK dashboard', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : [];
    });
  const importers = walk(join(process.cwd(), 'src')).filter((f) => /from '\.\/components\/DashboardView'|from '\.\.\/DashboardView'|from '\.\/DashboardView'/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(importers.map((f) => f.slice(f.indexOf('src'))), ['src/App.tsx']);
  assert.doesNotMatch(src('src/components/DgiPortalView.tsx'), /import \{ DashboardView \}|<DashboardView\b/);
});
