/**
 * Single API entry used by both api/index.js and api/[...path].js.
 * Auth, clients, sessions, vault, and images go through handlers.mjs only —
 * residual routes here are scan / MT5 / brokers / media aliases.
 */

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,POST,PATCH,DELETE,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, x-lumo-admin-id, x-lumo-admin-token, x-lumo-session',
  );
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body || '{}');
    } catch {
      return {};
    }
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function readRawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body);
  if (req.body && typeof req.body === 'object') {
    return Buffer.from(JSON.stringify(req.body));
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function withTimeout(promise, ms = 4000) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ]).catch(() => null);
}

function normalizePathname(req) {
  const host = req.headers.host || 'localhost';
  const url = new URL(req.url || '/', `https://${host}`);
  let pathname = url.pathname;
  const rewritePath = String(
    url.searchParams.get('__path') ||
      (req.query && (req.query.__path || req.query.path)) ||
      '',
  ).trim();
  if (rewritePath) {
    pathname = `/api/${rewritePath.replace(/^\/+/, '')}`;
  }
  // Catch-all /api/[...path] → /api/foo/bar
  if (!rewritePath && pathname.startsWith('/api/') === false && pathname !== '/api') {
    // keep as-is below
  }
  if (!pathname.startsWith('/api')) {
    pathname = `/api${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
  }
  if (pathname === '/api/') pathname = '/api';
  return { pathname, url };
}

async function handleResidual(req, res, pathname, url) {
  if (req.method === 'OPTIONS') {
    send(res, 204, {});
    return true;
  }

  if (pathname === '/api/media' && req.method === 'POST') {
    const body = await readBody(req);
    const key = String(body.key || '')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 120);
    const dataUrl = String(body.dataUrl || '');
    if (!key || !dataUrl.startsWith('data:')) {
      send(res, 400, { error: 'key and dataUrl required' });
      return true;
    }
    if (dataUrl.length > 3_500_000) {
      send(res, 413, { error: 'File too large for cloud upload' });
      return true;
    }
    const { savePrivateImage } = await import('./imageStore.mjs');
    const savedImage = await savePrivateImage(key, dataUrl);
    if (!savedImage) {
      send(res, 503, { error: 'Could not store image' });
      return true;
    }
    send(res, 200, { ok: true, url: `/api/images/${encodeURIComponent(key)}`, key });
    return true;
  }

  if (pathname === '/api/media/binary' && req.method === 'POST') {
    send(res, 501, {
      error: 'Binary media upload is not available on this host. Use a compressed image under 2.5 MB.',
    });
    return true;
  }

  if (pathname.startsWith('/api/media/') && (req.method === 'GET' || req.method === 'HEAD')) {
    const raw = decodeURIComponent(pathname.replace('/api/media/', '')).trim();
    const key = raw.replace(/\.[a-z0-9]+$/i, '');
    const { loadPrivateImage } = await import('./imageStore.mjs');
    let loaded = (await loadPrivateImage(key)) || (await loadPrivateImage(raw));
    if (!loaded?.buffer?.length) {
      send(res, 404, { error: 'Media not found' });
      return true;
    }
    const buf = loaded.buffer;
    res.statusCode = 200;
    res.setHeader('Content-Type', loaded.contentType || 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'HEAD') {
      res.setHeader('Content-Length', String(buf.length));
      res.end();
      return true;
    }
    res.end(buf);
    return true;
  }

  if (pathname.startsWith('/api/media/') && req.method === 'DELETE') {
    // Images live in Supabase private storage; client cache clears on next fetch.
    send(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/scan' && req.method === 'POST') {
    const body = await readBody(req);
    const image = String(body.image || '');
    if (!image.startsWith('data:image/')) {
      send(res, 400, { ok: false, accuracy: 0, error: 'image data URL required' });
      return true;
    }

    let chartScanSecret = null;
    try {
      const { firebaseRead } = await import('./clientMerge.mjs');
      chartScanSecret = await withTimeout(firebaseRead('lumo/secrets/chartScan'));
    } catch {
      chartScanSecret = null;
    }
    const { chartScanApiKey } = await import('./chartScanKey.mjs');
    const CHART_SCAN_API_KEY = chartScanApiKey(chartScanSecret);
    const CHART_SCAN_API_URL =
      chartScanSecret?.apiUrl ||
      process.env.CHART_SCAN_API_URL ||
      'https://api.openai.com/v1/chat/completions';
    const CHART_SCAN_MODEL =
      chartScanSecret?.model || process.env.CHART_SCAN_MODEL || 'gpt-4o';

    const { CHART_SCAN_PROMPT, parseChartScanModelText, buildScanResponse } = await import(
      './chartScanParse.mjs'
    );

    if (!CHART_SCAN_API_KEY) {
      send(res, 503, {
        ok: false,
        demo: true,
        tradeable: false,
        accuracy: 0,
        pricesValid: false,
        error:
          'Chart Scanner is not configured. Fake demo signals are disabled so they cannot be sent to MT5.',
      });
      return true;
    }

    const upstream = await fetch(CHART_SCAN_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${CHART_SCAN_API_KEY}`,
      },
      body: JSON.stringify({
        model: CHART_SCAN_MODEL,
        temperature: 0,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: CHART_SCAN_PROMPT },
              { type: 'image_url', image_url: { url: image, detail: 'high' } },
            ],
          },
        ],
      }),
    });

    const raw = await upstream.text();
    if (!upstream.ok) {
      send(res, 502, {
        ok: false,
        accuracy: 0,
        error: `Scan API ${upstream.status}: ${raw.slice(0, 240)}`,
      });
      return true;
    }

    const parsed = parseChartScanModelText(raw);
    const result = buildScanResponse(parsed, image, { demo: false });
    const { reconcileManualScan, releaseChartCandleBlock } = await import('./autoScan.mjs');
    const reconciled = releaseChartCandleBlock(await reconcileManualScan(result, body.id));
    send(res, reconciled.status, reconciled.payload);
    return true;
  }

  if (pathname === '/api/scan/auto' && req.method === 'POST') {
    const body = await readBody(req);
    const { runAutoScan } = await import('./autoScan.mjs');
    const result = await runAutoScan(body);
    send(res, result.status, result.payload);
    return true;
  }

  if (pathname === '/api/scan/status' && req.method === 'GET') {
    let chartScanSecret = null;
    try {
      const { firebaseRead } = await import('./clientMerge.mjs');
      chartScanSecret = await withTimeout(firebaseRead('lumo/secrets/chartScan'));
    } catch {
      chartScanSecret = null;
    }
    const { chartScanApiKey, chartScanKeyWorks } = await import('./chartScanKey.mjs');
    const scanKey = chartScanApiKey(chartScanSecret);
    const auth = scanKey ? await chartScanKeyWorks(scanKey) : { ok: false, status: 0 };
    const configured = Boolean(scanKey) && (auth.ok || auth.status === 0);
    const fromStore = Boolean(chartScanSecret?.apiKey);
    send(res, 200, {
      configured,
      auth: auth.ok,
      model: chartScanSecret?.model || process.env.CHART_SCAN_MODEL || 'gpt-4o',
      url:
        chartScanSecret?.apiUrl ||
        process.env.CHART_SCAN_API_URL ||
        'https://api.openai.com/v1/chat/completions',
      source: fromStore ? 'supabase' : 'env',
      mt5Base: Boolean(process.env.MT5_API_BASE || process.env.mt5_api_base),
      hint: configured
        ? 'Live AI scans enabled'
        : auth.status === 401
          ? 'Chart scan key was rejected'
          : 'Demo mode — no chart scan key configured',
    });
    return true;
  }

  if (pathname === '/api/mt5/connect') {
    if (req.method === 'OPTIONS') {
      send(res, 204, {});
      return true;
    }
    if (req.method !== 'POST') {
      send(res, 405, { error: 'Method not allowed' });
      return true;
    }
    const { connectMt5Broker } = await import('./mt5Bridge.mjs');
    const body = await readBody(req);
    const result = await connectMt5Broker({
      user: body.user,
      password: body.password,
      server: body.server,
    });
    if (result.ok && result.token) {
      send(res, 200, { token: result.token });
    } else {
      let err = String(result.error || 'Connect failed');
      try {
        const parsed = JSON.parse(err);
        if (parsed && typeof parsed === 'object') {
          err = String(parsed.message || parsed.error || parsed.code || err);
        }
      } catch {
        /* keep */
      }
      const lower = err.toLowerCase();
      if (/invalid_account|invalid login|wrong.?password|invalid password/.test(lower)) {
        err = 'Invalid login or password for this server. Check MT5 credentials and try again.';
      } else if (/sendaccountpassword expected|server closed the socket/.test(lower)) {
        err =
          'Could not open this MT5 server. Search your broker again and pick the exact server name shown in MT5.';
      } else if (/trial expired|license/.test(lower)) {
        err = 'Broker API trial expired. Please renew the MT5 API.';
      }
      send(res, 502, { error: err });
    }
    return true;
  }

  if (pathname.startsWith('/api/mt5')) {
    const {
      enrichOrderSendPath,
      mt5ApiBase,
      mt5ProxyStatus,
      Mt5LevelError,
      orderFailureIsDisabled,
      alternateOrderPath,
    } = await import('./mt5Bridge.mjs');
    const MT5_API_BASE = mt5ApiBase();
    const sliced = pathname === '/api/mt5' ? '/' : pathname.slice('/api/mt5'.length);
    let targetPath;
    try {
      targetPath = await enrichOrderSendPath(`${sliced}${url.search || ''}`);
    } catch (err) {
      if (err instanceof Mt5LevelError || err?.name === 'Mt5LevelError') {
        send(res, 400, { error: err.message });
        return true;
      }
      throw err;
    }
    const targetUrl = `${MT5_API_BASE}${targetPath}`;
    const method = req.method || 'GET';
    const body = method === 'GET' || method === 'HEAD' ? undefined : await readRawBody(req);
    const headers = {
      Accept: req.headers.accept || 'application/json, text/plain, */*',
    };
    if (req.headers['content-type']) {
      headers['Content-Type'] = req.headers['content-type'];
    }
    try {
      let upstream = await fetch(targetUrl, { method, headers, body });
      let buf = Buffer.from(await upstream.arrayBuffer());
      if (
        /^\/OrderSend/i.test(sliced) &&
        mt5ProxyStatus(upstream.status, buf.toString('utf8')) !== 200 &&
        orderFailureIsDisabled(buf.toString('utf8'))
      ) {
        const alt = await alternateOrderPath(targetPath).catch(() => '');
        if (alt && alt !== targetPath) {
          upstream = await fetch(`${MT5_API_BASE}${alt}`, { method, headers, body });
          buf = Buffer.from(await upstream.arrayBuffer());
        }
      }
      const ct = upstream.headers.get('content-type') || 'application/json';
      res.statusCode = mt5ProxyStatus(upstream.status, buf.toString('utf8'));
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.end(buf);
    } catch (err) {
      send(res, 502, {
        error:
          err instanceof Error
            ? `MT5 bridge unreachable: ${err.message}`
            : 'MT5 bridge unreachable',
      });
    }
    return true;
  }

  if (pathname === '/api/brokers' && req.method === 'GET') {
    const { ensureBrokerCatalog, filterCatalog, liveSearchCompanies } = await import(
      './brokers.mjs'
    );
    const { firebaseRead, firebaseWrite } = await import('./clientMerge.mjs');
    const q = String(url.searchParams.get('q') || '').trim();
    const live = String(url.searchParams.get('live') || '') === '1';
    const catalog = await ensureBrokerCatalog(firebaseRead, firebaseWrite);
    const brokers = filterCatalog(catalog, q);
    let companies = [];
    if (live && q.length >= 2) {
      companies = await liveSearchCompanies(q, catalog);
    }
    send(res, 200, { ok: true, brokers, companies });
    return true;
  }

  if (pathname === '/api/brokers/catalog' && req.method === 'GET') {
    const { ensureBrokerCatalog } = await import('./brokers.mjs');
    const { firebaseRead, firebaseWrite } = await import('./clientMerge.mjs');
    const catalog = await ensureBrokerCatalog(firebaseRead, firebaseWrite);
    send(res, 200, { ok: true, brokers: catalog });
    return true;
  }

  return false;
}

export default async function serveApi(req, res) {
  try {
    const { pathname, url } = normalizePathname(req);
    const method = String(req.method || '').toUpperCase();
    const githubEvent = String(req.headers['x-github-event'] || '');

    if (pathname === '/api/github-deploy' && (method === 'POST' || githubEvent)) {
      const { handleGithubDeploy } = await import('./githubDeploy.mjs');
      return handleGithubDeploy(req, res);
    }

    // All auth / approval / session / vault / image gates live in handlers.mjs.
    try {
      const { handleApi } = await import('./handlers.mjs');
      const handled = await handleApi(
        req,
        res,
        pathname === '/api' ? '/api/health' : pathname,
      );
      if (handled) return;
    } catch (routerErr) {
      console.error('handleApi failed', routerErr);
      send(res, 500, {
        error: routerErr instanceof Error ? routerErr.message : 'API router error',
      });
      return;
    }

    const residual = await handleResidual(req, res, pathname, url);
    if (residual) return;

    send(res, 404, { error: 'Not found', path: pathname });
  } catch (err) {
    send(res, 500, {
      error: err instanceof Error ? err.message : 'API error',
    });
  }
}
