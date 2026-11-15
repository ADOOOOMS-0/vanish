export const DEFAULT_GAME_ORIGIN='https://vanish-vancouver.abloomsnipe74.chatgpt.site';
const json=(data,status)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Vary':'Authorization'}});
function connection(request,origin){
  const own=new URL(request.url);
  // Next.js can use an internal hostname in Request.url behind a proxy.
  const host=request.headers.get('host');
  if(host){const publicURL=new URL(own.protocol+'//'+host);own.hostname=publicURL.hostname;own.port=publicURL.port;}
  const protocol=request.headers.get('x-forwarded-proto')?.split(',')[0].trim();
  if(protocol==='https'||protocol==='http')own.protocol=protocol+':';
  const browserOrigin=request.headers.get('origin');
  if(browserOrigin&&browserOrigin!==own.origin)return {error:json({error:'Use the app from its own website.'},403)};
  const auth=request.headers.get('authorization');
  if(!auth||!/^Bearer [a-zA-Z0-9-]{32,80}$/.test(auth))return {error:json({error:'A player session is required.'},401)};
  let target;
  try{target=new URL(origin)}catch{return {error:json({error:'The game server address is misconfigured.'},503)}}
  if(target.protocol!=='https:'||target.username||target.password||target.search||target.hash||target.pathname!=='/'||target.origin===own.origin)return {error:json({error:'The game server address is misconfigured.'},503)};
  return {target,auth};
}
export async function relayGame(request,{origin=process.env.GAME_API_ORIGIN||DEFAULT_GAME_ORIGIN,fetcher=fetch}={}){
  try{
    const {target,auth,error}=connection(request,origin);if(error)return error;
    if(Number(request.headers.get('content-length'))>65536)return json({error:'Request too large.'},413);
    const body=await request.text();
    if(body.length>65536)return json({error:'Request too large.'},413);
    try{JSON.parse(body)}catch{return json({error:'Invalid request.'},400)}
    const upstream=await fetcher(new URL('/api/game',target),{method:'POST',headers:{'Content-Type':'application/json','Authorization':auth},body,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!upstream.headers.get('content-type')?.includes('application/json'))return json({error:'The game server is temporarily unavailable. Please retry.'},502);
    return json(await upstream.json(),upstream.status);
  }catch{return json({error:'Could not connect to the game server. Please retry.'},502)}
}
export async function relayMedia(request,{origin=process.env.GAME_API_ORIGIN||DEFAULT_GAME_ORIGIN,fetcher=fetch}={}){
  try{
    const {target,auth,error}=connection(request,origin);if(error)return error;
    const source=new URL(request.url),url=new URL('/api/media',target);
    for(const key of ['code','id','part','action'])if(source.searchParams.has(key))url.searchParams.set(key,source.searchParams.get(key));
    if(request.method==='GET'&&!url.searchParams.has('part'))return json({error:'Request a proof part.'},400);
    const maxBytes=request.method==='PUT'?3*1024*1024:4096;
    if(Number(request.headers.get('content-length'))>maxBytes)return json({error:'Proof request is too large.'},413);
    const body=request.method==='GET'?undefined:await request.arrayBuffer();
    if(body&&body.byteLength>maxBytes)return json({error:'Proof request is too large.'},413);
    const upstream=await fetcher(url,{method:request.method,headers:{Authorization:auth,'Content-Type':request.headers.get('content-type')||'application/octet-stream'},body,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(28000)});
    const mime=upstream.headers.get('content-type')||'';
    if(!/^(application\/json|image\/(jpeg|png|webp)|video\/(mp4|quicktime|webm))(?:;|$)/.test(mime))return json({error:'Proof storage is temporarily unavailable.'},502);
    return new Response(upstream.body,{status:upstream.status,headers:{'Content-Type':mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }catch{return json({error:'Could not reach proof storage. Please retry.'},502)}
}
