// A made-up bank on this computer, for rehearsing moves and what can go wrong with them. It forgets everything when it stops.
//   node scripts/made-up-bank.mjs [port]
//   curl -X POST http://127.0.0.1:5192/next -d '{"next":["accepted","refused"],"protected":["made-up-trip"]}'
import console from 'node:console';
import { createServer } from 'node:http';
import process from 'node:process';
import { MADE_UP_ADA, madeUpBank } from '../supabase/functions/_shared/providers/made-up/adapter.ts';
import { takeMove } from '../supabase/functions/_shared/providers/made-up/mover.ts';

const port = Number(process.argv[2] ?? 5192);
const { accounts, pots, rows, unlisted } = madeUpBank(new Date());
const bank = { accounts, pots, rows, unlisted, next: [], protected: [] };
const ASKED = {
  'GET /': () => bank,
  'POST /move': call => ({ answer: takeMove(bank, call, new Date().toISOString(), MADE_UP_ADA) }),
  'POST /next': ({ next = [], protected: guarded = [] }) => Object.assign(bank, { next, protected: guarded }),
};

createServer(async (request, response) => {
  const act = ASKED[`${request.method} ${request.url}`];
  let sent = '';
  for await (const piece of request) sent += piece;
  try {
    const said = act?.(sent ? JSON.parse(sent) : {});
    response.writeHead(said ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(said ?? {}));
    if (request.method === 'POST') console.log(request.url, sent, request.url === '/move' ? said.answer : '');
  } catch {
    response.writeHead(400).end();
  }
}).listen(port, '127.0.0.1', () => { console.log(`A made-up bank at http://127.0.0.1:${port}/`); });
