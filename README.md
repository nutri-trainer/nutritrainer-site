# nutritrainer-site

Página inicial do [nutritrainer.com.br](https://nutritrainer.com.br): uma página estática (HTML e CSS, sem framework) que apresenta a Nutritrainer e leva para o WhatsApp, para um formulário de contato e, quando estiver liberado, para o plano online (smart.nutritrainer.com.br).

Hospedagem: GitHub Pages (HTTPS e CDN do próprio GitHub). A Cloudflare só responde o DNS, sem proxy (veja "Publicar").

## O que tem aqui

| Arquivo | Para quê |
| --- | --- |
| `index.html` | A página. Textos, SEO (título, descrição, Open Graph, JSON-LD) e o formulário. |
| `assets/styles.css` | Estilo. Cores e fonte (Outfit) iguais às do site do plano online. |
| `assets/config.js` | Liga e desliga o link para o plano online (`PLANO_ONLINE`). Veja abaixo. |
| `assets/contact.js` | Envia o formulário para a API. Sem bibliotecas, sem rastreadores. |
| `assets/fonts/` | Fonte Outfit servida pelo próprio site (licença OFL em `OFL.txt`). |
| `404.html` | Página de "não encontrada" (o GitHub Pages usa esse nome). |
| `og.png` | Imagem de compartilhamento (1200x630). Gerada a partir de `scripts/og.html` com `npm run og`. |
| `CNAME`, `robots.txt`, `sitemap.xml`, `favicon.ico`, `apple-touch-icon.png` | Domínio do GitHub Pages, buscadores e ícones. |
| `_config.yml` | Tira do site publicado os arquivos de desenvolvimento (testes, scripts, `package.json`). |

## Plano online: ligar e desligar

Enquanto o checkout do plano online não estiver liberado, a página não leva para o smart:
o botão principal é o WhatsApp ("Quero meu plano pelo WhatsApp") e o plano online aparece como "em breve", sem link.

Para ligar, edite **uma linha** em `assets/config.js`:

```js
var PLANO_ONLINE = true;   // false = "em breve"; true = botão "Conhecer o plano online" leva ao smart
```

Com `true`, o botão "Conhecer o plano online" passa a ser o principal (vem primeiro e leva para
`https://smart.nutritrainer.com.br/` na mesma aba), o WhatsApp vira "Falar no WhatsApp" e o "em breve" some.
Sem JavaScript, a página fica sempre como em `false`. Depois de ligar, vale incluir o smart no JSON-LD do `index.html`, se quiser.

## Formulário de contato

Envia `POST https://api.nutritrainer.com.br/api/public/contact` com JSON:
`name`, `email` (opcional), `phone` (opcional, só números), `message`, `website` (campo-isca, vai vazio) e `elapsedMs`.
Só com o cabeçalho `Content-Type: application/json` e sem cookies. O `elapsedMs` vai sempre (a API descarta, em silêncio,
envios sem ele ou com menos de 3 s). A validação no navegador usa as mesmas regras e mensagens da API
(`ContactFormService` na nutri-app-api, PR #72). No e-mail, a parte antes do `@` aceita só letras sem acento, números e `. _ + -`
(o ponto só entre trechos), com até 64 caracteres: `a'b@x.com`, `a%b@x.com` e `joão@x.com` são recusados antes do envio.

Respostas tratadas: `202` (enviado); `400` (com `fields[]`, marca cada campo com `aria-invalid` e a mensagem; sem `fields`, mostra `errors[0]`);
`429` e `503 SEND_FAILED` (mostram `errors[0]`, com "WhatsApp" virando link); `503 CONTACT_DISABLED` ("Formulário indisponível agora; fale pelo WhatsApp")
e erro de rede (sugere o WhatsApp).
Sem JavaScript, o formulário aparece desativado e o WhatsApp continua funcionando.

A API aceita CORS de `https://nutritrainer.com.br` e `https://www.nutritrainer.com.br` (`contact-form.allowed-origins`).

## Rodar e testar no computador

```bash
npm install          # só o Playwright, para os testes
npm run serve        # http://127.0.0.1:4173/
npm test             # testes com o Google Chrome instalado (PW_CHANNEL=chromium para outro)
```

Os testes não chamam a API de verdade: as chamadas vão para uma API simulada local (`tests/mock-api.mjs`).

## Publicar (GitHub Pages, com a Cloudflare só no DNS)

### 1. GitHub Pages

Settings → Pages → "Deploy from a branch" → `main` / `/ (root)`. Em "Custom domain", `nutritrainer.com.br`
(já está no arquivo `CNAME`). Quando o GitHub terminar de emitir o certificado (Let's Encrypt), marque **"Enforce HTTPS"**:
o GitHub passa a redirecionar `http://` para `https://`.

Recomendado: verificar o domínio na organização (Settings da organização → Pages → "Verified domains"), para ninguém
mais conseguir usar o domínio em outro repositório.

### 2. DNS (zona `nutritrainer.com.br` na Cloudflare): sempre "DNS only"

| Tipo | Nome | Conteúdo | Proxy |
| --- | --- | --- | --- |
| A | `@` | `185.199.108.153` | DNS only (nuvem cinza) |
| A | `@` | `185.199.109.153` | DNS only (nuvem cinza) |
| A | `@` | `185.199.110.153` | DNS only (nuvem cinza) |
| A | `@` | `185.199.111.153` | DNS only (nuvem cinza) |
| AAAA | `@` | `2606:50c0:8000::153` | DNS only (nuvem cinza) |
| AAAA | `@` | `2606:50c0:8001::153` | DNS only (nuvem cinza) |
| AAAA | `@` | `2606:50c0:8002::153` | DNS only (nuvem cinza) |
| AAAA | `@` | `2606:50c0:8003::153` | DNS only (nuvem cinza) |
| CNAME | `www` | `nutri-trainer.github.io` | DNS only (nuvem cinza) |

- **Por que sem proxy:** o Bot Fight Mode da zona injeta um script (`/cdn-cgi/challenge-platform/…`) no HTML de tudo o que passa
  pelo proxy da Cloudflare. Ele não pode ser desligado só para um endereço e precisa continuar ligado, porque protege a API e o smart.
  Com o proxy, a CSP da página bloquearia esse script e daria erro no console. E o proxy não faz falta aqui:
  o GitHub Pages já entrega HTTPS (Let's Encrypt, com "Enforce HTTPS") e tem CDN próprio.
- Apague os registros antigos de `@` e `www` que apontam para outro lugar (o erro 525 de hoje vem de um registro com proxy e sem servidor válido atrás).
- **Não mexa** nos registros MX e TXT do Email Routing (é o que encaminha o `contato@nutritrainer.com.br`).
- Com o `www` apontado, o GitHub Pages redireciona `www.nutritrainer.com.br` para `nutritrainer.com.br`, que é o endereço canônico.
- A configuração de SSL/TLS da Cloudflare não vale para esses endereços: sem proxy, o certificado é o do GitHub.

### 3. Depois de publicar

- `dig +short nutritrainer.com.br` mostra só os IPs `185.199.108–111.153`. Se aparecerem IPs da Cloudflare, o proxy está ligado.
- `curl -sI https://nutritrainer.com.br/` responde 200 com `server: GitHub.com` e **sem** `cf-ray`. `http://` e `www` redirecionam para `https://nutritrainer.com.br/`.
- O HTML publicado é igual ao do repositório (nada injetado): `diff <(curl -s https://nutritrainer.com.br/) index.html` não mostra diferença.
- Abrem: `https://nutritrainer.com.br/og.png`, `/robots.txt`, `/sitemap.xml` e uma página que não existe (404).
- Mande uma mensagem de teste pelo formulário e confira se chegou no Gmail da equipe, fora do spam.

### Nota: se um dia ligarem o proxy (nuvem laranja)

- O script do Bot Fight Mode (`/cdn-cgi/challenge-platform/…`) passa a aparecer no HTML: a comparação com `diff` acima vai mostrar
  diferença, e o console vai mostrar o bloqueio pela CSP.
- Aí também precisam ficar desligados na zona:
  - **Web Analytics / RUM** (Analytics & Logs → Web Analytics): injeta um script de análise (`static.cloudflareinsights.com`). A política de privacidade diz que o site não usa análise, e a CSP bloqueia o script.
  - **Rocket Loader** (Speed → Optimization): reescreve as tags `<script>` e muda a ordem de carregamento. O `config.js` precisa rodar no `<head>`, e o script do Rocket Loader é bloqueado pela CSP: o botão do plano online e o formulário podem quebrar.
  - **Email Address Obfuscation** (Scrape Shield): troca o `contato@nutritrainer.com.br` do HTML por "[email protected]" e depende de um script para mostrar o endereço. Sem JavaScript, e para os buscadores, o e-mail some do rodapé e da página 404.
- E o SSL/TLS da Cloudflare teria de ficar em "Full", porque o servidor de origem é o GitHub, com certificado próprio.
