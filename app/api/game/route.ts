import { relayGame } from '../../../lib/relay.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=15;
export async function POST(request:Request){return relayGame(request);}
