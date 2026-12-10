import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createApiRouter } from '../server/routes/admin.ts';
import { createOperationsRouter } from '../server/routes/operations.ts';
import { getDb, resetDbForTests } from '../server/db.ts';

const CHROMIUM_BIN =
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  public consoleErrors: string[] = [];

  constructor(wsUrl: string) {
    this.ws = new WebSocket(wsUrl);
  }

  async connect(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', (e) => reject(new Error(String(e))));
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as {
        id?: number;
        result?: unknown;
        error?: { message: string };
        method?: string;
        params?: { exceptionDetails?: { text: string }; type?: string; args?: Array<{ value?: string }> };
      };
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      }
      if (msg.method === 'Runtime.exceptionThrown' && msg.params?.exceptionDetails) {
        this.consoleErrors.push(msg.params.exceptionDetails.text);
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const txt = (msg.params.args || []).map((a) => a.value || '').join(' ');
        if (!txt.includes('401')) this.consoleErrors.push(txt);
      }
    });
    await this.send('Page.enable');
    await this.send('Runtime.enable');
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval<T>(expression: string): Promise<T> {
    const res = (await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })) as { result?: { value?: T }; exceptionDetails?: { text: string } };
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
    return res.result?.value as T;
  }

  close(): void {
    this.ws.close();
  }
}

async function runBrowserE2E() {
  assert.ok(fs.existsSync(CHROMIUM_BIN), `Chromium binary missing at ${CHROMIUM_BIN}`);

  process.env.NOVA_DB_PATH = ':memory:';
  resetDbForTests();
  getDb();

  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter());
  app.use('/api', createOperationsRouter());
  const distDir = path.resolve(process.cwd(), 'dist');
  app.use(express.static(distDir));
  app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));

  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as { port: number }).port;
  const appUrl = `http://127.0.0.1:${port}`;

  const chrome = spawn(
    CHROMIUM_BIN,
    ['--headless', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', 'about:blank'],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const wsUrl = await new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for DevTools WebSocket')), 10000);
    const onData = (chunk: Buffer) => {
      const m = chunk.toString().match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timeout);
        resolve(m[1]);
      }
    };
    chrome.stderr.on('data', onData);
    chrome.stdout.on('data', onData);
  });

  try {
    const targetsResp = await fetch(wsUrl.replace('ws://', 'http://').replace(/\/devtools\/browser\/.*/, '/json/list'));
    const targets = (await targetsResp.json()) as Array<{ webSocketDebuggerUrl: string; type: string }>;
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();

    // 1. Desktop 1440x900
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.navigate', { url: appUrl });
    await new Promise((r) => setTimeout(r, 1200));

    const claimHeading = await cdp.eval<string>('document.querySelector("h1")?.textContent || ""');
    assert.ok(claimHeading.includes('Claim Owner Access'), `Expected Claim Owner Access heading, got: ${claimHeading}`);

    // Fill claim form and submit via real DOM events
    await cdp.eval(`(() => {
      const setVal = (el, val) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      setVal(document.getElementById('owner-password'), 'BrowserE2ETest#2026');
      setVal(document.getElementById('owner-password-confirm'), 'BrowserE2ETest#2026');
      document.querySelector('form button[type="submit"]').click();
    })()`);

    const waitForBodyText = async (needle: string, timeoutMs = 10000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const text = await cdp.eval<string>('document.body.innerText || ""');
        if (text.includes(needle)) return text;
        await new Promise((r) => setTimeout(r, 250));
      }
      const finalText = await cdp.eval<string>('document.body.innerText || ""');
      throw new Error(`Timed out waiting for "${needle}". Current body: ${finalText.slice(0, 300)}`);
    };

    await waitForBodyText('Operational Overview', 12000);
    const dashHeading = await cdp.eval<string>('document.querySelector("h1")?.textContent || ""');
    assert.ok(dashHeading.includes('Operational Overview'), `Expected Operational Overview, got: ${dashHeading}`);

    // Check zero desktop horizontal overflow
    const desktopOverflow = await cdp.eval<boolean>(
      'document.documentElement.scrollWidth > window.innerWidth'
    );
    assert.equal(desktopOverflow, false, 'Desktop layout must not overflow horizontally');

    // Navigate to Tool Catalog and verify the live registry loads
    await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('nav button')].find(b => b.textContent.includes('Tool Catalog'));
      btn.click();
    })()`);
    const toolsText = await waitForBodyText('tools synced from the NOVA Tools registry', 15000);
    assert.ok(toolsText.includes('tools synced from the NOVA Tools registry'), 'Tool Catalog should display synced registry tools');

    // Operations Centre route renders and stays usable even when optional Supabase
    // operations are unavailable in the isolated browser test environment.
    await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('nav button')].find(b => b.textContent.includes('Operations Centre'));
      btn.click();
    })()`);
    const operationsText = await waitForBodyText('Support command centre', 10000);
    assert.ok(operationsText.includes('Kanban board'), 'Operations Centre should expose the workflow tabs');

    // Mobile 390x844 layout check
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 500));
    const mobileOverflow = await cdp.eval<boolean>(
      'document.documentElement.scrollWidth > window.innerWidth'
    );
    assert.equal(mobileOverflow, false, 'Mobile 390px layout must not overflow horizontally');

    assert.equal(cdp.consoleErrors.length, 0, `Unexpected browser console errors: ${cdp.consoleErrors.join('; ')}`);
    cdp.close();
    console.log('Browser E2E checks passed (Desktop 1440px, Auth Claim, live registry Catalog, Mobile 390px).');
  } finally {
    chrome.kill('SIGKILL');
    await new Promise<void>((resolve) => server.close(() => resolve()));
    resetDbForTests();
  }
}

runBrowserE2E().catch((err) => {
  console.error('Browser E2E failed:', err);
  process.exit(1);
});
