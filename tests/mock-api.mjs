// API de contato simulada (POST /api/public/contact), com CORS como o navegador exige.
// O modo da resposta vem em ?mode=: ok | validation | ratelimit | disabled | slow
import { createServer } from 'node:http';

export const MESSAGES = {
  validation: 'A mensagem precisa ter pelo menos 10 caracteres.',
  ratelimit: 'Muitas mensagens em pouco tempo. Tente de novo em alguns minutos.',
};

function send(res, status, origin, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': origin || '*',
    Vary: 'Origin',
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

export async function startMockApi() {
  const requests = [];

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const origin = req.headers.origin;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': origin || '*',
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type, Accept',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin',
      });
      res.end();
      return;
    }

    if (req.method !== 'POST' || url.pathname !== '/api/public/contact') {
      send(res, 404, origin, { code: 'NOT_FOUND' });
      return;
    }

    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(raw); } catch { body = null; }
      requests.push({ headers: req.headers, body, raw });

      if (!String(req.headers['content-type'] || '').startsWith('application/json') || !body) {
        send(res, 400, origin, { code: 'VALIDATION_ERROR', errors: ['JSON inválido.'] });
        return;
      }

      switch (url.searchParams.get('mode')) {
        case 'validation':
          send(res, 400, origin, { code: 'VALIDATION_ERROR', errors: [MESSAGES.validation] });
          return;
        case 'ratelimit':
          send(res, 429, origin, { code: 'RATE_LIMITED', errors: [MESSAGES.ratelimit] });
          return;
        case 'disabled':
          send(res, 503, origin, { code: 'CONTACT_DISABLED' });
          return;
        case 'slow':
          setTimeout(() => send(res, 202, origin, { status: 'ok' }), 1200);
          return;
        default:
          send(res, 202, origin, { status: 'ok' });
      }
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
