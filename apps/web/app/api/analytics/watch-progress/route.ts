import { NextRequest, NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { z } from 'zod';

const progressSchema = z.object({
  filmId: z.string().uuid(),
  watchDurationSeconds: z.number().nonnegative(),
  completed: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json();
    const parsed = progressSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid watch progress payload' }, { status: 400 });
    }

    const { filmId, watchDurationSeconds, completed } = parsed.data;

    // Look up existing session so we only count one view per viewer/film
    const { data: existingSession } = await supabase
      .from('watch_sessions')
      .select('watch_duration_seconds')
      .eq('viewer_id', user.id)
      .eq('film_id', filmId)
      .maybeSingle();

    const alreadyCountedView = (existingSession?.watch_duration_seconds ?? 0) >= 5;

    // Record or update watch session atomically
    const { error: upsertError } = await supabase
      .from('watch_sessions')
      .upsert(
        {
          viewer_id: user.id,
          film_id: filmId,
          watch_duration_seconds: Math.max(
            existingSession?.watch_duration_seconds ?? 0,
            watchDurationSeconds
          ),
          completed: completed || false,
        },
        { onConflict: 'viewer_id,film_id' }
      );

    if (upsertError) {
      console.warn('Watch session upsert error:', upsertError.message);
      return NextResponse.json({ error: 'Failed to record watch session' }, { status: 500 });
    }

    // Increment total views once per viewer/film when crossing the 5-second threshold
    if (!alreadyCountedView && watchDurationSeconds >= 5) {
      const adminSupabase = createAdminClient();
      const { data: film } = await adminSupabase
        .from('films')
        .select('total_views')
        .eq('id', filmId)
        .single();

      if (film) {
        await adminSupabase
          .from('films')
          .update({ total_views: (film.total_views || 0) + 1 })
          .eq('id', filmId);
      }
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Watch progress error:', error);
    return NextResponse.json({ error: 'Failed to record watch session' }, { status: 500 });
  }
}
