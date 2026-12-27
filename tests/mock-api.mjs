// API de contato simulada (POST /api/public/contact), com o mesmo formato de resposta da nutri-app-api
// (PublicContactController, PR #72) e com CORS como o navegador exige.
// O modo da resposta vem em ?mode=:
//   ok | slow | validation | validation-contact | unreadable | ratelimit | disabled | send-failed
import { createServer } from 'node:http';

export const MESSAGES = {
  name: 'Informe seu nome (de 2 a 80 caracteres).',
  contact: 'Informe seu e-mail ou celular para a gente responder.',
  messageShort: 'Escreva sua mensagem (pelo menos 10 caracteres).',
  unreadable: 'Não foi possível ler o formulário. Recarregue a página e tente de novo.',
  rateLimited: 'Muitas mensagens. Tente mais tarde ou fale pelo WhatsApp.',
  disabled: 'O formulário de contato está indisponível no momento. Fale com a gente pelo WhatsApp.',
  sendFailed: 'Não conseguimos enviar agora. Tente de novo em alguns minutos ou fale pelo WhatsApp.',
};

/** Mesmo formato do CodedErrorResponse da API: {status, code, message, errors:[message], ...extras}. */
function coded(status, code, message, extras = {}) {
  return { status, code, message, errors: [message], ...extras };
}

function send(res, status, origin, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': origin || '*',
    Vary: 'Origin',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

export async function startMockApi() {
  const requests = [];

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const origin = req.headers.origin;

    if (req.method === 'OPTIONS') {
      // Igual ao CORS da API para esta rota: só POST e só o cabeçalho Content-Type.
      res.writeHead(204, {
        'Access-Control-Allow-Origin': origin || '*',
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '3600',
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
        send(res, 400, origin, coded(400, 'VALIDATION_ERROR', MESSAGES.unreadable, { fields: [] }));
        return;
      }

      switch (url.searchParams.get('mode')) {
        case 'validation': {
          const err = coded(400, 'VALIDATION_ERROR', MESSAGES.name, { fields: ['name', 'message'] });
          err.errors = [MESSAGES.name, MESSAGES.messageShort];
          send(res, 400, origin, err);
          return;
        }
        case 'validation-contact':
          send(res, 400, origin, coded(400, 'VALIDATION_ERROR', MESSAGES.contact, { fields: ['email', 'phone'] }));
          return;
        case 'unreadable':
          send(res, 400, origin, coded(400, 'VALIDATION_ERROR', MESSAGES.unreadable, { fields: [] }));
          return;
        case 'ratelimit':
          send(res, 429, origin, coded(429, 'RATE_LIMITED', MESSAGES.rateLimited), { 'Retry-After': '600' });
          return;
        case 'disabled':
          send(res, 503, origin, coded(503, 'CONTACT_DISABLED', MESSAGES.disabled));
          return;
        case 'send-failed':
          send(res, 503, origin, coded(503, 'SEND_FAILED', MESSAGES.sendFailed));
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
