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

    const body = await req.json();
    const parsed = progressSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid watch progress payload' }, { status: 400 });
    }

    const { filmId, watchDurationSeconds, completed } = parsed.data;

    // Record or update watch session atomically
    if (user) {
      const { error: upsertError } = await supabase
        .from('watch_sessions')
        .upsert(
          {
            viewer_id: user.id,
            film_id: filmId,
            watch_duration_seconds: watchDurationSeconds,
            completed: completed || false,
          },
          { onConflict: 'viewer_id,film_id' }
        );

      if (upsertError) {
        console.warn('Watch session upsert error:', upsertError.message);
      }
    }

    // Increment total views via admin client (bypassing viewer RLS on films table)
    if (watchDurationSeconds >= 5 && watchDurationSeconds <= 10) {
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
