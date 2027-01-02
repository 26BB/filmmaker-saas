import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';

const MAX_WEBHOOK_AGE_SECONDS = 300; // 5-minute replay tolerance

function verifyCloudflareSignature(rawBody: string, signatureHeader: string, secret: string): boolean {
  const parts = signatureHeader.split(',').reduce<Record<string, string>>((acc, part) => {
    const [key, value] = part.split('=');
    if (key && value) {
      acc[key.trim()] = value.trim();
    }
    return acc;
  }, {});

  const timestamp = parts.time;
  const sig1 = parts.sig1;
  if (!timestamp || !sig1) return false;

  const timestampNum = Number(timestamp);
  if (!Number.isFinite(timestampNum)) return false;

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestampNum) > MAX_WEBHOOK_AGE_SECONDS) return false;

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');

  const sigBuf = Buffer.from(sig1, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (sigBuf.length !== expectedBuf.length) return false;

  return crypto.timingSafeEqual(sigBuf, expectedBuf);
}

export async function POST(req: NextRequest) {
  try {
    const webhookSecret = process.env.CLOUDFLARE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      console.error('CLOUDFLARE_WEBHOOK_SECRET is not configured');
      return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 500 });
    }

    const rawBody = await req.text();
    const signatureHeader = req.headers.get('webhook-signature') || req.headers.get('cf-webhook-signature');
    if (!signatureHeader || !verifyCloudflareSignature(rawBody, signatureHeader, webhookSecret)) {
      console.warn('Unauthorized Cloudflare webhook attempt');
      return NextResponse.json({ error: 'Unauthorized webhook' }, { status: 401 });
    }

    let payload: any;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const adminSupabase = createAdminClient();

    const videoUid = payload.uid;
    const status = payload.status?.state;

    if (!videoUid) {
      return NextResponse.json({ error: 'No video UID in webhook payload' }, { status: 400 });
    }

    if (status === 'ready') {
      const durationSeconds = Math.round(payload.duration || 0);
      const thumbnail = payload.thumbnail;

      // Update film status to published if ready
      await adminSupabase
        .from('films')
        .update({
          status: 'published',
          duration_seconds: durationSeconds > 0 ? durationSeconds : undefined,
          thumbnail_url: thumbnail || undefined,
        })
        .eq('cf_video_uid', videoUid);
    } else if (status === 'error') {
      console.error(`Cloudflare Stream encoding error for video ${videoUid}:`, payload.status?.pctComplete);
      await adminSupabase
        .from('films')
        .update({ status: 'draft' })
        .eq('cf_video_uid', videoUid);
    }

    return NextResponse.json({ received: true });
  } catch (error: any) {
    console.error('Cloudflare webhook error:', error);
    return NextResponse.json({ error: error.message || 'Cloudflare webhook error' }, { status: 500 });
  }
}
