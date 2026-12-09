// Learning progress (table lesson_progress, one row per user + lesson).
import { getClient } from './supabase.js';

/**
 * Progress of the logged-in user, grouped by course id:
 *   { [courseId]: { [lessonNumber]: { completed: bool, viewedAt: Date } } }
 * Pass a course id to load just that course.
 */
export async function loadProgress(courseId) {
  const sb = await getClient();
  let query = sb.from('lesson_progress').select('course_id, completed_at, last_viewed_at, lessons(number)');
  if (courseId) query = query.eq('course_id', courseId);
  const { data, error } = await query;
  if (error) throw error;
  const byCourse = {};
  for (const row of data) {
    if (!row.lessons) continue;
    (byCourse[row.course_id] ||= {})[row.lessons.number] = {
      completed: Boolean(row.completed_at),
      viewedAt: new Date(row.last_viewed_at),
    };
  }
  return byCourse;
}

/** Remember that the user opened this lesson (keeps "completed" as it is). */
export async function recordVisit(userId, lessonId) {
  const sb = await getClient();
  const { error } = await sb.from('lesson_progress').upsert(
    { user_id: userId, lesson_id: lessonId, last_viewed_at: new Date().toISOString() },
    { onConflict: 'user_id,lesson_id' },
  );
  if (error) throw error;
}

/** Mark a lesson finished (true) or not finished (false). */
export async function setCompleted(userId, lessonId, done) {
  const sb = await getClient();
  const { error } = await sb.from('lesson_progress').upsert(
    { user_id: userId, lesson_id: lessonId, completed_at: done ? new Date().toISOString() : null },
    { onConflict: 'user_id,lesson_id' },
  );
  if (error) throw error;
}

/** Number of finished lessons among the given lesson numbers. */
export const countCompleted = (progress = {}, numbers) =>
  numbers.filter((n) => progress[n]?.completed).length;

/**
 * Lesson to continue with: the last one opened, or the next one if that was
 * finished; the first unfinished lesson if nothing was opened yet.
 * `numbers` = the lesson numbers the user may watch, ascending.
 */
export function resumeLesson(progress = {}, numbers) {
  if (!numbers.length) return 1;
  const viewed = numbers.filter((n) => progress[n]);
  if (!viewed.length) return numbers[0];
  const last = viewed.reduce((a, b) => (progress[b].viewedAt > progress[a].viewedAt ? b : a));
  if (!progress[last].completed) return last;
  const after = numbers.find((n) => n > last && !progress[n]?.completed);
  return after ?? numbers.find((n) => !progress[n]?.completed) ?? last;
}

/** Thin progress bar (percentage 0–100). */
export const progressBar = (done, total) => {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `
    <div class="flex items-center gap-3">
      <div class="h-2 flex-1 overflow-hidden rounded-full bg-sand" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="課程進度">
        <div class="h-full rounded-full bg-gold-dark" style="width:${pct}%"></div>
      </div>
      <span class="shrink-0 text-sm text-muted">已完成 ${done} / ${total} 堂</span>
    </div>`;
};
