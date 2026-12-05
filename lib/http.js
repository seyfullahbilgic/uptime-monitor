import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import ipaddr from 'ipaddr.js';

export function isPublicAddress(ip) {
  const address = ipaddr.parse(ip);
  if (address.range() !== 'unicast') return false;
  if (address.kind() === 'ipv4') return true;
  return address.match(ipaddr.parse('2000::'), 3)
    && !address.match(ipaddr.parse('2001::'), 23)
    && !address.match(ipaddr.parse('3fff::'), 20);
}

export function destination(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Geçersiz HTTP(S) adresi');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (ipaddr.isValid(host) ? !isPublicAddress(host) : !host.replace(/\.$/, '').includes('.')) {
    throw new Error('Adres herkese açık olmalıdır');
  }
  return { url, host };
}

export async function requestPublic(value, { timeout, method = 'GET', body, readBody = false }) {
  const signal = AbortSignal.timeout(timeout);
  for (let redirects = 0; redirects <= 5; redirects++) {
    const { url, host } = destination(value);
    const transport = url.protocol === 'https:' ? https : http;
    const result = await new Promise((resolve, reject) => {
      const req = transport.request(url, {
        agent: false, method, signal,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        lookup: (_hostname, options, callback) => {
          lookup(host, { all: true, verbatim: true }).then(addresses => {
            if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
              throw new Error('Adres herkese açık olmalıdır');
            }
            const [first] = addresses;
            if (options.all) callback(null, addresses);
            else callback(null, first.address, first.family);
          }).catch(callback);
        }
      }, res => {
        const status = res.statusCode;
        const location = res.headers.location;
        res.on('error', reject);
        if (!readBody || status < 200 || status >= 300) {
          resolve({ status, location });
          res.destroy();
          return;
        }
        let bytes = 0;
        const chunks = [];
        res.on('data', chunk => {
          bytes += chunk.length;
          if (bytes > 1024 * 1024) {
            reject(new Error('Yanıt gövdesi çok büyük'));
            res.destroy();
          } else {
            chunks.push(chunk);
          }
        });
        res.on('end', () => resolve({ status, body: Buffer.concat(chunks).toString('utf8') }));
      });
      req.on('error', reject);
      req.end(body);
    });
    if (method !== 'GET' || ![301, 302, 303, 307, 308].includes(result.status) || !result.location) {
      return result;
    }
    value = new URL(result.location, url);
  }
  throw new Error('Çok fazla yönlendirme');
}
