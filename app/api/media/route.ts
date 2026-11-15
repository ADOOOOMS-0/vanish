import { relayMedia } from '../../../lib/relay.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=30;
export async function GET(request:Request){return relayMedia(request);}
export async function POST(request:Request){return relayMedia(request);}
export async function PUT(request:Request){return relayMedia(request);}
