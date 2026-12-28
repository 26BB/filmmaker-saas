import { NextRequest, NextResponse } from 'next/server';
import { createRazorpayOrder } from '@/lib/razorpay';
import { createClient } from '@/lib/supabase/server';

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Authentication required to purchase film' }, { status: 401 });
    }

    const body = await req.json();
    const {
      amountInr,
      filmId,
      filmTitle,
      filmSlug,
      purchaseType = 'buy',
      rentDurationHours = 48,
      filmmakerBankOrAccountId,
    } = body;

    if (!filmId) {
      return NextResponse.json(
        { error: 'Missing required parameter: filmId' },
        { status: 400 }
      );
    }

    // Fetch film from DB to prevent client-side price tampering
    const { data: film, error: filmError } = await supabase
      .from('films')
      .select('id, title, slug, buy_price_cents, rent_price_cents, filmmaker_id')
      .eq('id', filmId)
      .single();

    if (filmError || !film) {
      return NextResponse.json({ error: 'Film not found' }, { status: 404 });
    }

    // Determine authoritative price in INR from database (convert paise/cents to INR)
    const dbPriceCents = purchaseType === 'rent' ? film.rent_price_cents : film.buy_price_cents;
    const finalAmountInr = (dbPriceCents && dbPriceCents > 0)
      ? dbPriceCents / 100
      : (amountInr ? Number(amountInr) : (purchaseType === 'rent' ? 99 : 299));

    if (finalAmountInr <= 0) {
      return NextResponse.json(
        { error: 'Valid amount in INR is required' },
        { status: 400 }
      );
    }

    const order = await createRazorpayOrder({
      amountInr: finalAmountInr,
      filmId: film.id,
      filmTitle: film.title || filmTitle || film.slug,
      filmSlug: film.slug || filmSlug,
      viewerId: user.id,
      viewerEmail: user.email || 'viewer@filmdrop.io',
      purchaseType,
      rentDurationHours: Number(rentDurationHours),
      filmmakerBankOrAccountId,
    });

    return NextResponse.json({
      success: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID,
      notes: order.notes,
    });
  } catch (error: any) {
    console.error('[API /api/razorpay/order] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Internal server error creating Razorpay order' },
      { status: 500 }
    );
  }
}
