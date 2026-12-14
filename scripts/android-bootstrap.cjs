const { app, channel } = require('bridge');

process.env.NODE_ENV = 'production';
process.env.PORT = process.env.DOMOGUESS_PORT || '4179';
process.env.DOMOGUESS_DATA_DIR = app.datadir();

import('./server/index.js')
  .then(({ startServer }) => startServer({ port: Number(process.env.PORT), host: '127.0.0.1' }))
  .then(() => {
    const port = Number(process.env.PORT);
    console.log(`[DomoGuess Android] local API ready on 127.0.0.1:${port}`);
    channel.post('server-ready', { port });
  })
  .catch(error => {
    console.error('[DomoGuess Android] embedded Node server failed:', error);
    channel.post('server-error', { message: error?.message || String(error) });
  });
