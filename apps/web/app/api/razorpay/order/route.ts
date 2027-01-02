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

    if (purchaseType !== 'buy' && purchaseType !== 'rent') {
      return NextResponse.json(
        { error: 'Invalid purchaseType. Must be "buy" or "rent".' },
        { status: 400 }
      );
    }

    // Fetch authoritative film pricing from DB to prevent client-side price tampering
    const { data: film, error: filmError } = await supabase
      .from('films')
      .select('id, title, slug, buy_price_cents, rent_price_cents, filmmaker_id')
      .eq('id', filmId)
      .single();

    if (filmError || !film) {
      return NextResponse.json({ error: 'Film not found' }, { status: 404 });
    }

    const dbPriceCents = purchaseType === 'rent' ? film.rent_price_cents : film.buy_price_cents;
    if (typeof dbPriceCents !== 'number' || !Number.isFinite(dbPriceCents) || dbPriceCents <= 0) {
      return NextResponse.json(
        { error: `This film is not currently configured for "${purchaseType}" purchases.` },
        { status: 400 }
      );
    }

    // shortcut: buy_price_cents / rent_price_cents are currently shared across currencies; add dedicated INR paise columns when supporting dual USD/INR pricing per film
    const finalAmountInr = dbPriceCents / 100;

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
