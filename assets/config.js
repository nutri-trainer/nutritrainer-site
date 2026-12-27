/*
 * Liga e desliga o link para o plano online (site smart.nutritrainer.com.br).
 * Para trocar: mude só a linha "var PLANO_ONLINE" abaixo e publique.
 *
 *   false  O botão principal é o WhatsApp e o "Plano online pelo site" aparece como "em breve", sem link.
 *   true   O botão principal leva ao site do plano online e o "em breve" some.
 *
 * Sem JavaScript, a página fica sempre como em "false" (o WhatsApp funciona nos dois casos).
 */
var PLANO_ONLINE = false;

(function () {
  'use strict';

  var SMART_URL = 'https://smart.nutritrainer.com.br/';

  // Roda no <head>, antes de a página aparecer: o CSS usa este atributo para mostrar o estado certo
  // desde o primeiro quadro, sem "piscar".
  document.documentElement.setAttribute('data-plano-online', PLANO_ONLINE ? 'on' : 'off');
  if (!PLANO_ONLINE) return;

  document.addEventListener('DOMContentLoaded', function () {
    var plano = document.getElementById('cta-plano');
    if (!plano) return;
    // Mesmo site da Nutritrainer, na mesma aba: link comum (sem nofollow, para o Google seguir).
    plano.setAttribute('href', SMART_URL);
    // Põe o botão do plano antes do WhatsApp também na ordem do Tab e dos leitores de tela.
    plano.parentNode.insertBefore(plano, plano.parentNode.firstChild);
  });
})();
