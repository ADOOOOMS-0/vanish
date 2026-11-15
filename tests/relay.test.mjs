import test from 'node:test';
import assert from 'node:assert/strict';
import {relayGame,DEFAULT_GAME_ORIGIN} from '../lib/relay.mjs';
const token=crypto.randomUUID();
const req=(body='{"action":"poll","code":"ABC234"}',headers={})=>new Request('https://vanish.vercel.app/api/game',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',Origin:'https://vanish.vercel.app',...headers},body});
test('relay forwards session and body to the existing server without cookies or browser Origin',async()=>{
  const result=await relayGame(req(undefined,{cookie:'private=secret'}),{fetcher:async(url,options)=>{
    assert.equal(url.href,DEFAULT_GAME_ORIGIN+'/api/game');assert.equal(options.headers.Authorization,`Bearer ${token}`);assert.equal(options.headers.cookie,undefined);assert.equal(options.headers.Origin,undefined);assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');assert.equal(JSON.parse(options.body).action,'poll');
    return Response.json({phase:'hiding',revision:2});
  }});
  assert.equal(result.status,200);assert.equal(result.headers.get('cache-control'),'no-store');assert.equal((await result.json()).revision,2);
});
test('relay preserves server authorization errors',async()=>{const r=await relayGame(req(),{fetcher:async()=>Response.json({error:'Room is full'},{status:400})});assert.equal(r.status,400);assert.equal((await r.json()).error,'Room is full')});
test('relay accepts the public host and protocol when Next.js supplies an internal URL',async()=>{
  const request=new Request('http://localhost:3000/api/game',{method:'POST',headers:{Authorization:`Bearer ${token}`,Host:'vanish.vercel.app','x-forwarded-proto':'https',Origin:'https://vanish.vercel.app'},body:'{}'});
  assert.equal((await relayGame(request,{fetcher:async()=>Response.json({ok:true})})).status,200);
});
test('relay rejects cross-origin requests, missing sessions, oversized bodies and invalid JSON',async()=>{
  const fetcher=()=>{throw new Error('Must not forward')};
  assert.equal((await relayGame(req(undefined,{Origin:'https://wrong.test'}),{fetcher})).status,403);
  assert.equal((await relayGame(req(undefined,{Authorization:''}),{fetcher})).status,401);
  assert.equal((await relayGame(req('x'.repeat(65537)),{fetcher})).status,413);
  assert.equal((await relayGame(req('not JSON'),{fetcher})).status,400);
});
test('relay rejects self-loops and insecure or credential-bearing origins',async()=>{
  for(const origin of ['https://vanish.vercel.app','http://example.com','https://secret@example.com','https://example.com/path'])assert.equal((await relayGame(req(),{origin})).status,503);
});
test('relay converts network and non-JSON failures into safe retry messages',async()=>{
  const failed=await relayGame(req(),{fetcher:async()=>{throw new Error('private infrastructure detail')}});assert.equal(failed.status,502);assert.equal((await failed.text()).includes('private infrastructure'),false);
  assert.equal((await relayGame(req(),{fetcher:async()=>new Response('<html>Bad gateway</html>',{status:502})})).status,502);
});
