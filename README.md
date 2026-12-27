# nutritrainer-site

Página inicial do [nutritrainer.com.br](https://nutritrainer.com.br): uma página estática (HTML e CSS, sem framework) que apresenta a Nutritrainer e leva para o plano online ([smart.nutritrainer.com.br](https://smart.nutritrainer.com.br)), para o WhatsApp e para um formulário de contato.

Hospedagem: GitHub Pages, com a Cloudflare na frente.

## O que tem aqui

| Arquivo | Para quê |
| --- | --- |
| `index.html` | A página. Textos, SEO (título, descrição, Open Graph, JSON-LD) e o formulário. |
| `assets/styles.css` | Estilo. Cores e fonte (Outfit) iguais às do site do plano online. |
| `assets/contact.js` | Único JavaScript: envia o formulário para a API. Sem bibliotecas, sem rastreadores. |
| `assets/fonts/` | Fonte Outfit servida pelo próprio site (licença OFL em `OFL.txt`). |
| `404.html` | Página de "não encontrada" (o GitHub Pages usa esse nome). |
| `og.png` | Imagem de compartilhamento (1200x630). Gerada a partir de `scripts/og.html` com `npm run og`. |
| `CNAME`, `robots.txt`, `sitemap.xml`, `favicon.ico`, `apple-touch-icon.png` | Domínio do GitHub Pages, buscadores e ícones. |
| `_config.yml` | Tira do site publicado os arquivos de desenvolvimento (testes, scripts, `package.json`). |

## Formulário de contato

Envia `POST https://api.nutritrainer.com.br/api/public/contact` com JSON:
`name`, `email` (opcional), `phone` (opcional, só números), `message`, `website` (campo-isca, vai vazio) e `elapsedMs`.
É preciso informar e-mail ou celular. Respostas tratadas: `202` (enviado), `400` e `429` (mostra `errors[0]`),
`503` (formulário desligado: sugere o WhatsApp) e erro de rede (sugere o WhatsApp).
Sem JavaScript, o formulário aparece desativado e o WhatsApp continua funcionando.

A API precisa aceitar CORS de `https://nutritrainer.com.br`.

## Rodar e testar no computador

```bash
npm install          # só o Playwright, para os testes
npm run serve        # http://127.0.0.1:4173/
npm test             # testes com o Google Chrome instalado (PW_CHANNEL=chromium para outro)
```

Os testes não chamam a API de verdade: as chamadas vão para uma API simulada local (`tests/mock-api.mjs`).

## Publicar (GitHub Pages)

Settings → Pages → "Deploy from a branch" → `main` / `/ (root)`. O domínio vem do arquivo `CNAME`.
Na Cloudflare, o SSL fica em "Full".
