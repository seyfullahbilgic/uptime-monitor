const http = require('node:http');
let currentStatus = 200;
const notifications = [];
http.createServer(async (req, res) => {
  if (req.url === '/state/down') currentStatus = 503;
  if (req.url === '/state/up') currentStatus = 200;
  if (req.url === '/slow') {
    res.write('partial body');
    setTimeout(() => res.end('ready'), 3000);
    return;
  }
  if (req.url === '/redirect') {
    res.writeHead(302, { Location: '/health' }).end();
    return;
  }
  if (req.url === '/webhook') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    notifications.push(JSON.parse(Buffer.concat(chunks).toString()));
  }
  if (req.url === '/notifications') {
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify(notifications));
  }
  res.statusCode = req.url === '/health' ? currentStatus : 200;
  res.end('ready');
}).listen(8080, '0.0.0.0');
