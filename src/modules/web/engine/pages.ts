const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const EXPLAIN: Record<string, { title: string; hint: string }> = {
  NOT_FOUND: { title: '404: NOT_FOUND', hint: '' },
  DEPLOYMENT_NOT_FOUND: {
    title: '404: NOT_FOUND',
    hint: 'This deployment cannot be found. For more information and troubleshooting, see our documentation.'
  },
  FUNCTION_INVOCATION_FAILED: {
    title: 'This Serverless Function has crashed.',
    hint: 'Your connection is working correctly. Vercel is working correctly.'
  },
  FUNCTION_INVOCATION_TIMEOUT: {
    title: 'This Serverless Function has timed out.',
    hint: 'Your connection is working correctly. Vercel is working correctly.'
  }
};

/** Vercel's plain error page. */
export function errorPage(status: number, code: string, id: string): string {
  const { title, hint } = EXPLAIN[code] ?? { title: `${status}: ${code}`, hint: '' };
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><style>
html,body{height:100%}body{margin:0;background:#fff;color:#000;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Oxygen,Ubuntu,"Helvetica Neue",sans-serif;-webkit-font-smoothing:antialiased}
.c{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%}
main{max-width:550px;padding:0 24px;width:100%;box-sizing:border-box}
p{margin:0;font-size:15px;line-height:24px}.t{font-size:15px}.k{border-radius:5px;border:1px solid #eaeaea;padding:18px 20px;margin-top:0}
.k p+p{color:#666}code{font-family:Menlo,Monaco,"Lucida Console","Liberation Mono",monospace;font-size:13px}
a.d{display:block;color:#0070f3;text-decoration:none;margin-top:20px;border:1px solid #eaeaea;border-radius:5px;padding:14px 20px;font-size:14px}
@media (prefers-color-scheme:dark){body{background:#000;color:#fff}.k,a.d{border-color:#333}.k p+p{color:#888}}
</style></head><body><div class="c"><main><div class="k"><p class="t"><strong>${escape(title)}</strong></p>${hint ? `<p>${escape(hint)}</p>` : ''}<p>Code: <code>${escape(code)}</code></p><p>ID: <code>${escape(id)}</code></p></div>${
    status === 404
      ? '<a class="d" href="https://vercel.com/docs/errors/NOT_FOUND">Read our documentation to learn more about this error.</a>'
      : '<a class="d" href="https://vercel.com/docs/errors">If you are a visitor, contact the website owner or try again later.</a>'
  }</main></div></body></html>`;
}

/** A plain document for responses that are not HTML: JSON, text, an image. */
export function plainDocument(body: string, type: string, encoding?: string): string {
  if (/^image\//.test(type))
    return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width"><style>body{margin:0;height:100vh;background:#0e0e0e;display:flex}img{margin:auto;max-width:100%;max-height:100%}</style></head><body><img alt="" src="data:${escape(type)};${encoding === 'base64' ? 'base64,' : 'utf8,'}${encoding === 'base64' ? body : encodeURIComponent(body)}"></body></html>`;
  return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"></head><body><pre style="word-wrap:break-word;white-space:pre-wrap">${escape(body)}</pre></body></html>`;
}

/** Chrome's own page for an address that gives no answer. */
export function unreachablePage(host: string, code: string): string {
  const [title, text] =
    code === 'ERR_TOO_MANY_REDIRECTS'
      ? [
          "This page isn't working",
          `<b>${escape(host)}</b> redirected you too many times.<p>Try deleting your cookies.</p>`
        ]
      : code === 'ERR_INTERNET_DISCONNECTED'
        ? [
            'No internet',
            'Try:<ul><li>Turning off airplane mode</li><li>Turning on mobile data or Wi-Fi</li><li>Checking the signal in your area</li></ul>'
          ]
        : [
            "This site can't be reached",
            code === 'ERR_NAME_NOT_RESOLVED'
              ? `Check if there is a typo in <b>${escape(host)}</b>.`
              : code === 'ERR_CONNECTION_REFUSED'
                ? `<b>${escape(host)}</b> refused to connect.`
                : code === 'ERR_SSL_PROTOCOL_ERROR'
                  ? `<b>${escape(host)}</b> sent an invalid response.`
                  : `<b>${escape(host)}</b> took too long to respond.`
          ];
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(host)}</title><style>
body{margin:0;background:#fff;color:#5f6368;font:15px/1.6 Roboto,"Segoe UI",system-ui,sans-serif}main{max-width:600px;margin:14vh auto 0;padding:0 24px}h1{color:#202124;font-size:24px;font-weight:500;line-height:1.3;margin:24px 0 16px}b{color:#202124;font-weight:500}small{display:block;margin-top:16px;font-size:12px}ul{margin:8px 0;padding-left:24px}
@media (prefers-color-scheme:dark){body{background:#202124;color:#9aa0a6}h1,b{color:#e8eaed}}
</style></head><body><main><svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M12 4h16l9 9v31H12z"/><path d="M28 4v9h9M18 24l3 3m0-3-3 3m9-3 3 3m0-3-3 3M19 36c2-4 8-4 10 0"/></svg><h1>${title}</h1><div>${text}</div><small>${escape(code)}</small></main></body></html>`;
}
