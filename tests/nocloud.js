/* Horta Brava — desliga as contas na nuvem nos testes antigos (o jogo volta ao save local e abre direto no título).
 * Uso: const browser = nocloud(await chromium.launch());
 * Faz cada contexto/página novo rodar `window.HB_CLOUD_DISABLED = true` antes dos scripts do jogo.
 */
'use strict';
module.exports = function nocloud(browser) {
  const init = () => { window.HB_CLOUD_DISABLED = true; };
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => { const c = await newContext(...args); await c.addInitScript(init); return c; };
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...args) => { const p = await newPage(...args); await p.addInitScript(init); return p; };
  return browser;
};
